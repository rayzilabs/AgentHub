import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const web = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** PNG 的 IHDR 寬高在第 16～23 byte（big-endian） */
function pngSize(buf: Buffer) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('App 圖示', () => {
  it('每個 PNG 尺寸正確', () => {
    const expected: Record<string, number> = {
      'app/apple-icon.png': 180,
      'public/icons/icon-192.png': 192,
      'public/icons/icon-512.png': 512,
      'public/icons/maskable-512.png': 512,
    };
    for (const [path, size] of Object.entries(expected)) {
      const buf = readFileSync(web(path));
      expect(buf.subarray(0, 4).equals(PNG_SIGNATURE), path).toBe(true);
      expect(pngSize(buf), path).toEqual({ width: size, height: size });
    }
  });

  it('favicon.ico 含 16、32、48 三種 PNG', () => {
    const buf = readFileSync(web('app/favicon.ico'));
    expect([buf.readUInt16LE(0), buf.readUInt16LE(2), buf.readUInt16LE(4)]).toEqual([0, 1, 3]);
    const widths = [0, 1, 2].map((i) => {
      const entry = 6 + i * 16;
      const offset = buf.readUInt32LE(entry + 12);
      expect(buf.subarray(offset, offset + 4).equals(PNG_SIGNATURE)).toBe(true);
      expect(pngSize(buf.subarray(offset)).width).toBe(buf.readUInt8(entry));
      return buf.readUInt8(entry);
    });
    expect(widths).toEqual([16, 32, 48]);
  });

  it('icon.svg 是 AgentHub 的 hub 圖示', () => {
    expect(readFileSync(web('app/icon.svg'), 'utf8')).toContain('fill="#0a6c66"');
  });
});
