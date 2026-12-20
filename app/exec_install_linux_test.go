//go:build linux && !server

package app

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCopyExecutable(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "src")
	if err := os.WriteFile(src, []byte("binary-content"), 0o755); err != nil {
		t.Fatalf("write src: %v", err)
	}
	dst := filepath.Join(dir, "nested", "bin", "token-client")
	if err := copyExecutable(src, dst); err != nil {
		t.Fatalf("copyExecutable: %v", err)
	}
	got, err := os.ReadFile(dst)
	if err != nil {
		t.Fatalf("read dst: %v", err)
	}
	if string(got) != "binary-content" {
		t.Fatalf("dst content = %q, want binary-content", string(got))
	}
	info, err := os.Stat(dst)
	if err != nil {
		t.Fatalf("stat dst: %v", err)
	}
	if info.Mode().Perm()&0o111 == 0 {
		t.Fatalf("dst is not executable: mode=%v", info.Mode().Perm())
	}
}

func TestUserCopyPreferred(t *testing.T) {
	dir := t.TempDir()
	systemExe := filepath.Join(dir, "system")
	userBin := filepath.Join(dir, "user")
	if err := os.WriteFile(systemExe, []byte("system"), 0o755); err != nil {
		t.Fatalf("write system: %v", err)
	}
	if err := os.WriteFile(userBin, []byte("user"), 0o755); err != nil {
		t.Fatalf("write user: %v", err)
	}
	now := time.Now()

	// user copy newer than system binary -> preferred
	if err := os.Chtimes(systemExe, now.Add(-time.Hour), now.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(userBin, now, now); err != nil {
		t.Fatal(err)
	}
	if !userCopyPreferred(systemExe, userBin) {
		t.Fatal("newer user copy should be preferred")
	}

	// system binary newer than user copy -> user copy replaced
	if err := os.Chtimes(systemExe, now, now); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(userBin, now.Add(-time.Hour), now.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if userCopyPreferred(systemExe, userBin) {
		t.Fatal("older user copy should not be preferred")
	}

	// non-executable user copy -> not preferred
	if err := os.Chmod(userBin, 0o644); err != nil {
		t.Fatal(err)
	}
	if userCopyPreferred(systemExe, userBin) {
		t.Fatal("non-executable user copy should not be preferred")
	}

	// missing user copy -> not preferred
	if err := os.Remove(userBin); err != nil {
		t.Fatal(err)
	}
	if userCopyPreferred(systemExe, userBin) {
		t.Fatal("missing user copy should not be preferred")
	}
}
