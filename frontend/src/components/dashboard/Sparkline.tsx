import { cn } from "@/lib/utils";

interface SparklineProps {
  data: number[];
  width?: number;
  height?: number;
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  className?: string;
}

export function Sparkline({
  data,
  width = 240,
  height = 64,
  stroke = "oklch(0.76 0.18 158.5)",
  fill = "oklch(0.76 0.18 158.5)",
  strokeWidth = 2,
  className,
}: SparklineProps) {
  if (data.length < 2) return null;

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const bleed = strokeWidth;
  const viewH = height + bleed * 2;
  const innerW = width;
  const innerH = height;

  const points = data.map((value, i) => {
    const x = (i / (data.length - 1)) * innerW;
    const y = bleed + innerH - ((value - min) / range) * innerH;
    return [x, y] as const;
  });

  const pathD = points
    .map(
      ([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`,
    )
    .join(" ");

  const areaD = `${pathD} L ${width} ${viewH} L 0 ${viewH} Z`;

  return (
    <svg
      role="img"
      aria-label="Activity sparkline"
      viewBox={`0 0 ${width} ${viewH}`}
      className={cn("w-full h-full", className)}
      preserveAspectRatio="none"
    >
      <path d={areaD} fill={fill} className="sparkline-area" />
      <path
        d={pathD}
        stroke={stroke}
        strokeWidth={strokeWidth}
        className="sparkline-path"
      />
    </svg>
  );
}
