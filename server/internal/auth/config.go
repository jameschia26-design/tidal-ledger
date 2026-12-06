package auth

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Hard ceilings from AUTH_DESIGN.md; deliberately not configurable.
const (
	SessionTTL       = 12 * time.Hour
	ChallengeTTL     = 10 * time.Minute
	StateTTL         = 10 * time.Minute
	InviteTTL        = 7 * 24 * time.Hour
	MaxAttempts      = 5
	GoogleIssuer     = "https://accounts.google.com" // canonical; Google also emits the bare form below
	googleIssuerBare = "accounts.google.com"

	// Narrowest trusted-proxy prefixes accepted. A broader range lets arbitrary clients forge
	// X-Forwarded-For and so pick their own rate-limit identity.
	minProxyBits4, minProxyBits6 = 8, 32
)

type Limit struct {
	Max    int
	Window time.Duration
}

type Argon2Params struct {
	Time, MemoryKiB uint32
	Threads         uint8
}

type Config struct {
	Origin         string // exact https origin, no path
	CSRFKey        []byte // >= 32 bytes, shared by all instances
	PasswordLogin  bool   // off by default; also needs a Mailer and enrolled hashes
	TrustedProxies []*net.IPNet
	Argon          Argon2Params
	MaxHashing     int // concurrent Argon2 operations

	GoogleClientID, GoogleClientSecret string
	// AllowedEmails, when non-empty, is the closed set of addresses admitted by Google sign-in.
	// Empty keeps the previous behaviour (admission is controlled by membership/invitations).
	AllowedEmails map[string]bool

	// ponytail: ceilings below are the design's initial values; per-IP verify and global issuance
	// numbers are placeholders until load-tested.
	LoginAcct    Limit // 10 per 15m, per (account, IP)
	LoginAcctAll Limit // looser per-account cap across all IPs
	LoginIP      Limit // 60 per h
	CodeAcct     Limit // 5 per h
	CodeCool     Limit // 1 per 60s
	CodeIP       Limit
	CodeGlobal   Limit
	VerifyAcct   Limit
	VerifyIP     Limit
	OIDCStartIP  Limit
	InviteIP     Limit
}

func DefaultConfig(origin string, csrfKey []byte) Config {
	return Config{
		Origin: origin, CSRFKey: csrfKey,
		Argon:      Argon2Params{Time: 2, MemoryKiB: 64 * 1024, Threads: 1},
		MaxHashing: 4,
		LoginAcct:  Limit{10, 15 * time.Minute}, LoginAcctAll: Limit{50, 15 * time.Minute}, LoginIP: Limit{60, time.Hour},
		CodeAcct: Limit{5, time.Hour}, CodeCool: Limit{1, time.Minute},
		CodeIP: Limit{20, time.Hour}, CodeGlobal: Limit{500, time.Hour},
		VerifyAcct: Limit{10, 15 * time.Minute}, VerifyIP: Limit{120, time.Hour},
		OIDCStartIP: Limit{30, time.Hour}, InviteIP: Limit{30, time.Hour},
	}
}

func (c Config) Validate() error {
	u, err := url.Parse(c.Origin)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.User != nil || u.Fragment != "" || strings.HasSuffix(c.Origin, "/") {
		return errors.New("origin must be an exact https origin")
	}
	if len(c.CSRFKey) < 32 {
		return errors.New("csrf key must be at least 32 bytes")
	}
	if c.Argon.Time < 1 || c.Argon.MemoryKiB < 8 || c.Argon.Threads < 1 || c.MaxHashing < 1 {
		return errors.New("invalid argon2 or hashing concurrency settings")
	}
	for _, l := range []Limit{c.LoginAcct, c.LoginAcctAll, c.LoginIP, c.CodeAcct, c.CodeCool, c.CodeIP, c.CodeGlobal, c.VerifyAcct, c.VerifyIP, c.OIDCStartIP, c.InviteIP} {
		if l.Max < 1 || l.Window <= 0 {
			return errors.New("every rate limit must be set; none may be unlimited")
		}
	}
	for _, n := range c.TrustedProxies {
		ones, bits := n.Mask.Size()
		if bits == 0 || ones < map[int]int{32: minProxyBits4, 128: minProxyBits6}[bits] {
			return errors.New("trusted proxy range is too broad")
		}
	}
	if (c.GoogleClientID == "") != (c.GoogleClientSecret == "") {
		return errors.New("google client id and secret must be set together")
	}
	return nil
}

// LoadConfig reads configuration from environment variables only. It has no defaults for secrets.
//
//	SAGE_ORIGIN, SAGE_CSRF_KEY (base64, >=32 bytes), SAGE_GOOGLE_CLIENT_ID, SAGE_GOOGLE_CLIENT_SECRET,
//	SAGE_TRUSTED_PROXIES (comma-separated CIDRs), SAGE_PASSWORD_LOGIN (true|false), SAGE_MAX_HASHING.
func LoadConfig(getenv func(string) string) (Config, error) {
	key, err := base64.StdEncoding.DecodeString(getenv("SAGE_CSRF_KEY"))
	if err != nil {
		return Config{}, errors.New("SAGE_CSRF_KEY must be base64")
	}
	c := DefaultConfig(getenv("SAGE_ORIGIN"), key)
	c.GoogleClientID = getenv("SAGE_GOOGLE_CLIENT_ID")
	c.GoogleClientSecret = getenv("SAGE_GOOGLE_CLIENT_SECRET")
	if v := getenv("SAGE_ALLOWED_EMAILS"); strings.TrimSpace(v) != "" {
		c.AllowedEmails = map[string]bool{}
		for _, e := range strings.Split(v, ",") {
			n, ok := NormalizeEmail(e)
			if !ok {
				return Config{}, errors.New("SAGE_ALLOWED_EMAILS has an invalid address")
			}
			c.AllowedEmails[n] = true
		}
	}
	switch v := getenv("SAGE_PASSWORD_LOGIN"); v {
	case "", "false":
	case "true":
		c.PasswordLogin = true
	default:
		return Config{}, errors.New("SAGE_PASSWORD_LOGIN must be true or false")
	}
	if v := getenv("SAGE_MAX_HASHING"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			return Config{}, errors.New("SAGE_MAX_HASHING must be an integer")
		}
		c.MaxHashing = n
	}
	for _, p := range strings.Split(getenv("SAGE_TRUSTED_PROXIES"), ",") {
		if p = strings.TrimSpace(p); p == "" {
			continue
		}
		_, n, err := net.ParseCIDR(p)
		if err != nil {
			return Config{}, fmt.Errorf("SAGE_TRUSTED_PROXIES: bad CIDR")
		}
		c.TrustedProxies = append(c.TrustedProxies, n)
	}
	return c, c.Validate()
}
