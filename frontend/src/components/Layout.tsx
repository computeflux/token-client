import ResizeHandles from "@/components/ResizeHandles";
import Sidebar from "@/components/Sidebar";
import TitleBar from "@/components/TitleBar";
import { cn } from "@/lib/utils";
import type React from "react";
import { useState } from "react";

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const toggleSidebar = () => {
    setIsSidebarCollapsed(!isSidebarCollapsed);
  };

  return (
    <div className="h-screen bg-background overflow-hidden">
      <ResizeHandles />
      <div className="flex">
        <Sidebar
          isCollapsed={isSidebarCollapsed}
          toggleSidebar={toggleSidebar}
        />
        <div
          className={cn(
            "flex-1 flex flex-col h-screen transition-all duration-300 ease-in-out",
          )}
        >
          <TitleBar />
          <main className="flex-1 overflow-y-auto">{children}</main>
        </div>
      </div>
    </div>
  );
};

export default Layout;
