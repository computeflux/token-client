import { cn } from "@/lib/utils";
import type React from "react";

interface RadioOption {
  value: string;
  label: string;
}

interface RadioGroupProps {
  options: RadioOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export const RadioGroup: React.FC<RadioGroupProps> = ({
  options,
  value,
  onChange,
  disabled,
}) => {
  return (
    <div className="flex flex-col gap-2">
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-xl text-sm transition-colors text-left",
              active
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:bg-secondary/50",
              disabled && "opacity-50 cursor-not-allowed",
            )}
          >
            <span
              className={cn(
                "w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center",
                active
                  ? "border-foreground"
                  : "border-muted-foreground/40",
              )}
            >
              {active && (
                <span className="w-2 h-2 rounded-full bg-foreground" />
              )}
            </span>
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
};
