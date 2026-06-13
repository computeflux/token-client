import Layout from "@/components/Layout";
import LoginGuard from "@/components/LoginGuard";
import PageRouter from "@/components/PageRouter";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { ModelsProvider } from "@/contexts/ModelsContext";
import { NavigationProvider } from "@/contexts/NavigationContext";
import { SettingsProvider } from "@/contexts/SettingsContext";

function App() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="token-client-theme">
      <AuthProvider>
        <ModelsProvider>
          <SettingsProvider>
            <NavigationProvider>
              <LoginGuard>
                <Layout>
                  <Toaster />
                  <PageRouter />
                </Layout>
              </LoginGuard>
            </NavigationProvider>
          </SettingsProvider>
        </ModelsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
