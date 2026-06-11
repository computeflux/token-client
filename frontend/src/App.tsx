import Layout from "@/components/Layout";
import PageRouter from "@/components/PageRouter";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { NavigationProvider } from "@/contexts/NavigationContext";
import { SettingsProvider } from "@/contexts/SettingsContext";

function App() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="token-client-theme">
      <AuthProvider>
        <SettingsProvider>
          <NavigationProvider>
            <Layout>
              <Toaster />
              <PageRouter />
            </Layout>
          </NavigationProvider>
        </SettingsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
