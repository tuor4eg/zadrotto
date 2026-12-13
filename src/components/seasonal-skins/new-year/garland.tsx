import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./new-year.module.css";

const colors = ["#ffd288", "#ef796b", "#80d9bf", "#ffe4a8", "#8cbde9"];
const spacing = 32;
const sag = 7;
const bend = 16;

function Lights({ width }: { width: number }) {
  const spans = Math.max(1, Math.round(width / 205));
  const span = width / spans;
  const count = Math.max(2, Math.round(width / spacing));
  return (
    <svg width={width} height="20" aria-hidden="true">
      <path d={`M${-bend} -30 Q${-bend} -3 0 1` + ` q${span / 2} ${2 * sag} ${span} 0`.repeat(spans) + ` q${bend} -4 ${bend} -31`}
        stroke="#948461" strokeOpacity=".7" fill="none" />
      {Array.from({ length: count }, (_, i) => {
        const x = (i + 0.5) * width / count;
        const t = (x / span) % 1;
        const y = 1 + 4 * sag * t * (1 - t);
        return (
          <g key={i} transform={`translate(${x} ${y}) rotate(${12 * (1 - 2 * t)})`}>
            <rect x="-1.5" width="3" height="3" rx=".6" fill="#85765a" />
            <g className={styles.bulb} color={colors[i % colors.length]}
              style={{ animationDelay: `-${(i * 3.7) % 10}s` }}>
              <ellipse cy="5" rx="2.1" ry="3" fill="currentColor" />
              <ellipse cx="-.5" cy="4.5" rx=".6" ry="1.4" fill="#fff9db" />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

type Position = { header: HTMLElement; left: number; width: number };

export function Garland() {
  const pathname = usePathname();
  const [position, setPosition] = useState<Position | null>(null);

  useEffect(() => {
    const logo = document.querySelector<HTMLElement>('[data-seasonal-anchor="logo"]');
    const header = logo?.closest("header");
    if (!logo || !header) return;
    const measure = () => {
      const left = logo.getBoundingClientRect().left - header.getBoundingClientRect().left + 30;
      const width = header.clientWidth - left - bend;
      setPosition(width > 60 ? { header, left, width } : null);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [pathname]);

  return position && createPortal(
    <div className={styles.garland} style={{ left: position.left }}>
      <Lights width={position.width} />
    </div>,
    position.header,
  );
}
