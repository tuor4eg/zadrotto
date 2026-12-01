import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { trimLogoTransparency } from "@/lib/covers/logo-image";

test("logo trimming removes only transparent margins", async () => {
  const mark = await sharp({ create: { width: 80, height: 30, channels: 4, background: "#ff0000" } }).png().toBuffer();
  const input = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: mark, left: 60, top: 35 }]).png().toBuffer();
  const result = await sharp(await trimLogoTransparency(input)).metadata();
  assert.equal(result.width, 80);
  assert.equal(result.height, 30);
  const opaque = await sharp({ create: { width: 200, height: 100, channels: 4, background: "white" } })
    .composite([{ input: mark, left: 60, top: 35 }]).png().toBuffer();
  const retained = await sharp(await trimLogoTransparency(opaque)).metadata();
  assert.equal(retained.width, 200);
  assert.equal(retained.height, 100);
});

test("fully transparent logo remains a valid image", async () => {
  const blank = await sharp({ create: { width: 10, height: 10, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).webp().toBuffer();
  const result = await sharp(await trimLogoTransparency(blank)).metadata();
  assert.equal(result.format, "png");
});
