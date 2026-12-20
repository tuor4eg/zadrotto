import type { PostcardQuote } from "@/lib/media/quotes";
import type { SnowflakeResult, SnowflakeSettings } from "@/lib/seasonal-skins/snowflake";
import { catchSnowflake, loadPostcard, previewSnowflake } from "./effects";

export type SnowMessage = { x: number; y: number } & (
  | { quote: PostcardQuote }
  | Extract<SnowflakeResult, { effect: "bonus" }>
);

const specialSpeed = 25;

const SNOW = {
  pixelsPerFlake: 18_000,
  maxFlakes: 90,
  mobileWidth: 768,
  mobileDensity: 0.6,
  maxPixelRatio: 2,
  largeChance: 0.08,
  radius: [0.8, 1.8],
  largeRadius: [2.2, 3.2],
  opacity: [0.32, 0.78],
  speed: [16, 44], // CSS pixels per second
  swayDistance: [5, 20],
  swayPeriod: [4, 9], // seconds
  color: "#fff",
  outline: "rgba(79, 110, 142, 0.22)",
  maxFrameSeconds: 0.05,
} as const;

const cycle = 2 * Math.PI;

function sample([min, max]: readonly [number, number]) {
  return min + Math.random() * (max - min);
}

function createFlake(width: number, height: number) {
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    radius: sample(Math.random() < SNOW.largeChance ? SNOW.largeRadius : SNOW.radius),
    opacity: sample(SNOW.opacity),
    speed: sample(SNOW.speed),
    amplitude: sample(SNOW.swayDistance),
    phase: Math.random() * cycle,
    frequency: cycle / sample(SNOW.swayPeriod),
  };
}

const sparkColors = ["#ffcf55", "#ff6489", "#57deff", "#fff", "#ae8aff"];

const goldColors = ["#fff7c0", "#ffcb35", "#ff9900", "#ffe571"];

function createBurst(colors = sparkColors) {
  return Array.from({ length: 42 }, (_, i) => {
    const angle = cycle * i / 42;
    const speed = sample([65, 160]);
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: colors[i % colors.length],
    };
  });
}

