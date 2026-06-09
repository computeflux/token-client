import { useCallback, useEffect, useRef } from "react";
import {
  WindowGetSize,
  WindowSetSize,
  WindowGetPosition,
  WindowSetPosition,
} from "../../wailsjs/runtime/runtime";

type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const cursorMap: Record<Edge, string> = {
  n: "n-resize",
  s: "s-resize",
  e: "e-resize",
  w: "w-resize",
  ne: "ne-resize",
  nw: "nw-resize",
  se: "se-resize",
  sw: "sw-resize",
};

const edges: { edge: Edge; className: string }[] = [
  { edge: "n", className: "fixed top-0 left-0 right-0 z-50" },
  { edge: "s", className: "fixed bottom-0 left-0 right-0 z-50" },
  { edge: "e", className: "fixed top-0 right-0 bottom-0 z-50" },
  { edge: "w", className: "fixed top-0 left-0 bottom-0 z-50" },
  { edge: "ne", className: "fixed top-0 right-0 z-50" },
  { edge: "nw", className: "fixed top-0 left-0 z-50" },
  { edge: "se", className: "fixed bottom-0 right-0 z-50" },
  { edge: "sw", className: "fixed bottom-0 left-0 z-50" },
];

const EDGE_SIZE = 4;
const CORNER_SIZE = 8;

const ResizeHandles = () => {
  const resizing = useRef<Edge | null>(null);
  const startPos = useRef({ x: 0, y: 0 });
  const startSize = useRef({ w: 0, h: 0 });
  const startWinPos = useRef({ x: 0, y: 0 });

  const getStyle = (edge: Edge) => {
    const isCorner = edge.length === 2;
    const size = isCorner ? CORNER_SIZE : EDGE_SIZE;
    const style: React.CSSProperties = { cursor: cursorMap[edge] };
    if (edge === "n" || edge === "s") style.height = size;
    else if (edge === "e" || edge === "w") style.width = size;
    else {
      style.width = size;
      style.height = size;
    }
    return style;
  };

  const handleMouseDown = useCallback(
    async (edge: Edge, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      resizing.current = edge;
      startPos.current = { x: e.screenX, y: e.screenY };

      try {
        const size = await WindowGetSize();
        startSize.current = { w: size.w, h: size.h };
        const pos = await WindowGetPosition();
        startWinPos.current = { x: pos.x, y: pos.y };
      } catch {
        startSize.current = { w: 800, h: 560 };
        startWinPos.current = { x: 0, y: 0 };
      }
    },
    [],
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const edge = resizing.current;
      if (!edge) return;

      const dx = e.screenX - startPos.current.x;
      const dy = e.screenY - startPos.current.y;
      let { w, h } = startSize.current;
      let { x, y } = startWinPos.current;

      if (edge.includes("e")) w = Math.max(400, w + dx);
      if (edge.includes("w")) {
        w = Math.max(400, w - dx);
        x = startWinPos.current.x + dx;
      }
      if (edge.includes("s")) h = Math.max(300, h + dy);
      if (edge.includes("n")) {
        h = Math.max(300, h - dy);
        y = startWinPos.current.y + dy;
      }

      WindowSetSize(w, h);
      if (edge.includes("w") || edge.includes("n")) {
        WindowSetPosition(x, y);
      }
    };

    const handleMouseUp = () => {
      resizing.current = null;
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  return (
    <>
      {edges.map(({ edge, className }) => (
        <div
          key={edge}
          className={className}
          style={getStyle(edge)}
          onMouseDown={(e) => handleMouseDown(edge, e)}
        />
      ))}
    </>
  );
};

export default ResizeHandles;
