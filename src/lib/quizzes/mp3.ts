const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES = [44100, 48000, 32000];

function skipId3(input: Buffer) {
  let offset = 0;
  while (input.toString("latin1", offset, offset + 3) === "ID3") {
    const version = input[offset + 3];
    if (offset + 10 > input.length || version < 2 || version > 4) return null;
    // ID3v2 lengths use seven bits per byte and exclude the header and optional footer.
    let size = 0;
    for (const byte of input.subarray(offset + 6, offset + 10)) {
      if (byte > 127) return null;
      size = size * 128 + byte;
    }
    const footer = version === 4 && (input[offset + 5] & 16);
    offset += 10 + size;
    if (footer) {
      if (input.toString("latin1", offset, offset + 3) !== "3DI") return null;
      offset += 10;
    }
    if (offset > input.length) return null;
  }
  return offset;
}

function audioEnd(input: Buffer) {
  let end = input.length;
  if (end >= 128 && input.toString("latin1", end - 128, end - 125) === "TAG") end -= 128;
  if (end >= 32 && input.toString("latin1", end - 32, end - 24) === "APETAGEX") {
    const size = input.readUInt32LE(end - 20);
    if (size < 32 || size > end) return null;
    end -= size;
    if (end >= 32 && input.toString("latin1", end - 32, end - 24) === "APETAGEX") end -= 32;
  }
  return end;
}

// Validate frame boundaries without decoding audio. Bitrate and padding can vary per frame.
export function sanitizeQuizMp3(input: Buffer): Buffer | null {
  if (!input.length || input.length > 2 * 1024 * 1024) return null;
  const start = skipId3(input);
  const end = audioEnd(input);
  if (start === null || end === null || start >= end) return null;

  let offset = start;
  let sampleRate = 0;
  while (offset < end) {
    if (offset + 4 > end || input[offset] !== 0xff) return null;
    const flags = input[offset + 1];
    const version = (flags >> 3) & 3;
    if ((flags & 0xe6) !== 0xe2 || version === 1) return null; // Sync and Layer III
    const format = input[offset + 2];
    const bitrate = (version === 3 ? MPEG1_KBPS : MPEG2_KBPS)[format >> 4];
    const rate = SAMPLE_RATES[(format >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    if (!bitrate || !rate || (sampleRate && rate !== sampleRate)) return null;
    if ((input[offset + 3] & 3) === 2) return null; // Reserved emphasis
    sampleRate = rate;
    const padding = (format >> 1) & 1;
    offset += Math.floor(((version === 3 ? 144000 : 72000) * bitrate) / rate) + padding;
  }
  return offset === end ? Buffer.from(input.subarray(start, end)) : null;
}
