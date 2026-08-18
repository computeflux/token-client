import Layout from "@/components/Layout";
import PageRouter from "@/components/PageRouter";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { ErrorLogProvider } from "@/contexts/ErrorLogContext";
import { ModelsProvider } from "@/contexts/ModelsContext";
import { NavigationProvider } from "@/contexts/NavigationContext";
import { SettingsProvider } from "@/contexts/SettingsContext";

function App() {
  return (
    <ThemeProvider defaultTheme="dark" storageKey="token-client-theme">
      <AuthProvider>
        <ModelsProvider>
          <SettingsProvider>
            <NavigationProvider>
              <ErrorLogProvider>
                {/* 登录非必须：LoginGuard 不再拦截，未登录提示由页面内 LoginBanner 负责 */}
                <Layout>
                  <Toaster />
                  <PageRouter />
                </Layout>
              </ErrorLogProvider>
            </NavigationProvider>
          </SettingsProvider>
        </ModelsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
