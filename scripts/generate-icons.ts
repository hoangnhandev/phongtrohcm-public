import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const ROOT = process.cwd();
const PUBLIC_DIR = resolve(ROOT, 'public');
const BRAND_ICON_SVG = resolve(PUBLIC_DIR, 'brand/logo-icon.svg');

/**
 * Build a valid ICO binary containing one or more PNG-encoded frames (16x16, 32x32).
 * Modern browsers and crawlers all support PNG-in-ICO (RFC / Vista+ standard).
 */
function buildIcoFromPngs(frames: Array<{ size: number; png: Buffer }>): Buffer {
  const count = frames.length;
  const headerSize = 6;
  const entrySize = 16;
  let offset = headerSize + count * entrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const entries: Buffer[] = [];
  for (const frame of frames) {
    const entry = Buffer.alloc(entrySize);
    const dim = frame.size >= 256 ? 0 : frame.size;
    entry.writeUInt8(dim, 0); // width
    entry.writeUInt8(dim, 1); // height
    entry.writeUInt8(0, 2); // color palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(frame.png.length, 8); // image size
    entry.writeUInt32LE(offset, 12); // image offset
    entries.push(entry);
    offset += frame.png.length;
  }

  return Buffer.concat([header, ...entries, ...frames.map((f) => f.png)]);
}

function renderSvgToPng(svgContent: string, width: number): Buffer {
  const resvg = new Resvg(svgContent, {
    fitTo: { mode: 'width', value: width },
  });
  return Buffer.from(resvg.render().asPng());
}

/**
 * Full-bleed square icon (no rounded corners) for Apple Touch Icon and Maskable PWA icon.
 * scale controls how much of the 512x512 canvas the inner glyph occupies (0.72 fits safely inside maskable 80% circle).
 */
function buildSquareBrandSvg(scale: number): string {
  const translate = ((1 - scale) * 512) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect x="0" y="0" width="512" height="512" fill="#0E4D5C"/>
  <g transform="translate(${translate.toFixed(2)}, ${translate.toFixed(2)}) scale(${scale})">
    <g fill="none" stroke="#FFFFFF" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">
      <path d="M112 270 L256 148 L400 270"/>
      <path d="M154 238 V384 H358 V238"/>
      <path d="M226 384 V308 H286 V384"/>
    </g>
    <path fill="#FF7A1A" d="M256 136 C243 118 222 100 222 78 A34 34 0 1 1 290 78 C290 100 269 118 256 136 Z"/>
    <circle cx="256" cy="78" r="12" fill="#0E4D5C"/>
  </g>
</svg>`;
}

async function main() {
  mkdirSync(PUBLIC_DIR, { recursive: true });

  // 1. favicon.svg
  copyFileSync(BRAND_ICON_SVG, resolve(PUBLIC_DIR, 'favicon.svg'));
  const roundedSvg = readFileSync(BRAND_ICON_SVG, 'utf8');

  // 2. favicon.ico (16x16 + 32x32)
  const png16 = await sharp(renderSvgToPng(roundedSvg, 64)).resize(16, 16).png().toBuffer();
  const png32 = await sharp(renderSvgToPng(roundedSvg, 64)).resize(32, 32).png().toBuffer();
  const ico = buildIcoFromPngs([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
  ]);
  writeFileSync(resolve(PUBLIC_DIR, 'favicon.ico'), ico);

  // 3. apple-touch-icon.png (180x180, opaque square background for iOS)
  const appleSvg = buildSquareBrandSvg(0.86);
  const applePng = renderSvgToPng(appleSvg, 180);
  writeFileSync(resolve(PUBLIC_DIR, 'apple-touch-icon.png'), applePng);

  // 4. icon-192.png & icon-512.png (standard rounded brand icon)
  writeFileSync(resolve(PUBLIC_DIR, 'icon-192.png'), renderSvgToPng(roundedSvg, 192));
  writeFileSync(resolve(PUBLIC_DIR, 'icon-512.png'), renderSvgToPng(roundedSvg, 512));

  // 5. icon-512-maskable.png (full-bleed safe-zone padded for Android adaptive icons)
  const maskableSvg = buildSquareBrandSvg(0.7);
  writeFileSync(resolve(PUBLIC_DIR, 'icon-512-maskable.png'), renderSvgToPng(maskableSvg, 512));

  console.log('Generated brand favicons and PWA icons in public/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
