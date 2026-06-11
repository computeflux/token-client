import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";

// ── Types ───────────────────────────────────────────────────

interface AuthState {
  loggedIn: boolean;
  accessToken: string;
  refreshToken: string;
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

  // Get current auth status from Go backend
  const getAuthStatus = useCallback(async () => {
    try {
      const status = await window.go.main.App.GetAuthStatus();
      setState((prev) => ({
        ...prev,
        loggedIn: status.loggedIn,
        accessToken: status.accessToken || "",
        refreshToken: status.refreshToken || "",
        loading: false,
        error: null,
      }));
    } catch (err) {
      console.error("GetAuthStatus error:", err);
    }
  }, []);

  // Start web login flow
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

  // Logout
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
    // Listen for login event
    const loginHandler = (data: {
      accessToken: string;
      refreshToken: string;
    }) => {
      setState((prev) => ({
        ...prev,
        loggedIn: true,
        accessToken: data.accessToken || "",
        refreshToken: data.refreshToken || "",
        loading: false,
        error: null,
      }));
    };

    // Listen for logout event
    const logoutHandler = () => {
      setState({ ...defaultAuthState, loading: false });
    };

    // Subscribe to events (EventsOn returns an unsubscribe function)
    let cancelLogin: () => void = () => {};
    let cancelLogout: () => void = () => {};

    try {
      cancelLogin = window.runtime.EventsOn("auth:login", loginHandler);
      cancelLogout = window.runtime.EventsOn("auth:logout", logoutHandler);
    } catch (err) {
      console.error("Failed to subscribe to auth events:", err);
    }

    // Check initial auth status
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
