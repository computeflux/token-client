import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";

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
  port: number;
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
  port: 0,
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
      const status = await window.go.main.App.GetAuthStatus();
      setState((prev) => ({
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
      const result = await window.go.main.App.StartLogin(authUrl || "");
      setState((prev) => ({
        ...prev,
        loginUrl: result.loginUrl || "",
        port: result.port || 0,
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
      await window.go.main.App.Logout();
      setState({ ...defaultAuthState, loading: false });
    } catch (err) {
      console.error("Logout error:", err);
      setState((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  // Listen for auth events from Go backend
  useEffect(() => {
    const loginHandler = (data: {
      accessToken: string;
      refreshToken: string;
      user: UserInfo;
    }) => {
      setState((prev) => ({
        ...prev,
        loggedIn: true,
        accessToken: data.accessToken || "",
        refreshToken: data.refreshToken || "",
        user: data.user || null,
        loading: false,
        error: null,
      }));
    };

    const logoutHandler = () => {
      setState({ ...defaultAuthState, loading: false });
    };

    let cancelLogin: () => void = () => {};
    let cancelLogout: () => void = () => {};

    try {
      cancelLogin = window.runtime.EventsOn("auth:login", loginHandler);
      cancelLogout = window.runtime.EventsOn("auth:logout", logoutHandler);
    } catch (err) {
      console.error("Failed to subscribe to auth events:", err);
    }

    getAuthStatus();

    return () => {
      cancelLogin();
      cancelLogout();
    };
  }, [getAuthStatus]);

  return (
    <AuthContext.Provider
      value={{ ...state, startLogin, logout, getAuthStatus }}
    >
      {children}
    </AuthContext.Provider>
  );
};
