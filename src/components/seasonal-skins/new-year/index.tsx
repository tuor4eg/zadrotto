"use client";

import { useEffect, useRef } from "react";
import styles from "./new-year.module.css";
import { startSnowfall } from "./snowfall";
import { SnowCaps } from "./snow-caps";
import { Garland } from "./garland";

export default function NewYearSkin() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvas.current) return startSnowfall(canvas.current);
  }, []);

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" className={styles.snowfall} />
      <Garland />
      <SnowCaps />
    </>
  );
}
