import { cn } from "@/lib/utils";
import { Window } from "@wailsio/runtime";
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

  return (
    <div
      className="flex items-center gap-1.5"
      style={{ "--wails-draggable": "no-drag" } as React.CSSProperties}
    >
      {/* Close — red, hides to tray */}
      <button
        type="button"
        onClick={handleClose}
        className={cn(
          "w-3 h-3 rounded-full transition-colors",
          dimmed ? "bg-[#888]" : "bg-[#FF5F57] hover:bg-[#FF3B2E]",
        )}
        aria-label="Close to tray"
      />

      {/* Minimise — yellow */}
      <button
        type="button"
        onClick={handleMinimise}
        className={cn(
          "w-3 h-3 rounded-full transition-colors",
          dimmed ? "bg-[#888]" : "bg-[#FEBC2E] hover:bg-[#FF9F0A]",
        )}
        aria-label="Minimize"
      />

      {/* Fullscreen — green, toggles fullscreen */}
      <button
        type="button"
        onClick={handleFullscreen}
        className={cn(
          "w-3 h-3 rounded-full transition-colors",
          dimmed
            ? "bg-[#888]"
            : isFullscreen
              ? "bg-[#666] hover:bg-[#888]"
              : "bg-[#28C840] hover:bg-[#00B028]",
        )}
        aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      />
    </div>
  );
};

export default TrafficLights;
