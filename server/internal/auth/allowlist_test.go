package auth

import "testing"

func TestAllowedEmailsConfig(t *testing.T) {
	base := map[string]string{"SAGE_ORIGIN": "https://example.test", "SAGE_CSRF_KEY": "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="}
	get := func(extra map[string]string) func(string) string {
		return func(k string) string {
			if v, ok := extra[k]; ok {
				return v
			}
			return base[k]
		}
	}
	c, err := LoadConfig(get(map[string]string{"SAGE_ALLOWED_EMAILS": " James.Chia26@Gmail.com , aiping.susan@gmail.com "}))
	if err != nil {
		t.Fatal(err)
	}
	if !c.AllowedEmails["james.chia26@gmail.com"] || !c.AllowedEmails["aiping.susan@gmail.com"] || len(c.AllowedEmails) != 2 {
		t.Fatalf("allowlist = %v", c.AllowedEmails)
	}
	if _, err := LoadConfig(get(map[string]string{"SAGE_ALLOWED_EMAILS": "not-an-email"})); err == nil {
		t.Fatal("invalid allowlist address accepted")
	}
}
