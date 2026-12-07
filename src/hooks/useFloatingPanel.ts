import { useCallback, useEffect, useRef, useState } from "react";

const MIN_KEY = "care-vitals:minimised";
const POS_KEY = "care-vitals:position";

interface Position {
  x: number;
  y: number;
}

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: keep the state for this page only */
  }
}

const clamp = (p: Position, width: number): Position => ({
  x: Math.round(Math.max(0, Math.min(p.x, window.innerWidth - Math.min(width, 120)))),
  y: Math.round(Math.max(0, Math.min(p.y, window.innerHeight - 40))),
});

/**
 * Minimise and drag state for the floating panel. The panel is docked on the
 * right until the user drags it by its header; double-click docks it again.
 * Both choices are remembered per browser.
 */
export function useFloatingPanel() {
  const panelRef = useRef<HTMLDivElement>(null);
  const [minimised, setMinimised] = useState(() => read(MIN_KEY, false));
  const [position, setPosition] = useState<Position | null>(() => read<Position | null>(POS_KEY, null));
  const dragged = useRef(false);

  useEffect(() => write(MIN_KEY, minimised), [minimised]);

  const onHeaderPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const panel = panelRef.current;
    if (!panel) return;
    const start = panel.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    let moving = false;
    let last: Position | null = null;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moving && Math.abs(dx) + Math.abs(dy) < 6) return;
      moving = true;
      dragged.current = true;
      last = clamp({ x: start.left + dx, y: start.top + dy }, panel.offsetWidth);
      setPosition(last);
    };
    const up = () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      if (moving) {
        write(POS_KEY, last);
        // The click that ends a drag must not toggle minimise.
        setTimeout(() => (dragged.current = false), 0);
      }
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
  }, []);

  const onHeaderClick = useCallback((e: React.MouseEvent) => {
    if (dragged.current || (e.target as HTMLElement).closest("button")) return;
    setMinimised((m) => !m);
  }, []);

  const dock = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    setPosition(null);
    write(POS_KEY, null);
  }, []);

  return { panelRef, minimised, setMinimised, position, onHeaderPointerDown, onHeaderClick, dock };
}
