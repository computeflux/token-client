import { useEffect, useMemo, useRef, useState } from "react";
import { UPlotChart } from "@/components/ui/uplot";
import { GetProxyTraffic } from "../../bindings/token-wails/app/app.js";

interface TrafficPoint {
  timestamp: number;
  requests: number;
  bytes: number;
}

export interface TrafficStats {
  latestRequests: number;
  totalRequests: number;
}

function aggregateTraffic(
  data: Record<string, TrafficPoint[]>,
): [number[], number[]] {
  const buckets = new Map<number, number>();
  for (const points of Object.values(data || {})) {
    for (const p of points) {
      buckets.set(p.timestamp, (buckets.get(p.timestamp) || 0) + p.requests);
    }
  }
  const sorted = Array.from(buckets.entries()).sort((a, b) => a[0] - b[0]);
  if (sorted.length === 0) {
    return [[], []];
  }
  return [sorted.map(([t]) => t), sorted.map(([, v]) => v)];
}

function calcStats(data: [number[], number[]]): TrafficStats {
  const [, values] = data;
  const total = values.reduce((sum, v) => sum + v, 0);
  const latest = values.length > 0 ? values[values.length - 1] : 0;
  return { latestRequests: latest, totalRequests: total };
}

interface TrafficChartProps {
  className?: string;
  onStats?: (stats: TrafficStats) => void;
}

export function TrafficChart({ className, onStats }: TrafficChartProps) {
  const [raw, setRaw] = useState<Record<string, TrafficPoint[]>>({});

  useEffect(() => {
    let cancelled = false;

    async function fetchTraffic() {
      try {
        const result = (await GetProxyTraffic()) as Record<
          string,
          TrafficPoint[]
        >;
        if (!cancelled) {
          setRaw(result);
        }
      } catch {
        // ignore
      }
    }

    fetchTraffic();
    const id = setInterval(fetchTraffic, 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const data = useMemo(() => aggregateTraffic(raw), [raw]);
  const stats = useMemo(() => calcStats(data), [data]);
  const lastStatsRef = useRef<TrafficStats | null>(null);

  useEffect(() => {
    const last = lastStatsRef.current;
    if (
      !last ||
      last.latestRequests !== stats.latestRequests ||
      last.totalRequests !== stats.totalRequests
    ) {
      lastStatsRef.current = stats;
      onStats?.(stats);
    }
  }, [stats, onStats]);

  const chartData = useMemo<[number[], number[]]>(() => {
    const [xs, ys] = data;
    if (xs.length >= 2) return data;
    const now = Date.now() / 1000;
    return [
      [now - 10, now],
      [0, 0],
    ];
  }, [data]);

  return <UPlotChart data={chartData} className={className} />;
}
