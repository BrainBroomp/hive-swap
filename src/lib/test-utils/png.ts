import { inflateSync } from 'node:zlib';

/**
 * Minimal 8-bit non-interlaced PNG decoder for template data URLs.
 * Used by the templates/fixtures parity test without DOM or canvas.
 */
export function decodePngToRgba(dataUrl: string): {
  width: number;
  height: number;
  rgba: Uint8Array;
} {
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) {
    throw new Error('template data is not a base64 PNG data URL');
  }
  const buf = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('invalid PNG signature');
  }
  let off = 8;
  const idat: Buffer[] = [];
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const chunk = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8]!;
      colorType = chunk[9]!;
      interlace = chunk[12]!;
    } else if (type === 'IDAT') {
      idat.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (bitDepth !== 8 || !channels || interlace !== 0 || !width || !height) {
    throw new Error(`unsupported PNG: ${width}x${height} depth=${bitDepth} color=${colorType} interlace=${interlace}`);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels]! : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels]! : 0;
      let v = row[x]!;
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      } else if (filter !== 0) {
        throw new Error(`unsupported PNG filter ${filter}`);
      }
      pixels[y * stride + x] = v;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    const d = i * 4;
    if (channels === 1 || channels === 2) {
      rgba[d] = pixels[s]!;
      rgba[d + 1] = pixels[s]!;
      rgba[d + 2] = pixels[s]!;
      rgba[d + 3] = channels === 2 ? pixels[s + 1]! : 255;
    } else {
      rgba[d] = pixels[s]!;
      rgba[d + 1] = pixels[s + 1]!;
      rgba[d + 2] = pixels[s + 2]!;
      rgba[d + 3] = channels === 4 ? pixels[s + 3]! : 255;
    }
  }
  return { width, height, rgba };
}
