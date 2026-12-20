import { cn } from "@/lib/utils";
import { Window } from "@wailsio/runtime";
import { Maximize2Icon, Minimize2Icon, MinusIcon, XIcon } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";

const TrafficLights: React.FC = () => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isFocused, setIsFocused] = useState(true);

  useEffect(() => {
    const tick = () => {
      Window.IsFullscreen().then(setIsFullscreen);
      Window.IsFocused().then(setIsFocused);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, []);

  const handleClose = useCallback(() => Window.Hide(), []);
  const handleMinimise = useCallback(() => Window.Minimise(), []);
  const handleFullscreen = useCallback(() => Window.ToggleFullscreen(), []);

  const dimmed = !isFocused;
  const iconClass = cn(
    "pointer-events-none size-2 text-black/60 opacity-0 transition-opacity",
    !dimmed && "group-hover/traffic:opacity-100",
  );

  return (
    <div
      className="group/traffic flex items-center gap-2"
      style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
    >
      {/* Close — red, hides to tray */}
      <button
        type="button"
        onClick={handleClose}
        className={cn(
          "flex size-3 items-center justify-center rounded-full transition-colors",
          dimmed ? "bg-[#888]" : "bg-[#FF5F57] hover:bg-[#FF3B2E]",
        )}
        aria-label="Close to tray"
      >
        <XIcon className={iconClass} strokeWidth={2.5} />
      </button>

      {/* Minimise — yellow */}
      <button
        type="button"
        onClick={handleMinimise}
        className={cn(
          "flex size-3 items-center justify-center rounded-full transition-colors",
          dimmed ? "bg-[#888]" : "bg-[#FEBC2E] hover:bg-[#FF9F0A]",
        )}
        aria-label="Minimize"
      >
        <MinusIcon className={iconClass} strokeWidth={2.5} />
      </button>

      {/* Fullscreen — green, toggles fullscreen */}
      <button
        type="button"
        onClick={handleFullscreen}
        className={cn(
          "flex size-3 items-center justify-center rounded-full transition-colors",
          dimmed
            ? "bg-[#888]"
            : isFullscreen
              ? "bg-[#666] hover:bg-[#888]"
              : "bg-[#28C840] hover:bg-[#00B028]",
        )}
        aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      >
        {isFullscreen ? (
          <Minimize2Icon className={iconClass} strokeWidth={2.5} />
        ) : (
          <Maximize2Icon className={iconClass} strokeWidth={2.5} />
        )}
      </button>
    </div>
  );
};

export default TrafficLights;
