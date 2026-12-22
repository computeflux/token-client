import AppHeader from "@/components/AppHeader";
import ResizeHandles from "@/components/ResizeHandles";
import Sidebar from "@/components/Sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import type React from "react";
import { useEffect, useState } from "react";
import { GetPlatform } from "../../bindings/token-wails/app/app.js";

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { serverMode } = useAuth();
  const [isLinux, setIsLinux] = useState(false);

  useEffect(() => {
    GetPlatform()
      .then((p) => setIsLinux(p === "linux"))
      .catch(() => {
        const ua = navigator.userAgent.toLowerCase();
        setIsLinux(ua.includes("linux"));
      });
  }, []);

  return (
    <div
      className={cn(
        "flex h-screen overflow-hidden",
        isLinux && "shadow-2xl",
        isLinux && !serverMode && "border border-window-border",
      )}
    >
      {/* 原生 resize 手柄（最小宽高由 Go 端 MinWidth/MinHeight 约束） */}
      <ResizeHandles />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />
        <main className="relative m-2 mt-0 min-h-0 flex-1 overflow-y-auto rounded-[15px] bg-background">
          <div className="relative min-h-full">{children}</div>
        </main>
      </div>
    </div>
  );
};

export default Layout;