export function startSnowfall(
  canvas: HTMLCanvasElement,
  button: HTMLButtonElement,
  preview: boolean,
  effects: SnowflakeSettings,
  showMessage: (message: SnowMessage) => void,
) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const flakes: ReturnType<typeof createFlake>[] = [];
  let width = 0;
  let height = 0;
  let previousTime: number | undefined;
  let frame: number | undefined;

  let lane = sample([0.15, 0.85]);
  let y = canvas.clientHeight * 0.2;
  let phase = 0;
  let pause = 0;
  let burst: { x: number; y: number; age: number; sparks: ReturnType<typeof createBurst> } | undefined;

  let pending: AbortController | undefined;
  let flash: { x: number; y: number; age: number } | undefined;

  const pauseSpecial = () => {
    button.hidden = true;
    pause = (height + 34) / specialSpeed * (effects.interval - 1);
    lane = sample([0.15, 0.85]);
    y = -17;
  };

  const launch = async (event: MouseEvent) => {
    if (button.hidden || reducedMotion.matches) return;
    const rect = button.getBoundingClientRect();
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const point = event.detail ? { x: event.clientX, y: event.clientY } : center;
    pauseSpecial();
    const controller = new AbortController();
    pending = controller;
    const dismiss = new AbortController();
    const cancel = () => dismiss.abort();
    const onKey = (key: KeyboardEvent) => { if (key.key === "Escape") cancel(); };
    document.addEventListener("pointerdown", cancel, true);
    document.addEventListener("keydown", onKey);
    try {
      // Dismissing a pending postcard must not discard an awarded quiz bonus.
      const result = preview ? await previewSnowflake(controller.signal, effects) : await catchSnowflake(controller.signal);
      if (controller.signal.aborted) return;
      if (result.effect === "bonus") {
        burst = { ...center, age: 0, sparks: createBurst(goldColors) };
        showMessage({ ...point, ...result });
        return;
      }
      if (result.effect === "postcard") {
        const signal = AbortSignal.any([controller.signal, dismiss.signal]);
        if (signal.aborted) return;
        const quote = await loadPostcard(signal).catch(() => null);
        if (signal.aborted) return;
        if (quote) {
          flash = { ...point, age: 0 };
          showMessage({ ...point, quote });
          return;
        }
      }
    } catch {
      if (controller.signal.aborted) return;
    } finally {
      document.removeEventListener("pointerdown", cancel, true);
      document.removeEventListener("keydown", onKey);
      pending = undefined;
    }
    burst = { ...center, age: 0, sparks: createBurst() };
  };

  const drawSpecial = (dt: number) => {
    pause = Math.max(0, pause - dt);
    if (pending) return;
    if (flash) {
      flash.age += dt;
      const progress = flash.age / 0.36;
      if (progress >= 1) {
        flash = undefined;
      } else {
        const { x, y } = flash;
        const radius = 16 + 62 * Math.sqrt(progress);
        const glow = context.createRadialGradient(x, y, 0, x, y, radius);
        glow.addColorStop(0, "#fff");
        glow.addColorStop(0.28, "#91eaff");
        glow.addColorStop(0.6, "#2584ff99");
        glow.addColorStop(1, "#2584ff00");
        context.save();
        context.globalAlpha = 1 - progress;
        context.fillStyle = glow;
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
        context.restore();
      }
      return;
    }
    if (burst) {
      burst.age += dt;
      const { x, y: originY, age, sparks } = burst;
      if (age >= 1.5) {
        burst = undefined;
      } else if (age < 1) {
        context.save();
        context.globalAlpha = 1 - age ** 2;
        context.lineWidth = 2.5;
        context.lineCap = "round";
        context.shadowBlur = 5;
        const tail = Math.max(0, age - 0.075);
        for (const { vx, vy, color } of sparks) {
          context.strokeStyle = context.shadowColor = color;
          context.beginPath();
          context.moveTo(x + vx * tail, originY + vy * tail + 85 * tail ** 2);
          context.lineTo(x + vx * age, originY + vy * age + 85 * age ** 2);
          context.stroke();
        }
        context.restore();
      }
      return;
    }

    if (pause > 0) return;
    phase += dt;
    y += dt * specialSpeed;
    if (y > height + 17) {
      pauseSpecial();
      return;
    }
    const x = width * lane + Math.sin(phase) * 16;
    button.style.transform = `translate3d(${x - 17}px, ${y - 17}px, 0)`;
    button.hidden = false;
  };

  const resize = () => {
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio, SNOW.maxPixelRatio);
    for (const flake of flakes) {
      flake.x *= nextWidth / width;
      flake.y *= nextHeight / height;
    }
    if (height && !pause) y *= nextHeight / height;
    width = nextWidth;
    height = nextHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const density = width < SNOW.mobileWidth ? SNOW.mobileDensity : 1;
    const count = Math.min(SNOW.maxFlakes, Math.round(width * height * density / SNOW.pixelsPerFlake));
    flakes.length = Math.min(flakes.length, count);
    while (flakes.length < count) flakes.push(createFlake(width, height));
  };

  const draw = (time: number) => {
    const dt = Math.min((time - (previousTime ?? time)) / 1000, SNOW.maxFrameSeconds);
    previousTime = time;
    context.clearRect(0, 0, width, height);
    context.fillStyle = SNOW.color;
    context.strokeStyle = SNOW.outline;
    for (const flake of flakes) {
      flake.y += flake.speed * dt;
      flake.phase += flake.frequency * dt;
      if (flake.y > height + flake.radius) {
        flake.y = -flake.radius;
        flake.x = Math.random() * width;
      }
      const x = flake.x + Math.sin(flake.phase) * flake.amplitude;
      context.globalAlpha = flake.opacity;
      context.beginPath();
      context.arc(x, flake.y, flake.radius, 0, cycle);
      context.fill();
      context.stroke();
    }
    drawSpecial(dt);
    frame = requestAnimationFrame(draw);
  };

  function stop() {
    pending?.abort();
    if (frame !== undefined) cancelAnimationFrame(frame);
    button.hidden = true;
    frame = undefined;
    previousTime = undefined;
  }

  const syncMotion = () => {
    if (document.hidden || reducedMotion.matches) {
      stop();
      context.clearRect(0, 0, width, height);
    } else if (frame === undefined) {
      frame = requestAnimationFrame(draw);
    }
  };

  button.addEventListener("click", launch);
  resize();
  syncMotion();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", syncMotion);
  reducedMotion.addEventListener("change", syncMotion);
  return () => {
    stop();
    button.removeEventListener("click", launch);
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", syncMotion);
    reducedMotion.removeEventListener("change", syncMotion);
  };
}
