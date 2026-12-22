import { Events } from "@wailsio/runtime";
import type React from "react";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { GetGatewayStatus, GetModels, GetProxyStatus } from "../../bindings/token-wails/app/app.js";

export interface ModelItem {
  id: number;
  name: string;
  upstreamName: string;
  displayName: string;
  providerName: string;
  modelID: string;
  owner: string;
  providerID: number;
  inputModalities: string[];
  contextLength: number;
  inPrice: number;
  cachedPrice: number;
  outPrice: number;
  isActive: boolean;
  createdAt: number;
  providerType: number;
  modelType: number;
  uri: string;
  apiKeys: string[];
  source: string; // "gateway" | "local"
}

export interface GatewayStatus {
  connected: boolean;
  address: string;
  reconnecting: boolean;
  modelCount: number;
}

interface ModelsContextType {
  models: ModelItem[];
  loading: boolean;
  error: string | null;
  selectedModel: ModelItem | null;
  selectModel: (model: ModelItem | null) => void;
  refresh: () => void;
  refreshRunningProxies: () => Promise<void>;
  runningProxies: Set<string>;
  proxyAvailable: Set<string>;
  forwardingStartTimes: Record<string, number>;
  gatewayStatus: GatewayStatus | null;
}

const ModelsContext = createContext<ModelsContextType | undefined>(undefined);

export const useModels = () => {
  const ctx = useContext(ModelsContext);
  if (!ctx) throw new Error("useModels must be inside ModelsProvider");
  return ctx;
};

export const ModelsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [models, setModels] = useState<ModelItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelItem | null>(null);
  const [runningProxies, setRunningProxies] = useState<Set<string>>(new Set());
  const [proxyAvailable, setProxyAvailable] = useState<Set<string>>(new Set());
  const [forwardingStartTimes, setForwardingStartTimes] = useState<Record<string, number>>({});
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatus | null>(null);

  const runningProxiesRef = useRef(runningProxies);
  const proxyAvailableRef = useRef(proxyAvailable);
  useEffect(() => {
    runningProxiesRef.current = runningProxies;
  }, [runningProxies]);
  useEffect(() => {
    proxyAvailableRef.current = proxyAvailable;
  }, [proxyAvailable]);

  const updateProxyStatus = useCallback((status: any[]) => {
    const running = new Set<string>();
    const available = new Set<string>();
    for (const s of status || []) {
      if (s.running) running.add(s.modelName);
      if (s.available) available.add(s.modelName);
    }

    const setsEqual = (a: Set<string>, b: Set<string>) => {
      if (a.size !== b.size) return false;
      for (const x of a) if (!b.has(x)) return false;
      return true;
    };

    const prevRunning = runningProxiesRef.current;
    const prevAvailable = proxyAvailableRef.current;

    const runningChanged = !setsEqual(prevRunning, running);
    const availableChanged = !setsEqual(prevAvailable, available);

    if (!runningChanged && !availableChanged) return;

    if (runningChanged) setRunningProxies(running);
    if (availableChanged) setProxyAvailable(available);

    setForwardingStartTimes((prev) => {
      const next: Record<string, number> = {};
      const now = Date.now();
      let changed = false;
      for (const modelName of running) {
        const isAvailable = available.has(modelName);
        const wasRunning = prevRunning.has(modelName);
        const wasAvailable = prevAvailable.has(modelName);
        if (isAvailable && (!wasRunning || !wasAvailable)) {
          next[modelName] = now;
          changed = true;
        } else if (prev[modelName]) {
          next[modelName] = prev[modelName];
        }
      }
      if (!changed && Object.keys(next).length === Object.keys(prev).length) {
        return prev;
      }
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await GetModels();
      setModels(result || []);
      // 同步代理状态
      const status = await GetProxyStatus();
      updateProxyStatus(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [updateProxyStatus]);

  const refreshRunningProxies = useCallback(async () => {
    try {
      const status = await GetProxyStatus();
      updateProxyStatus(status);
    } catch {
      // silently ignore errors when refreshing proxy status
    }
  }, [updateProxyStatus]);

  const refreshGatewayStatus = useCallback(async () => {
    try {
      const status = (await GetGatewayStatus()) as unknown as GatewayStatus | null;
      setGatewayStatus(status ?? null);
    } catch {
      // silently ignore errors when refreshing gateway status
    }
  }, []);

  useEffect(() => {
    refresh();
    refreshGatewayStatus();
  }, [refresh, refreshGatewayStatus]);

  // 每 5 分钟刷新一次模型列表
  useEffect(() => {
    const interval = setInterval(
      () => {
        refresh();
      },
      5 * 60 * 1000,
    );
    return () => clearInterval(interval);
  }, [refresh]);

  // 监听 Go 侧健康检查触发的 proxy:changed 事件
  useEffect(() => {
    // @ts-ignore v3 custom event types
    const unlisten = Events.On("proxy:changed", () => {
      refreshRunningProxies();
    });
    return unlisten;
  }, [refreshRunningProxies]);

  // 监听网关连接状态推送
  useEffect(() => {
    // @ts-ignore v3 custom event types
    const unlisten = Events.On("gateway:status", (payload: unknown) => {
      const raw = payload as { data?: GatewayStatus } | GatewayStatus | null;
      const status =
        raw && typeof raw === "object" && "data" in raw && raw.data
          ? raw.data
          : (raw as GatewayStatus | null);
      if (status && typeof status === "object" && "connected" in status) {
        setGatewayStatus(status as GatewayStatus);
      } else {
        refreshGatewayStatus();
      }
    });
    return unlisten;
  }, [refreshGatewayStatus]);

  // 登录/登出后刷新模型列表（登录后拉取网关模型，登出后回退本地模型）
  useEffect(() => {
    // @ts-ignore v3 custom event types
    const unLogin = Events.On("auth:login", () => {
      refresh();
    });
    // @ts-ignore v3 custom event types
    const unLogout = Events.On("auth:logout", () => {
      refresh();
    });
    return () => {
      unLogin();
      unLogout();
    };
  }, [refresh]);

  // 定时轮询代理状态（15 秒一次，兜底）
  useEffect(() => {
    const interval = setInterval(() => {
      refreshRunningProxies();
      refreshGatewayStatus();
    }, 15000);
    return () => clearInterval(interval);
  }, [refreshRunningProxies, refreshGatewayStatus]);

  const selectModel = useCallback((model: ModelItem | null) => {
    setSelectedModel(model);
  }, []);

  return (
    <ModelsContext.Provider
      value={{
        models,
        loading,
        error,
        selectedModel,
        selectModel,
        refresh,
        refreshRunningProxies,
        runningProxies,
        proxyAvailable,
        forwardingStartTimes,
        gatewayStatus,
      }}
    >
      {children}
    </ModelsContext.Provider>
  );
};
