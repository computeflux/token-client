package app

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

func TestMatchUpdateAssetSkipsServerAndCLI(t *testing.T) {
	assets := []github.ReleaseAsset{
		{Name: "SHA256SUMS"},
		{Name: "computeflux-cli-linux-amd64"},
		{Name: "token-client-server-linux-amd64"},
		{Name: "token-client-linux-amd64"},
		{Name: "token-client-server-linux-arm64"},
		{Name: "token-client-linux-arm64"},
		{Name: "token-client-server-darwin-universal"},
		{Name: "token-client-darwin-universal.dmg"},
		{Name: "token-client-darwin-universal.zip"},
		{Name: "token-client-server-windows-amd64.exe"},
		{Name: "token-client-windows-amd64.exe"},
	}

	cases := []struct {
		name   string
		req    updater.CheckRequest
		expect string
	}{
		{
			name:   "linux amd64 ignores cli and server",
			req:    updater.CheckRequest{Platform: "linux", Arch: "amd64"},
			expect: "token-client-linux-amd64",
		},
		{
			name:   "linux arm64 ignores server",
			req:    updater.CheckRequest{Platform: "linux", Arch: "arm64"},
			expect: "token-client-linux-arm64",
		},
		{
			name:   "darwin falls back to universal zip",
			req:    updater.CheckRequest{Platform: "darwin", Arch: "arm64"},
			expect: "token-client-darwin-universal.zip",
		},
		{
			name:   "windows amd64 ignores server",
			req:    updater.CheckRequest{Platform: "windows", Arch: "amd64"},
			expect: "token-client-windows-amd64.exe",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			idx := matchUpdateAsset(tc.req, assets)
			if idx < 0 || idx >= len(assets) {
				t.Fatalf("matchUpdateAsset returned %d", idx)
			}
			if assets[idx].Name != tc.expect {
				t.Fatalf("matched %q, want %q", assets[idx].Name, tc.expect)
			}
		})
	}
}
