import ResizeHandles from "@/components/ResizeHandles";
import Sidebar from "@/components/Sidebar";
import TitleBar from "@/components/TitleBar";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import type React from "react";
import { GetPlatform } from "../../bindings/token-wails/app/app.js";

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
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
    <div className={cn("h-screen overflow-hidden", isLinux && "border border-border shadow-2xl")}>
      {/* 原生 resize 手柄（最小宽高由 Go 端 MinWidth/MinHeight 约束） */}
      <ResizeHandles />
      <div className="flex h-full">
        <Sidebar />
        <div className="flex-1 flex bg-background/97 flex-col h-full min-w-0">
          <TitleBar />
          <main className="flex-1 overflow-y-auto min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
};

export default Layout;
