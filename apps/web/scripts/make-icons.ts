// 從 scripts/icons/*.svg 產生 App 圖示（主畫面、分頁、Android 自適應），產出檔要 commit。
// 用法：cd apps/web && pnpm exec tsx scripts/make-icons.ts
// 需要本機的 Chrome（用 headless 截圖把 SVG 轉成 PNG，不另外裝套件）；不在預設位置時設 CHROME_PATH。
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const chrome = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
if (!existsSync(chrome)) throw new Error(`找不到 Chrome：${chrome}。請設定環境變數 CHROME_PATH 指到 chrome 執行檔。`);

const tmp = mkdtempSync(join(tmpdir(), 'agenthub-icons-'));

function renderPng(source: string, size: number): Buffer {
  const svg = readFileSync(web(`scripts/icons/${source}`), 'utf8').replace('width="100" height="100"', `width="${size}" height="${size}"`);
  const svgPath = join(tmp, `${source}-${size}.svg`);
  const out = join(tmp, `${source}-${size}.png`);
  writeFileSync(svgPath, svg);
  execFileSync(chrome, [
    '--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--default-background-color=00000000', `--user-data-dir=${join(tmp, 'profile')}`,
    `--window-size=${size},${size}`, `--screenshot=${out}`, pathToFileURL(svgPath).href,
  ], { stdio: 'ignore' });
  return readFileSync(out);
}

/** ICO 檔：6 byte 標頭＋每張 16 byte 目錄項，圖片資料直接放 PNG */
function packIco(pngs: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + pngs.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(size, e);
    header.writeUInt8(size, e + 1);
    header.writeUInt16LE(1, e + 4); // color planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

try {
  writeFileSync(web('app/apple-icon.png'), renderPng('full.svg', 180));
  writeFileSync(web('public/icons/icon-192.png'), renderPng('mark.svg', 192));
  writeFileSync(web('public/icons/icon-512.png'), renderPng('mark.svg', 512));
  writeFileSync(web('public/icons/maskable-512.png'), renderPng('maskable.svg', 512));
  writeFileSync(web('app/favicon.ico'), packIco([16, 32, 48].map((size) => ({ size, data: renderPng('mark.svg', size) }))));
  copyFileSync(web('scripts/icons/mark.svg'), web('app/icon.svg'));
  console.log('圖示已更新：app/apple-icon.png、app/favicon.ico、app/icon.svg、public/icons/*.png');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
