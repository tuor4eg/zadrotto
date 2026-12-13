import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./new-year.module.css";

const surfaceSelector = "[data-seasonal-surface]";
const crestHeight = 8;
const iceLength = 9;
const driftWidth = 26;

type Edge = { sticky: HTMLElement | null; id: string; left: number; top: number; width: number };

// Stable contours when a widget reflows or changes width.
function contour(id: string, width: number) {
  let seed = 1;
  for (const char of id) seed = Math.imul(seed, 31) + char.charCodeAt(0);
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const depth = 4 + random() * (crestHeight - 5);
  const ice = [];
  for (let x = 24 + random() * 480; x < width - 18; x += 350 + random() * 260) {
    const length = 4 + random() * (iceLength - 4);
    ice.push(<path key={x} d={`M${x - 3} 0 q2 2 3 ${length} q1 -${length - 2} 3 -${length}Z`} />);
  }

  const segments = Math.max(2, Math.round(width / driftWidth));
  const step = width / segments;
  let path = "M0 1";
  let y = 1;
  for (let i = 1; i <= segments; i++) {
    const next = i === segments ? 1 : -depth * (0.32 + random() * 0.68);
    const x = step * (i - 0.7 + random() * 0.4);
    path += ` C${x} ${y} ${x} ${next} ${i * step} ${next}`;
    y = next;
  }
  path += ` Q${width - 3} 3 ${width - 9} 1 H9 Q3 3 0 1Z`;
  return { path, ice };
}

function PageSnowCaps() {
  const layer = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<Edge[]>([]);

  useEffect(() => {
    const root = document.body;
    const overlay = layer.current;
    if (!overlay) return;

    let surfaces: HTMLElement[] = [];
    const measure = () => {
      const origin = overlay.getBoundingClientRect();
      const next: Edge[] = [];
      const counts = new Map<string, number>();
      for (const element of surfaces) {
        const name = element.dataset.seasonalSurface!;
        const index = counts.get(name) ?? 0;
        counts.set(name, index + 1);
        const sticky = element.hasAttribute("data-seasonal-sticky") ? element : null;
        const rect = element.getBoundingClientRect();
        if (rect.width < 40 || !rect.height) continue;
        next.push({
          id: index ? name + "-" + index : name,
          sticky,
          left: sticky ? 4 : rect.left - origin.left + 4,
          top: sticky ? 0 : rect.top - origin.top,
          width: rect.width - 8,
        });
      }
      setEdges(next);
    };

    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(root);
      surfaces = Array.from(root.querySelectorAll<HTMLElement>(surfaceSelector));
      for (const element of surfaces) {
        resize.observe(element);
        if (element.parentElement) resize.observe(element.parentElement);
      }
    };
    observe();
    // Streamed sections and optional profile widgets can appear after mount.
    const changes = new MutationObserver(records => {
      if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(
        node => node instanceof Element && (node.matches(surfaceSelector) || node.querySelector(surfaceSelector)),
      ))) observe();
    });
    changes.observe(root, { subtree: true, childList: true });
    return () => {
      changes.disconnect();
      resize.disconnect();
    };
  }, []);

  return (
    <div ref={layer} aria-hidden="true" className={styles.caps}>
      {edges.map(({ id, left, top, width, sticky }) => {
        const { path, ice } = contour(id, width);
        const cap = (
          <svg key={id} width={width} height={crestHeight + iceLength}
            viewBox={`0 -${crestHeight} ${width} ${crestHeight + iceLength}`}
            style={{ left, top: top - crestHeight }}>
            <g className={styles.ice}>{ice}</g>
            <path d={path} fill="#dfedf7" />
            <path d={path} fill="#fff" transform="translate(0 -1)" />
          </svg>
        );
        // A sticky surface moves independently of the document when scrolling.
        return sticky ? createPortal(
          <div className={styles.caps} aria-hidden="true">{cap}</div>, sticky, id,
        ) : cap;
      })}
    </div>
  );
}

export function SnowCaps() {
  const pathname = usePathname();
  return <PageSnowCaps key={pathname} />;
}
