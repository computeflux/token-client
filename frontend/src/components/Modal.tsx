import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import { type ReactNode, useEffect } from "react";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: string;
}

// 轻量通用弹窗（无额外依赖；背景遮罩 + 居中面板）
export default function Modal({ open, title, onClose, children, width = "max-w-lg" }: ModalProps) {
  // Esc 关闭
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="presentation"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center p-4 justify-center"
      style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: 用 div 模拟 dialog（原生 dialog 需 showModal API 控制，与受控 open 状态不匹配） */}
      <div
        role="dialog"
        aria-modal="true"
        className={cn("w-full rounded-xl flex flex-col border border-border bg-background shadow-xl max-h-[90vh]", width)}
      >
        <div className="flex items-center justify-between mb-1 border-b p-3" style={{ "--wails-draggable": "drag" } as React.CSSProperties}>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-muted-foreground/50 hover:text-muted-foreground hover:bg-accent transition-colors"
          >
            <X size={15} />
          </button>
        </div>
        <div className="p-3  overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
