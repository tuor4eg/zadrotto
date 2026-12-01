import sharp from "sharp";

/** Crop only fully transparent margins. Opaque backgrounds are retained. */
export async function trimLogoTransparency(body: Buffer) {
  const { data, info } = await sharp(body, { limitInputPixels: 20_000_000 }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = info.width;
  let top = info.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels + info.channels - 1] === 0) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer();
  return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .png().toBuffer();
}
