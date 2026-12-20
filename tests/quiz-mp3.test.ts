import assert from "node:assert/strict";
import { it } from "node:test";
import { sanitizeQuizMp3 } from "../src/lib/quizzes/mp3";

function frame(size = 417, flags = 0xfb, format = 0x90) {
  const data = Buffer.alloc(size);
  data.set([0xff, flags, format, 0]);
  return data;
}

it("strips ID3v2 cover art, APE and ID3v1 around variable bitrate audio", () => {
  const tag = Buffer.alloc(210);
  tag.write("ID3");
  tag.set([3, 0, 0, 0, 0, 1, 72], 3);
  tag.write("APIC", 10);
  const ape = Buffer.alloc(52);
  ape.write("APETAGEX", 20);
  ape.writeUInt32LE(52, 32);
  const legacy = Buffer.alloc(128);
  legacy.write("TAG");
  const audio = Buffer.concat([frame(), frame(523, 0xfb, 0xa2)]);
  assert.deepEqual(sanitizeQuizMp3(Buffer.concat([tag, audio, ape, legacy])), audio);
});

it("accepts MPEG 2 and 2.5 and limits bytes independently of duration", () => {
  const low = frame(72, 0xe3, 0x18);
  assert.deepEqual(sanitizeQuizMp3(low), low);
  const audio = Buffer.alloc(2 * 1024 * 1024);
  // 2 MiB leaves 44 bytes after whole 36-byte frames. Use a leading ID3 tag.
  audio.write("ID3");
  audio[3] = 4;
  audio[9] = 34;
  audio.fill(frame(36, 0xf3, 0x18), 44);
  assert.deepEqual(sanitizeQuizMp3(audio), audio.subarray(44));
  audio[9]++;
  assert.equal(sanitizeQuizMp3(Buffer.concat([audio.subarray(0, 44), Buffer.alloc(1), audio.subarray(44)])), null);
});

it("rejects broken tags, reserved headers, other layers and incomplete streams", () => {
  for (const input of [
    Buffer.alloc(0), Buffer.from("ID3"), Buffer.from("49443304000000008000", "hex"),
    frame(417, 0xf9), frame(417, 0xfd), frame(417, 0xfb, 0x9c), frame(417, 0xfb, 0xf0),
    frame(416), Buffer.concat([frame(), frame(415)]), Buffer.concat([frame(), Buffer.from("junk")]),
  ]) assert.equal(sanitizeQuizMp3(input), null);
});
