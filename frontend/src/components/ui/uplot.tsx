import { useEffect, useRef } from "react";
import UPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { cn } from "@/lib/utils";

interface UPlotChartProps {
  data: UPlot.AlignedData;
  className?: string;
}

function padData(data: UPlot.AlignedData): UPlot.AlignedData {
  const [xs, ...rest] = data as [number[], ...(number | null | undefined)[][]];
  return [
    xs,
    ...rest.map((series) => series.map((v) => (v == null ? v : v + 10))),
  ] as UPlot.AlignedData;
}

export function UPlotChart({ data, className }: UPlotChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const uplotRef = useRef<UPlot | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: initial chart creation only; data updates via setData
  useEffect(() => {
    if (!containerRef.current) return;

    const width = containerRef.current.clientWidth;
    const height = (width * 40) / 100;

    const opts: UPlot.Options = {
      width: Math.max(width, 100),
      height: Math.max(height, 80),
      pxAlign: false,
      cursor: { show: false },
      select: { show: false } as UPlot.Select,
      legend: { show: false },
      scales: {
        x: { time: true },
        y: { auto: true },
      },
      axes: [{ show: false }, { show: false }],
      series: [
        { label: "Time", value: () => "" },
        {
          label: "Requests",
          stroke: "#d7d7d7",
          fill: (self) => {
            const gradient = self.ctx.createLinearGradient(
              0,
              0,
              0,
              self.height,
            );
            gradient.addColorStop(0, "rgba(215, 215, 215, 0.65)");
            gradient.addColorStop(1, "rgba(215, 215, 215, 0.40)");
            return gradient;
          },
          width: 2,
          points: { show: false },
          paths: (
            UPlot.paths.spline as NonNullable<typeof UPlot.paths.spline>
          )(),
        },
      ],
      padding: [0, 0, 0, 0],
    };

    uplotRef.current = new UPlot(opts, padData(data), containerRef.current);

    const updateSize = () => {
      if (!containerRef.current || !uplotRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      uplotRef.current.setSize({
        width: Math.max(rect.width, 100),
        height: Math.max(rect.height, 80),
      });
    };

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        uplotRef.current?.setSize({
          width: Math.max(cr.width, 100),
          height: Math.max(cr.height, 80),
        });
      }
    });

    if (containerRef.current) {
      ro.observe(containerRef.current);
    }
    window.addEventListener("resize", updateSize);

    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateSize);
      uplotRef.current?.destroy();
      uplotRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (uplotRef.current) {
      uplotRef.current.setData(padData(data));
    }
  }, [data]);

  return (
    <div
      ref={containerRef}
      className={cn("w-full h-full min-w-0 overflow-hidden", className)}
    />
  );
}
