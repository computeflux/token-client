import { cn } from "@/lib/utils";
import type React from "react";

interface StatCardProps {
  children: React.ReactNode;
  className?: string;
  padding?: "sm" | "md" | "lg";
}

export const StatCard: React.FC<StatCardProps> = ({
  children,
  className,
  padding = "md",
}) => {
  const paddingClass = {
    sm: "p-3",
    md: "p-4",
    lg: "p-5",
  }[padding];

  return (
    <div
      className={cn(
        "dashboard-card overflow-hidden transition-colors",
        paddingClass,
        className,
      )}
    >
      {children}
    </div>
  );
};
