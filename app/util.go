package app

import "net/url"

// isLaunchURL 判断是否为恢复窗口的 launch/lanch 协议 URL
func IsLaunchURL(rawURL string) bool {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return false
	}
	return parsed.Scheme == "compute-flux-token-client" && (parsed.Host == "launch" || parsed.Host == "lanch")
}
