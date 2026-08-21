import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { Events } from "@wailsio/runtime";
import { useNavigation } from "@/contexts/NavigationContext";
import { GetErrorLogs, ClearErrorLogs } from "../../bindings/token-wails/app/app.js";

export interface ErrorLogEntry {
  id: number;
  time: string;
  model?: string;
  provider?: string;
  stage: string;
  statusCode?: number;
  message: string;
}

interface ErrorLogContextType {
  entries: ErrorLogEntry[];
  unreadCount: number;
  loading: boolean;
  refresh: () => Promise<void>;
  clear: () => Promise<void>;
}

const ErrorLogContext = createContext<ErrorLogContextType | undefined>(
  undefined,
);

export const useErrorLog = () => {
  const ctx = useContext(ErrorLogContext);
  if (!ctx) throw new Error("useErrorLog must be used within ErrorLogProvider");
  return ctx;
};

const MAX_ENTRIES = 500;

export const ErrorLogProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const { currentPage } = useNavigation();
  const [entries, setEntries] = useState<ErrorLogEntry[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await GetErrorLogs();
      setEntries(result || []);
    } catch {
      // ignore errors
    } finally {
      setLoading(false);
    }
  }, []);

  const clear = useCallback(async () => {
    await ClearErrorLogs();
    setEntries([]);
    setUnreadCount(0);
  }, []);

  // 首次挂载拉取一次
  useEffect(() => {
    refresh();
  }, [refresh]);

  // 页面激活时清掉未读数
  useEffect(() => {
    if (currentPage === "error-log") setUnreadCount(0);
  }, [currentPage]);

  // 监听 Go 侧新错误事件，实时追加
  useEffect(() => {
    // @ts-ignore v3 custom event types
    const unlisten = Events.On("proxy:error", (e: ErrorLogEntry) => {
      if (currentPage !== "error-log") {
        setUnreadCount((c) => c + 1);
      }
      setEntries((prev) => [e, ...prev].slice(0, MAX_ENTRIES));
    });
    return unlisten;
  }, [currentPage]);

  return (
    <ErrorLogContext.Provider
      value={{ entries, unreadCount, loading, refresh, clear }}
    >
      {children}
    </ErrorLogContext.Provider>
  );
};
