import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const POS_KEY = "care-vitals:position";
// Older versions remembered "minimised"; the panel now always starts closed.
const OLD_MIN_KEY = "care-vitals:minimised";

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

const MARGIN = 8;

/** Keep the whole panel on screen (its height is capped to the window, so it always fits). */
function clamp(p: Position, el: HTMLElement | null): Position {
  const w = el?.offsetWidth ?? 120;
  const h = el?.offsetHeight ?? 40;
  return {
    x: Math.round(Math.max(MARGIN, Math.min(p.x, window.innerWidth - w - MARGIN))),
    y: Math.round(Math.max(MARGIN, Math.min(p.y, window.innerHeight - h - MARGIN))),
  };
}

/**
 * Open / closed and drag state for the floating panel.
 * - Starts closed on every form; a tap on the small "Vitals" pill opens it.
 * - Drag by the header with mouse, finger or pen; the page does not scroll while dragging.
 * - Double-click / double-tap the header to put it back in its corner.
 * The dragged position is remembered per browser.
 */
export function useFloatingPanel() {
  const panelRef = useRef<HTMLDivElement>(null);
  const [minimised, setMinimised] = useState(true);
  const [position, setPosition] = useState<Position | null>(() => read<Position | null>(POS_KEY, null));
  const dragged = useRef(false);

  useEffect(() => write(OLD_MIN_KEY, null), []);

  // Opening, closing or resizing the window changes the panel's size: keep it on screen.
  useLayoutEffect(() => {
    if (!position) return;
    const fixed = clamp(position, panelRef.current);
    if (fixed.x !== position.x || fixed.y !== position.y) setPosition(fixed);
  }, [minimised, position]);
  useEffect(() => {
    const onResize = () => setPosition((p) => (p ? clamp(p, panelRef.current) : p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onHeaderPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest("button")) return;
    const panel = panelRef.current;
    if (!panel) return;
    const handle = e.currentTarget;
    const start = panel.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const id = e.pointerId;
    let moving = false;
    let last: Position | null = null;
    let frame = 0;
    try {
      handle.setPointerCapture(id);
    } catch {
      /* pointer already gone */
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moving && Math.abs(dx) + Math.abs(dy) < 6) return;
      moving = true;
      dragged.current = true;
      ev.preventDefault();
      last = clamp({ x: start.left + dx, y: start.top + dy }, panel);
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          setPosition(last);
        });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (moving && last) {
        setPosition(last);
        write(POS_KEY, last);
        // The click that ends a drag must not open or close the panel.
        setTimeout(() => (dragged.current = false), 0);
      } else if (ev.type === "pointerup" && ev.pointerType !== "mouse") {
        // A tap with a finger or pen: toggle here. Mobile browsers sometimes drop the
        // click right after a drag, so the tap would do nothing. Ignore the click that follows.
        setMinimised((m) => !m);
        dragged.current = true;
        setTimeout(() => (dragged.current = false), 500);
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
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
