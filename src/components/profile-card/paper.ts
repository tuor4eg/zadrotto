// Fixed seed keeps the paper grain and torn edges stable between exports.
export function paperTools(ctx: CanvasRenderingContext2D) {
  let seed = 41;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const brush = tile.getContext("2d")!;
  const pixels = brush.createImageData(256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shade = noise() > 0 ? 255 : 0;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
    pixels.data[i + 3] = 45 * Math.abs(noise());
  }
  brush.putImageData(pixels, 0, 0);

  return function paper(x: number, y: number, w: number, h: number, color: string, roughness = 1) {
    ctx.save();
    ctx.translate(x, y);
    const path = new Path2D();
    const cut = Math.min(24, h / 8) * roughness;
    path.moveTo(cut, 0);
    for (let i = cut; i < w - cut; i += 5) path.lineTo(i, noise() * 7 * roughness);
    path.lineTo(w - cut, 0);
    for (let i = cut; i < h - cut; i += 5) path.lineTo(w + noise() * 8 * roughness, i);
    path.lineTo(w, h - cut);
    for (let i = w - cut; i > cut; i -= 5) path.lineTo(i, h + noise() * 10 * roughness);
    path.lineTo(cut, h);
    for (let i = h - cut; i > cut; i -= 5) path.lineTo(noise() * 8 * roughness, i);
    path.lineTo(0, cut);
    path.closePath();
    ctx.shadowColor = "#42220770";
    ctx.shadowBlur = 19;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = color;
    ctx.fill(path);
    ctx.shadowColor = "transparent";
    ctx.clip(path);
    for (const vertical of [false, true]) {
      const length = vertical ? h : w;
      const edge = ctx.createLinearGradient(0, 0, vertical ? 0 : w, vertical ? h : 0);
      const inset = Math.min(0.45, 80 / length);
      for (const stop of [0, 1]) {
        edge.addColorStop(stop, "#984f1b55");
        edge.addColorStop(Math.abs(stop - inset / 5), "#a2643019");
        edge.addColorStop(Math.abs(stop - inset), "transparent");
      }
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
    }
    const grain = ctx.createPattern(tile, "repeat")!;
    ctx.fillStyle = grain;
    for (const scale of [1, 3, 17]) {
      grain.setTransform(new DOMMatrix().scale(scale));
      ctx.globalAlpha = scale === 1 ? 1 : 0.46;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  };
}
