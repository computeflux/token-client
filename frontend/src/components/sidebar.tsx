import { ModeToggle } from "@/components/mode-toggle";
import { useNavigation } from "@/contexts/NavigationContext";
import { ChevronLeft, Home, MessageSquare, Zap, Box } from "lucide-react";
import type React from "react";
import Logo from "@/components/Logo";
import { cn } from "@/lib/utils";

interface SidebarProps {
  isCollapsed: boolean;
  toggleSidebar: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ isCollapsed, toggleSidebar }) => {
  const { currentPage, setCurrentPage } = useNavigation();

  const navItems = [
    { id: "welcome" as const, icon: Home, label: "Home" },
    { id: "claude" as const, icon: MessageSquare, label: "Claude" },
    { id: "chatgpt" as const, icon: Zap, label: "ChatGPT" },
    { id: "ollama" as const, icon: Box, label: "Ollama" },
  ];

  return (
    <aside
      className={cn(
        "bg-background text-foreground flex flex-col border-r border-border transition-all duration-300 ease-in-out flex-shrink-0",
        isCollapsed ? "w-16" : "w-52",
      )}
    >
      {/* Brand — draggable */}
      <div
        className="flex items-center gap-2 p-3 border-b border-border h-[52px]"
        style={{ "--wails-draggable": "drag" } as React.CSSProperties}
      >
        <Logo className="w-6 h-6 flex-shrink-0" />
        <span
          className={cn(
            "text-sm font-extrabold tracking-tight transition-opacity duration-300",
            isCollapsed && "opacity-0",
          )}
        >
          &nbsp;TOKEN<span className="text-primary"> PROXY</span>
        </span>
      </div>
      {/* Nav */}
      <nav className="flex-1 p-2.5 space-y-1.5">
        {navItems.map(({ id, icon: Icon, label }) => (
          <button
            type="button"
            key={id}
            onClick={() => setCurrentPage(id)}
            style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
            className={cn(
              "w-full flex items-center gap-2.5 p-2.5 rounded-lg text-sm font-medium transition-all duration-200",
              currentPage === id
                ? "bg-primary text-primary-foreground shadow-md"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              isCollapsed && "justify-center",
            )}
          >
            <Icon size={18} />
            <span
              className={cn(
                "transition-opacity",
                isCollapsed && "opacity-0 hidden",
              )}
            >
              {label}
            </span>
          </button>
        ))}
      </nav>

      {/* Footer: Collapse & Mode Toggle */}
      <div className="p-2 border-t border-border flex items-center justify-between">
        <button
          onClick={toggleSidebar}
          style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
          className={`p-2 ${cn(isCollapsed && "m-auto")} rounded-lg hover:bg-accent`}
        >
          <ChevronLeft
            size={18}
            className={cn(
              "transition-transform duration-300",
              isCollapsed && "rotate-180",
            )}
          />
        </button>
        <div className={cn(isCollapsed && "hidden")}>
          <ModeToggle />
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
