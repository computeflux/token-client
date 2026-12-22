import { Events } from "@wailsio/runtime";
import type React from "react";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  GetAuthStatus,
  LoginWithAPIKey,
  Logout,
  StartLogin,
} from "../../bindings/token-wails/app/app.js";

// ── Types ───────────────────────────────────────────────────

export interface UserInfo {
  username: string;
  address: string;
  logo: string;
  walletAddress: string;
}

export type AuthMode = "session" | "apikey" | "";

interface AuthState {
  loggedIn: boolean;
  accessToken: string;
  refreshToken: string;
  user: UserInfo | null;
  loginUrl: string;
  loading: boolean;
  error: string | null;
  /** true = server 模式（无边框等浏览器外壳差异）；false = 桌面端 */
  serverMode: boolean;
  /** session = dapp 跳转登录；apikey = 平台 API Key 登录 */
  authMode: AuthMode;
}

interface AuthContextType extends AuthState {
  /** 返回 true 表示当前页面已被重定向到 dapp 登录页（server 模式） */
  startLogin: (authUrl?: string) => Promise<boolean>;
  loginWithApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  getAuthStatus: () => void;
  apiKeyDialogOpen: boolean;
  openApiKeyDialog: () => void;
  closeApiKeyDialog: () => void;
}

const defaultAuthState: AuthState = {
  loggedIn: false,
  accessToken: "",
  refreshToken: "",
  user: null,
  loginUrl: "",
  loading: false,
  error: null,
  serverMode: false,
  authMode: "",
};

function parseAuthMode(value: unknown): AuthMode | undefined {
  if (value === "session" || value === "apikey") return value;
  if (value === "") return "";
  return undefined;
}

// ── Context ─────────────────────────────────────────────────

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

// ── Provider ────────────────────────────────────────────────

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [state, setState] = useState<AuthState>(defaultAuthState);
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);

  const getAuthStatus = useCallback(async () => {
    try {
      const status = await GetAuthStatus();
      const serverMode =
        typeof status.serverMode === "boolean" ? (status.serverMode as boolean) : undefined;
      const authMode = parseAuthMode(status.authMode);
      setState((prev: any) => ({
        ...prev,
        loggedIn: status.loggedIn,
        // 不覆盖真实 token（GetAuthStatus 返回的是脱敏 token）
        accessToken: prev.accessToken || status.accessToken || "",
        refreshToken: prev.refreshToken || status.refreshToken || "",
        user: status.user || null,
        serverMode: serverMode ?? prev.serverMode,
        authMode: authMode ?? prev.authMode,
        loading: false,
        error: null,
      }));
    } catch (err) {
      console.error("GetAuthStatus error:", err);
    }
  }, []);

  const startLogin = useCallback(async (authUrl?: string) => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const result = await StartLogin(authUrl || "");
      const loginUrl = result.loginUrl || "";
      if (result.redirect && loginUrl) {
        window.location.assign(loginUrl);
        return true;
      }
      setState((prev) => ({
        ...prev,
        loginUrl,
        loading: false,
      }));
      return false;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: String(err),
      }));
      return false;
    }
  }, []);

  const loginWithApiKey = useCallback(async (apiKey: string) => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const result = await LoginWithAPIKey(apiKey);
      if (!result.ok) {
        const error = String(result.error || "Invalid API key");
        setState((prev) => ({ ...prev, loading: false, error }));
        return { ok: false, error };
      }
      setState((prev) => ({
        ...prev,
        loggedIn: true,
        accessToken: result.accessToken || prev.accessToken || "",
        refreshToken: "",
        user: (result.user as UserInfo | null | undefined) ?? prev.user,
        authMode: "apikey",
        loading: false,
        error: null,
      }));
      setApiKeyDialogOpen(false);
      return { ok: true };
    } catch (err) {
      const error = String(err);
      setState((prev) => ({ ...prev, loading: false, error }));
      return { ok: false, error };
    }
  }, []);

  const logout = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true }));
    try {
      await Logout();
      setApiKeyDialogOpen(false);
      setState((prev) => ({ ...defaultAuthState, serverMode: prev.serverMode, loading: false }));
    } catch (err) {
      console.error("Logout error:", err);
      setState((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  const openApiKeyDialog = useCallback(() => setApiKeyDialogOpen(true), []);
  const closeApiKeyDialog = useCallback(() => setApiKeyDialogOpen(false), []);

  // server 模式授权回调失败时，Go 侧会重定向到 /?auth_error=...，这里提示并清理参数
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    if (!authError) return;
    toast.error(authError);
    params.delete("auth_error");
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", nextUrl);
  }, []);

  // 轮询登录状态（避免 Events.On 竞态）
  useEffect(() => {
    let attempts = 0;
    let mounted = true;

    const rememberServerMode = (status: any) => {
      if (typeof status?.serverMode !== "boolean") return;
      const serverMode = status.serverMode as boolean;
      setState((prev) => (prev.serverMode === serverMode ? prev : { ...prev, serverMode }));
    };

    const poll = async () => {
      if (!mounted) return;
      try {
        const status = await GetAuthStatus();
        if (!mounted) return;
        rememberServerMode(status);
        if (status.loggedIn) {
          setState((prev: any) => ({
            ...prev,
            loggedIn: true,
            accessToken: status.accessToken || prev.accessToken || "",
            refreshToken: status.refreshToken || prev.refreshToken || "",
            user: status.user || prev.user || null,
            serverMode: typeof status.serverMode === "boolean" ? status.serverMode : prev.serverMode,
            authMode: parseAuthMode(status.authMode) ?? prev.authMode,
            loading: false,
            error: null,
          }));
        } else {
          // 永续轮询，前 5 次 1s，之后 3s
          setTimeout(poll, attempts < 5 ? 1000 : 3000);
          attempts++;
        }
      } catch {
        setTimeout(poll, 3000);
        attempts++;
      }
    };

    poll();
    return () => {
      mounted = false;
    };
  }, []);

  // 监听 auth:login 事件（实时响应登录）
  useEffect(() => {
    try {
      // @ts-ignore
      const unlogin = Events.On("auth:login", (data: any) => {
        setApiKeyDialogOpen(false);
        setState((prev: any) => ({
          ...prev,
          loggedIn: true,
          accessToken: data.accessToken || "",
          refreshToken: data.refreshToken || "",
          user: data.user || null,
          authMode: parseAuthMode(data.authMode) ?? "session",
          loading: false,
          error: null,
        }));
      });
      // @ts-ignore
      const unlogout = Events.On("auth:logout", () => {
        setState((prev) => ({ ...defaultAuthState, serverMode: prev.serverMode, loading: false }));
      });
      return () => {
        unlogin();
        unlogout();
      };
    } catch {}
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        startLogin,
        loginWithApiKey,
        logout,
        getAuthStatus,
        apiKeyDialogOpen,
        openApiKeyDialog,
        closeApiKeyDialog,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
