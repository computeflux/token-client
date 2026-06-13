import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";

export interface ModelItem {
  id: number;
  name: string;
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
  uri: string;
  apiKeys: string[];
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
}

const ModelsContext = createContext<ModelsContextType | undefined>(undefined);

export const useModels = () => {
  const ctx = useContext(ModelsContext);
  if (!ctx) throw new Error("useModels must be inside ModelsProvider");
  return ctx;
};

export const ModelsProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [models, setModels] = useState<ModelItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelItem | null>(null);
  const [runningProxies, setRunningProxies] = useState<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await window.go.main.App.GetModels();
      setModels(result || []);
      // 同步代理状态
      const status = await window.go.main.App.GetProxyStatus();
      const running = new Set<string>();
      (status || []).forEach((s: any) => {
        if (s.running) running.add(s.modelName);
      });
      setRunningProxies(running);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshRunningProxies = useCallback(async () => {
    try {
      const status = await window.go.main.App.GetProxyStatus();
      const running = new Set<string>();
      (status || []).forEach((s: any) => {
        if (s.running) running.add(s.modelName);
      });
      setRunningProxies(running);
    } catch {
      // silently ignore errors when refreshing proxy status
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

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
      }}
    >
      {children}
    </ModelsContext.Provider>
  );
};
