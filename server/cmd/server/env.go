package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// settings is everything main reads from the environment. No flags, no files, no defaults for secrets.
//
//	PORT (default 8080), SAGE_DATABASE_URL (required), SAGE_STATIC_DIR (default /app/dist)
//	SAGE_MAIL_TRANSPORT (smtp|brevo|empty), SAGE_MAIL_FROM, SAGE_MAIL_FROM_NAME
//	SAGE_SMTP_HOST, SAGE_SMTP_PORT (default 587), SAGE_SMTP_USER, SAGE_SMTP_PASS, SAGE_SMTP_TLS (starttls|implicit)
//	SAGE_BREVO_API_KEY
//	plus everything auth.LoadConfig reads.
type settings struct {
	Port, DatabaseURL, StaticDir string
	Mail                         mailSettings
}

type mailSettings struct {
	Transport, From, FromName         string
	SMTPHost, SMTPUser, SMTPPass, TLS string
	SMTPPort                          int
	BrevoKey                          string
}

func loadSettings(getenv func(string) string) (settings, error) {
	s := settings{Port: getenv("PORT"), DatabaseURL: getenv("SAGE_DATABASE_URL"), StaticDir: getenv("SAGE_STATIC_DIR")}
	if s.Port == "" {
		s.Port = "8080"
	}
	if n, err := strconv.Atoi(s.Port); err != nil || n < 1 || n > 65535 {
		return s, errors.New("PORT must be 1-65535")
	}
	if s.StaticDir == "" {
		s.StaticDir = "/app/dist"
	}
	if s.DatabaseURL == "" {
		return s, errors.New("SAGE_DATABASE_URL is required")
	}
	m := mailSettings{
		Transport: strings.ToLower(getenv("SAGE_MAIL_TRANSPORT")), From: getenv("SAGE_MAIL_FROM"), FromName: getenv("SAGE_MAIL_FROM_NAME"),
		SMTPHost: getenv("SAGE_SMTP_HOST"), SMTPUser: getenv("SAGE_SMTP_USER"), SMTPPass: getenv("SAGE_SMTP_PASS"),
		TLS: strings.ToLower(getenv("SAGE_SMTP_TLS")), BrevoKey: getenv("SAGE_BREVO_API_KEY"), SMTPPort: 587,
	}
	if v := getenv("SAGE_SMTP_PORT"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 65535 {
			return s, errors.New("SAGE_SMTP_PORT must be 1-65535")
		}
		m.SMTPPort = n
	}
	if m.TLS == "" {
		m.TLS = "starttls"
	}
	switch m.Transport {
	case "":
	case "smtp":
		if m.SMTPHost == "" || m.From == "" || (m.TLS != "starttls" && m.TLS != "implicit") || (m.SMTPUser == "") != (m.SMTPPass == "") {
			return s, errors.New("smtp needs SAGE_SMTP_HOST and SAGE_MAIL_FROM, SAGE_SMTP_TLS starttls|implicit, and user with pass")
		}
	case "brevo":
		if m.BrevoKey == "" || m.From == "" {
			return s, errors.New("brevo needs SAGE_BREVO_API_KEY and SAGE_MAIL_FROM")
		}
	default:
		return s, fmt.Errorf("SAGE_MAIL_TRANSPORT must be smtp, brevo or empty")
	}
	s.Mail = m
	return s, nil
}
