/// <reference types="vite/client" />

declare module "*.svg" {
  const src: string;
  export default src;
}

// Wails runtime types
declare global {
  interface Window {
    go: {
      main: {
        App: {
          AddKey(
            label: string,
            key: string,
            provider: string,
            quota: number,
          ): Promise<any>;
          CheckModelBackend(
            modelName: string,
            backend: string,
            targetURL: string,
          ): Promise<{ ok: boolean; message?: string }>;
          CheckAuth(): Promise<{ valid: boolean; reason?: string }>;
          CreateModel(name: string, port: number): Promise<any>;
          DeleteKey(id: number): Promise<string>;
          DeleteModel(name: string): Promise<string>;
          GetAuthStatus(): Promise<{
            loggedIn: boolean;
            accessToken?: string;
            refreshToken?: string;
            user?: {
              username: string;
              address: string;
              logo: string;
              walletAddress: string;
            } | null;
            loginUrl?: string;
            port: number;
          }>;
          GetLoginURL(): Promise<string>;
          GetModelBackendConfig(modelName: string): Promise<any>;
          GetModels(): Promise<any[]>;
          GetProxyStatus(): Promise<any[]>;
          GetUserInfo(): Promise<{
            username: string;
            address: string;
            logo: string;
            walletAddress: string;
          } | null>;
          GetRelayStatus(): Promise<{ running: boolean; port: number }>;
          GetGatewayStatus(): Promise<{
            connected: boolean;
            address: string;
            reconnecting: boolean;
            modelCount: number;
          }>;
          ListKeys(provider: string): Promise<any[]>;
          ListModels(): Promise<any[]>;
          Logout(): Promise<string>;
          SetModelBackend(
            modelName: string,
            backend: string,
            url: string,
            enabled: boolean,
          ): Promise<{ localURL?: string; running?: boolean; error?: string }>;
          SetRelayPort(
            port: number,
          ): Promise<{ running: boolean; port: number }>;
          StartLogin(authUrl: string): Promise<{
            loggedIn: boolean;
            accessToken?: string;
            refreshToken?: string;
            user?: any;
            loginUrl?: string;
            port: number;
          }>;
          StartModel(name: string): Promise<any>;
          StopAuthServer(): Promise<void>;
          StopModel(name: string): Promise<any>;
          TogglePauseKey(id: number): Promise<any>;
          ToggleRelay(): Promise<{ running: boolean; port: number }>;
        };
      };
    };
    runtime: {
      EventsOn(eventName: string, callback: (...data: any) => void): () => void;
      EventsOff(eventName: string): void;
      EventsEmit(eventName: string, ...data: any): void;
      BrowserOpenURL(url: string): void;
      WindowShow(): void;
      WindowHide(): void;
      Quit(): void;
      LogPrint(message: string): void;
      LogError(message: string): void;
    };
  }
}

export {};
