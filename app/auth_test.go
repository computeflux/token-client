package app

import (
	"net/url"
	"testing"
)

func TestBuildLoginURL(t *testing.T) {
	loginURL := buildLoginURL(
		"https://test.computeflux.ai/login",
		"http://127.0.0.1:8080/auth/callback",
		"abc123",
	)
	u, err := url.Parse(loginURL)
	if err != nil {
		t.Fatalf("parse login URL: %v", err)
	}
	q := u.Query()
	if got := q.Get("redirect_uri"); got != "http://127.0.0.1:8080/auth/callback" {
		t.Fatalf("redirect_uri = %q", got)
	}
	if got := q.Get("state"); got != "abc123" {
		t.Fatalf("state = %q", got)
	}
}

func TestProcessAuthCallbackValidatesStateAndSavesAuth(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	a := NewApp()
	a.mu.Lock()
	a.authState = "expected"
	a.mu.Unlock()

	if err := a.processAuthCallback("compute-flux-token-client://callback?access_token=tok&state=wrong"); err == nil || err.Error() != "invalid state" {
		t.Fatalf("mismatched state err = %v, want invalid state", err)
	}

	cb := "compute-flux-token-client://callback?access_token=tok&refresh_token=ref&username=u&address=0xabc&state=expected"
	if err := a.processAuthCallback(cb); err != nil {
		t.Fatalf("valid callback failed: %v", err)
	}
	status := a.GetAuthStatus()
	if status["loggedIn"] != true {
		t.Fatalf("loggedIn = %v", status["loggedIn"])
	}
	if status["accessToken"] != "tok" || status["refreshToken"] != "ref" {
		t.Fatalf("tokens = %v / %v", status["accessToken"], status["refreshToken"])
	}
	user := a.GetUserInfo()
	if user == nil || user.Username != "u" || user.Address != "0xabc" {
		t.Fatalf("user = %+v", user)
	}
}

func TestProcessAuthCallbackAccessDenied(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	a := NewApp()
	err := a.processAuthCallback("compute-flux-token-client://callback?error=access_denied&error_description=User+denied+authorization")
	if err == nil || err.Error() != "access_denied: User denied authorization" {
		t.Fatalf("err = %v", err)
	}
}
