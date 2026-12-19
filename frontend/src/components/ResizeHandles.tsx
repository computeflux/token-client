import { System } from "@wailsio/runtime";

type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

// cursorMap 的 value 同时是 Wails 原生 resize 的 border 字符串
// （Go 端 startResize 映射到 gtk_window_begin_resize_drag / Windows SendMessage / macOS 原生实现）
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

// 触发 Wails 原生窗口 resize：避免手动 SetSize/SetPosition 在部分平台
// （如 Wayland）上位置不生效导致左右锚点错乱。最小宽高由 Go 端
// WebviewWindowOptions.MinWidth/MinHeight 原生约束，不在此处重复处理。
const ResizeHandles = () => {
  const handleMouseDown = (edge: Edge, e: React.MouseEvent) => {
    e.preventDefault();
    System.invoke(`wails:resize:${cursorMap[edge]}`);
  };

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
