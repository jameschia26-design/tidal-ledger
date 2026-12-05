package auth

import (
	"context"
	"errors"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

// Claims is the validated part of an ID token. Fields beyond what Verify enforces are re-checked by
// the Service so a weak verifier cannot open access.
type Claims struct {
	Issuer, Subject, Email, Nonce string
	EmailVerified                 bool
}

// OIDCClient builds the authorization URL and performs the server-side code exchange.
type OIDCClient interface {
	AuthURL(state, nonce, pkceChallenge string) string
	Exchange(ctx context.Context, code, pkceVerifier string) (rawIDToken string, err error)
}

// OIDCVerifier validates signature, algorithm, issuer, audience, azp, expiry and iat.
type OIDCVerifier interface {
	Verify(ctx context.Context, rawIDToken string) (Claims, error)
}

const (
	clockSkew  = time.Minute
	googleJWKS = "https://www.googleapis.com/oauth2/v3/certs"
)

type idTokenVerifier struct {
	v        *oidc.IDTokenVerifier
	clientID string
	now      func() time.Time
}

// NewIDTokenVerifier pins the Google issuer, RS256 only, the configured client ID and the injected
// clock. keys is the trusted key set (Google JWKS in production, a static set in tests).
func NewIDTokenVerifier(keys oidc.KeySet, clientID string, now func() time.Time) OIDCVerifier {
	return &idTokenVerifier{
		v: oidc.NewVerifier(GoogleIssuer, keys, &oidc.Config{
			ClientID: clientID, SupportedSigningAlgs: []string{oidc.RS256}, Now: now,
		}),
		clientID: clientID, now: now,
	}
}

func (t *idTokenVerifier) Verify(ctx context.Context, raw string) (Claims, error) {
	idt, err := t.v.Verify(ctx, raw)
	if err != nil {
		return Claims{}, errors.New("id token rejected")
	}
	var c struct {
		AZP           string `json:"azp"`
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
		Nonce         string `json:"nonce"`
		IAT           int64  `json:"iat"`
	}
	if idt.Claims(&c) != nil {
		return Claims{}, errors.New("id token rejected")
	}
	// Multiple audiences require azp; any azp present must be our client.
	if (len(idt.Audience) > 1 && c.AZP == "") || (c.AZP != "" && c.AZP != t.clientID) {
		return Claims{}, errors.New("id token rejected")
	}
	if c.IAT == 0 || time.Unix(c.IAT, 0).After(t.now().Add(clockSkew)) {
		return Claims{}, errors.New("id token rejected")
	}
	return Claims{Issuer: idt.Issuer, Subject: idt.Subject, Email: c.Email, Nonce: c.Nonce, EmailVerified: c.EmailVerified}, nil
}

// GoogleClient is the production OIDCClient and OIDCVerifier. Building it contacts Google (discovery),
// so it is only called from a real main, never from tests.
type GoogleClient struct {
	oauth    oauth2.Config
	verifier OIDCVerifier
}

func NewGoogleClient(ctx context.Context, cfg Config, now func() time.Time) (*GoogleClient, error) {
	if cfg.GoogleClientID == "" || cfg.GoogleClientSecret == "" {
		return nil, errors.New("google sign-in is not configured")
	}
	p, err := oidc.NewProvider(ctx, GoogleIssuer)
	if err != nil {
		return nil, err
	}
	return &GoogleClient{
		oauth: oauth2.Config{
			ClientID: cfg.GoogleClientID, ClientSecret: cfg.GoogleClientSecret,
			RedirectURL: cfg.Origin + "/api/v1/auth/google/callback",
			Endpoint:    p.Endpoint(), Scopes: []string{oidc.ScopeOpenID, "email"},
		},
		verifier: NewIDTokenVerifier(oidc.NewRemoteKeySet(ctx, googleJWKS), cfg.GoogleClientID, now),
	}, nil
}

func (g *GoogleClient) AuthURL(state, nonce, challenge string) string {
	return g.oauth.AuthCodeURL(state, oidc.Nonce(nonce),
		oauth2.SetAuthURLParam("code_challenge", challenge),
		oauth2.SetAuthURLParam("code_challenge_method", "S256"),
		oauth2.SetAuthURLParam("prompt", "select_account"))
}

func (g *GoogleClient) Exchange(ctx context.Context, code, verifier string) (string, error) {
	tok, err := g.oauth.Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		return "", errors.New("exchange failed")
	}
	raw, _ := tok.Extra("id_token").(string)
	if raw == "" {
		return "", errors.New("no id token")
	}
	return raw, nil
}

func (g *GoogleClient) Verify(ctx context.Context, raw string) (Claims, error) {
	return g.verifier.Verify(ctx, raw)
}
