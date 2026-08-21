import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { Events } from "@wailsio/runtime";
import {
  GetAuthStatus,
  StartLogin,
  Logout,
} from "../../bindings/token-wails/app/app.js";

// ── Types ───────────────────────────────────────────────────

export interface UserInfo {
  username: string;
  address: string;
  logo: string;
  walletAddress: string;
}

interface AuthState {
  loggedIn: boolean;
  accessToken: string;
  refreshToken: string;
  user: UserInfo | null;
  loginUrl: string;
  loading: boolean;
  error: string | null;
}

interface AuthContextType extends AuthState {
  startLogin: (authUrl?: string) => void;
  logout: () => void;
  getAuthStatus: () => void;
}

const defaultAuthState: AuthState = {
  loggedIn: false,
  accessToken: "",
  refreshToken: "",
  user: null,
  loginUrl: "",
  loading: false,
  error: null,
};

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

  const getAuthStatus = useCallback(async () => {
    try {
      const status = await GetAuthStatus();
      setState((prev: any) => ({
        ...prev,
        loggedIn: status.loggedIn,
        // 不覆盖真实 token（GetAuthStatus 返回的是脱敏 token）
        accessToken: prev.accessToken || status.accessToken || "",
        refreshToken: prev.refreshToken || status.refreshToken || "",
        user: status.user || null,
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
      setState((prev) => ({
        ...prev,
        loginUrl: result.loginUrl || "",
        loading: false,
      }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: String(err),
      }));
    }
  }, []);

  const logout = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true }));
    try {
      await Logout();
      setState({ ...defaultAuthState, loading: false });
    } catch (err) {
      console.error("Logout error:", err);
      setState((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  // 轮询登录状态（避免 Events.On 竞态）
  useEffect(() => {
    let attempts = 0;
    let mounted = true;

    const poll = async () => {
      if (!mounted) return;
      try {
        const status = await GetAuthStatus();
        if (!mounted) return;
        if (status.loggedIn) {
          setState((prev: any) => ({
            ...prev,
            loggedIn: true,
            accessToken: status.accessToken || prev.accessToken || "",
            refreshToken: status.refreshToken || prev.refreshToken || "",
            user: status.user || prev.user || null,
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
        setState((prev: any) => ({
          ...prev,
          loggedIn: true,
          accessToken: data.accessToken || "",
          refreshToken: data.refreshToken || "",
          user: data.user || null,
          loading: false,
          error: null,
        }));
      });
      // @ts-ignore
      const unlogout = Events.On("auth:logout", () => {
        setState({ ...defaultAuthState, loading: false });
      });
      return () => {
        unlogin();
        unlogout();
      };
    } catch {}
  }, []);

  return (
    <AuthContext.Provider
      value={{ ...state, startLogin, logout, getAuthStatus }}
    >
      {children}
    </AuthContext.Provider>
  );
};
