import ResizeHandles from "@/components/ResizeHandles";
import Sidebar from "@/components/Sidebar";
import TitleBar from "@/components/TitleBar";
import type React from "react";

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  return (
    <div className="h-screen overflow-hidden">
      <ResizeHandles />
      <div className="flex">
        <Sidebar />
        <div className="flex-1 flex bg-background/97 flex-col h-screen min-w-0">
          <TitleBar />
          <main className="flex-1 overflow-y-auto min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
};

export default Layout;
