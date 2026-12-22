// 与 dapp 登录页 isAllowedRedirectUri 的本地地址判定保持一致：
// dapp 只接受 localhost / 回环 / 局域网私有 IPv4（127.0.0.0/8、10.0.0.0/8、
// 172.16.0.0/12、192.168.0.0/16、169.254.0.0/16）及本地 IPv6（::1、fc00::/7、
// fe80::/10）作为 redirect_uri 的 hostname。
// 当前页面 hostname 不在这些范围内时，跳转登录会被 dapp 拒绝，需改用 API Key 登录。

const LOCAL_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback"]);

function parseIPv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isLocalIPv4(ip: number[]): boolean {
  const [a, b] = ip;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  return false;
}

function isLocalIPv6(addr: string): boolean {
  const a = addr.toLowerCase();
  if (a === "::1" || a === "0:0:0:0:0:0:0:1") return true;

  // IPv4-mapped IPv6，如 ::ffff:192.168.1.1（URL 规范化后为 ::ffff:c0a8:101）
  if (a.startsWith("::ffff:")) {
    const rest = a.slice("::ffff:".length);
    if (rest.includes(".")) {
      const ipv4 = parseIPv4(rest);
      return ipv4 ? isLocalIPv4(ipv4) : false;
    }
    const parts = rest.split(":");
    if (parts.length === 1 || parts.length === 2) {
      const h1 = parts.length === 2 ? Number.parseInt(parts[0], 16) : 0;
      const h2 = Number.parseInt(parts[parts.length - 1], 16);
      if (!Number.isNaN(h1) && !Number.isNaN(h2)) {
        return isLocalIPv4([h1 >> 8, h1 & 0xff, h2 >> 8, h2 & 0xff]);
      }
    }
    return false;
  }

  const firstHextet = a.startsWith("::") ? 0 : Number.parseInt(a.split(":")[0], 16);
  if (Number.isNaN(firstHextet)) return false;
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  return false;
}

export function isLocalHostname(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase();
  const domain = host.endsWith(".") ? host.slice(0, -1) : host;
  if (LOCAL_HOSTNAMES.has(domain) || domain.endsWith(".localhost")) return true;

  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  const ipv4 = parseIPv4(bare);
  if (ipv4) return isLocalIPv4(ipv4);
  if (bare.includes(":")) return isLocalIPv6(bare);
  return false;
}

/** 当前页面 hostname 是否属于本机/局域网地址（决定 dapp 跳转登录是否可用）。 */
export function isLocalPage(): boolean {
  if (typeof window === "undefined") return true;
  return isLocalHostname(window.location.hostname);
}
