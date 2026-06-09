import { Minus, X } from "lucide-react";
import type React from "react";
import { WindowMinimise, WindowHide } from "../../wailsjs/runtime/runtime";
import { useNavigation } from "@/contexts/NavigationContext";

const pageTitles: Record<string, string> = {
  welcome: "Token Client",
  claude: "Claude - API Keys",
  chatgpt: "ChatGPT - API Keys",
  ollama: "Ollama - Models",
};

const TitleBar: React.FC = () => {
  const { currentPage } = useNavigation();
  const title = pageTitles[currentPage] || "Token Client";

  return (
    <div
      className="h-[52px] flex items-center justify-between px-3 border-b border-border select-none"
      style={{ "--wails-draggable": "drag" } as React.CSSProperties}
    >
      <span className="text-sm text-muted-foreground pl-2">{title}</span>
      <div
        className="flex items-center h-full"
        style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
      >
        <button
          onClick={WindowMinimise}
          className="h-full px-3 hover:bg-accent transition-colors"
          aria-label="Minimize"
        >
          <Minus size={14} />
        </button>
        <button
          onClick={WindowHide}
          className="h-full px-3 hover:bg-destructive hover:text-destructive-foreground transition-colors"
          aria-label="Close to tray"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
};

export default TitleBar;
