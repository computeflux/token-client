package app

import (
	"errors"
	"os"
	"testing"
)

func TestLoginWithAPIKeyRejectsEmpty(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	a := NewApp()

	res := a.LoginWithAPIKey("   ")
	if res["ok"] != false {
		t.Fatalf("ok = %v, want false", res["ok"])
	}
	if a.GetAuthStatus()["loggedIn"] != false {
		t.Fatalf("loggedIn = %v, want false", a.GetAuthStatus()["loggedIn"])
	}
}

func TestLoginWithAPIKeyRejectsInvalid(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	orig := validateAPIKeyFunc
	validateAPIKeyFunc = func(string) error { return errors.New("invalid API key (HTTP 401)") }
	defer func() { validateAPIKeyFunc = orig }()

	a := NewApp()
	res := a.LoginWithAPIKey("bad-key")
	if res["ok"] != false {
		t.Fatalf("ok = %v, want false", res["ok"])
	}
	status := a.GetAuthStatus()
	if status["loggedIn"] != false || status["authMode"] != "" {
		t.Fatalf("status = %v, want logged out", status)
	}
}

func TestLoginWithAPIKeyPersistsAndRestoresAuthMode(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	orig := validateAPIKeyFunc
	validateAPIKeyFunc = func(key string) error {
		if key != "sk-test" {
			return errors.New("invalid API key")
		}
		return nil
	}
	defer func() { validateAPIKeyFunc = orig }()

	a := NewApp()
	res := a.LoginWithAPIKey("  sk-test  ")
	if res["ok"] != true {
		t.Fatalf("ok = %v, error = %v", res["ok"], res["error"])
	}
	status := a.GetAuthStatus()
	if status["loggedIn"] != true || status["authMode"] != authModeAPIKey {
		t.Fatalf("status = %v", status)
	}
	if status["accessToken"] != "sk-test" {
		t.Fatalf("accessToken = %v", status["accessToken"])
	}
	if user := a.GetUserInfo(); user == nil || user.Username != "API Key" {
		t.Fatalf("user = %+v", user)
	}

	// 重新加载持久化数据后仍保持 apikey 模式
	b := NewApp()
	b.loadAuth()
	if b.getAuthMode() != authModeAPIKey || b.getAccessToken() != "sk-test" {
		t.Fatalf("restored mode=%q token=%q", b.getAuthMode(), b.getAccessToken())
	}
	if got := b.CheckAuth(); got["valid"] != true {
		t.Fatalf("CheckAuth = %v, want valid", got)
	}

	b.Logout()
	if got := b.GetAuthStatus(); got["authMode"] != "" || got["loggedIn"] != false {
		t.Fatalf("status after logout = %v", got)
	}
}

func TestLoadAuthLegacyDefaultsToSessionMode(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", dir)
	path := authFilePath()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	legacy := `{"access_token":"tok","refresh_token":"ref","user":{"username":"u"}}`
	if err := os.WriteFile(path, []byte(legacy), 0o600); err != nil {
		t.Fatalf("write auth.json: %v", err)
	}

	a := NewApp()
	a.loadAuth()
	if a.getAuthMode() != authModeSession {
		t.Fatalf("authMode = %q, want %q", a.getAuthMode(), authModeSession)
	}
	if a.GetAuthStatus()["authMode"] != authModeSession {
		t.Fatalf("status = %v", a.GetAuthStatus())
	}
}
