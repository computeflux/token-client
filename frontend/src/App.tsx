import Layout from "@/components/Layout";
import PageRouter from "@/components/PageRouter";
import ServerApiKeyDialog from "@/components/ServerApiKeyDialog";
import UpdateNotifier from "@/components/UpdateNotifier";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { ErrorLogProvider } from "@/contexts/ErrorLogContext";
import { ModelsProvider } from "@/contexts/ModelsContext";
import { NavigationProvider } from "@/contexts/NavigationContext";
import { SettingsProvider } from "@/contexts/SettingsContext";

function App() {
  return (
    <ThemeProvider defaultTheme="light" defaultPalette="aubergine" storageKey="token-client-theme">
      <AuthProvider>
        <ModelsProvider>
          <SettingsProvider>
            <NavigationProvider>
              <ErrorLogProvider>
                {/* 登录非必须：仅算力共享页内展示 LoginBanner 登录提醒 */}
                <Layout>
                  <Toaster />
                  <UpdateNotifier />
                  <ServerApiKeyDialog />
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
