export type MapAction = "zoom-in" | "zoom-out" | "fit" | "reset" | "export";
export type MapTool = "navigate" | "pan" | "region";
export interface MapCommand {
  action: MapAction;
  sequence: number;
}

/** Capture exactly the visible camera, at the renderer's native resolution. */
export function createMapPng(canvas: HTMLCanvasElement | null, background = "#0c1420"): string {
  if (!canvas || !canvas.width || !canvas.height) throw Error("Map not ready");
  const output = document.createElement("canvas");
  output.width = canvas.width;
  output.height = canvas.height;
  const ctx = output.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, output.width, output.height);
  ctx.drawImage(canvas, 0, 0);
  const png = output.toDataURL("image/png");
  if (!png.startsWith("data:image/png;base64,")) throw Error("PNG unavailable");
  return png;
}
export function downloadMapPng(png: string) {
  const link = document.createElement("a");
  link.href = png;
  link.download = "mapa-mesh.png";
  document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); }
}
export function exportMapCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  try { downloadMapPng(createMapPng(canvas)); } catch (error) { console.warn("map_export", error); }
}
