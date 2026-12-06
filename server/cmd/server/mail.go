package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"

	"sage/server/internal/auth"
)

const mailTimeout = 15 * time.Second

func subject() string { return "Your Fig Tree sign-in code" }

func body(code string) string {
	return "Your Fig Tree sign-in code is " + code + ".\r\nIt expires in 10 minutes. If you did not try to sign in, ignore this message.\r\n"
}

// checkAddr rejects anything that is not one plain address (no CR/LF, no display name): header injection guard.
func checkAddr(a string) (string, error) {
	p, err := mail.ParseAddress(a)
	if err != nil || p.Address != a || strings.ContainsAny(a, "\r\n") {
		return "", errors.New("bad address")
	}
	return a, nil
}

func newMailer(m mailSettings) (auth.Mailer, error) {
	switch m.Transport {
	case "":
		return nil, nil
	case "smtp":
		if _, err := checkAddr(m.From); err != nil {
			return nil, errors.New("SAGE_MAIL_FROM is not a plain address")
		}
		return &smtpMailer{m: m}, nil
	case "brevo":
		if _, err := checkAddr(m.From); err != nil {
			return nil, errors.New("SAGE_MAIL_FROM is not a plain address")
		}
		return &brevoMailer{m: m, url: "https://api.brevo.com/v3/smtp/email", hc: &http.Client{Timeout: mailTimeout}}, nil
	}
	return nil, errors.New("unknown mail transport")
}

// ---- Brevo ----

type brevoMailer struct {
	m   mailSettings
	url string
	hc  *http.Client
}

// SendLoginCode never logs or returns the code, the key, or the provider response body.
func (b *brevoMailer) SendLoginCode(ctx context.Context, to, code string) error {
	if _, err := checkAddr(to); err != nil {
		return err
	}
	payload, _ := json.Marshal(map[string]any{
		"sender":      map[string]string{"email": b.m.From, "name": b.m.FromName},
		"to":          []map[string]string{{"email": to}},
		"subject":     subject(),
		"textContent": body(code),
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.url, bytes.NewReader(payload))
	if err != nil {
		return errors.New("brevo: bad request")
	}
	req.Header.Set("api-key", b.m.BrevoKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := b.hc.Do(req)
	if err != nil {
		return errors.New("brevo: send failed") // url.Error could echo nothing secret, but stay minimal
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("brevo: status %d", resp.StatusCode)
	}
	return nil
}

// ---- SMTP ----

type smtpMailer struct {
	m mailSettings
	// plain skips TLS; set only by tests against a loopback fake.
	plain bool
	addr  string // test override of host:port
}

func (s *smtpMailer) SendLoginCode(ctx context.Context, to, code string) error {
	if _, err := checkAddr(to); err != nil {
		return err
	}
	addr := s.addr
	if addr == "" {
		addr = net.JoinHostPort(s.m.SMTPHost, strconv.Itoa(s.m.SMTPPort))
	}
	d := net.Dialer{Timeout: mailTimeout}
	conn, err := d.DialContext(ctx, "tcp", addr)
	if err != nil {
		return errors.New("smtp: connect failed")
	}
	deadline := time.Now().Add(mailTimeout)
	if dl, ok := ctx.Deadline(); ok && dl.Before(deadline) {
		deadline = dl
	}
	_ = conn.SetDeadline(deadline)
	tlsCfg := &tls.Config{ServerName: s.m.SMTPHost, MinVersion: tls.VersionTLS12}
	if !s.plain && s.m.TLS == "implicit" {
		conn = tls.Client(conn, tlsCfg)
	}
	c, err := smtp.NewClient(conn, s.m.SMTPHost)
	if err != nil {
		conn.Close()
		return errors.New("smtp: handshake failed")
	}
	defer c.Close()
	if !s.plain && s.m.TLS == "starttls" {
		// Required, never opportunistic: no credentials or codes cross a plaintext link.
		if ok, _ := c.Extension("STARTTLS"); !ok {
			return errors.New("smtp: server does not offer STARTTLS")
		}
		if err := c.StartTLS(tlsCfg); err != nil {
			return errors.New("smtp: starttls failed")
		}
	}
	if s.m.SMTPUser != "" {
		if err := c.Auth(smtp.PlainAuth("", s.m.SMTPUser, s.m.SMTPPass, s.m.SMTPHost)); err != nil {
			return errors.New("smtp: auth failed")
		}
	}
	if err := c.Mail(s.m.From); err != nil {
		return errors.New("smtp: sender rejected")
	}
	if err := c.Rcpt(to); err != nil {
		return errors.New("smtp: recipient rejected")
	}
	w, err := c.Data()
	if err != nil {
		return errors.New("smtp: data failed")
	}
	from := s.m.From
	if s.m.FromName != "" && !strings.ContainsAny(s.m.FromName, "\r\n\"<>") {
		from = fmt.Sprintf("\"%s\" <%s>", s.m.FromName, s.m.From)
	}
	msg := "From: " + from + "\r\nTo: " + to + "\r\nSubject: " + subject() + "\r\nDate: " + time.Now().UTC().Format(time.RFC1123Z) +
		"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n" + body(code)
	if _, err := io.WriteString(w, msg); err != nil {
		return errors.New("smtp: write failed")
	}
	if err := w.Close(); err != nil {
		return errors.New("smtp: message rejected")
	}
	_ = c.Quit()
	return nil
}
