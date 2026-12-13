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

export function startSnowfall(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const flakes: ReturnType<typeof createFlake>[] = [];
  let width = 0;
  let height = 0;
  let previousTime: number | undefined;
  let frame: number | undefined;

  const resize = () => {
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio, SNOW.maxPixelRatio);
    for (const flake of flakes) {
      flake.x *= nextWidth / width;
      flake.y *= nextHeight / height;
    }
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
    frame = requestAnimationFrame(draw);
  };

  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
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

  resize();
  syncMotion();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", syncMotion);
  reducedMotion.addEventListener("change", syncMotion);
  return () => {
    stop();
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", syncMotion);
    reducedMotion.removeEventListener("change", syncMotion);
  };
}
