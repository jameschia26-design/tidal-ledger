package auth

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDecodeRejectsTrailingJSON(t *testing.T) {
	for _, tt := range []struct {
		body string
		ok   bool
	}{
		{`{"code":"123456"}  `, true},
		{`{"code":"123456"}{}`, false},
		{`{"code":"123456"} null`, false},
		{`{"code":"123456"} garbage`, false},
		{`{"code":"123456","extra":true}`, false},
	} {
		t.Run(tt.body, func(t *testing.T) {
			r := httptest.NewRequest("POST", "/", strings.NewReader(tt.body))
			var v struct {
				Code string `json:"code"`
			}
			if got := decode(r, &v) == nil; got != tt.ok {
				t.Fatalf("decode success = %v, want %v", got, tt.ok)
			}
		})
	}
}
