import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { AREAS_SEED } from '../src/db/data/geo-areas';
import { SCHOOLS_SEED } from '../src/db/data/geo-schools';
import { toCanonicalAreaSlug } from '../src/lib/collections';

const ROOT = process.cwd();
const PUBLIC_DIR = resolve(ROOT, 'public');
const OG_DIR = resolve(PUBLIC_DIR, 'og');
const DEFAULT_OG_OUT = resolve(PUBLIC_DIR, 'brand/og-default.png');
const APPROVED_DEFAULT_OG = resolve(ROOT, 'design/og-redesign/og-b-approved-1200x630.png');
const FONT_FILES = [
  resolve(PUBLIC_DIR, 'fonts/BeVietnamPro-Bold.ttf'),
  resolve(PUBLIC_DIR, 'fonts/BeVietnamPro-SemiBold.ttf'),
  resolve(PUBLIC_DIR, 'fonts/BeVietnamPro-Medium.ttf'),
];

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const ROOM_CROP_LEFT = 668;
const ROOM_OVERLAY_WIDTH = 580;
const ROOM_OVERLAY_LEFT = OG_WIDTH - ROOM_OVERLAY_WIDTH;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

interface CollectionOgSpec {
  firstLine: string;
  subject: string;
}

function buildCollectionOgSvg(spec: CollectionOgSpec): string {
  const subjectLines = wrapLines(spec.subject, spec.subject.length > 16 ? 15 : 17, 2);
  const allLines = [spec.firstLine, ...subjectLines];
  const maxLineLen = Math.max(...allLines.map((l) => l.length));

  let headlineSize = 78;
  if (allLines.length >= 3) {
    headlineSize = maxLineLen > 16 ? 54 : 60;
  } else if (maxLineLen > 16) {
    headlineSize = 64;
  } else if (maxLineLen > 13) {
    headlineSize = 72;
  }

  const lineHeight = Math.round(headlineSize * 1.16);
  const totalBlockHeight = headlineSize + (allLines.length - 1) * lineHeight;
  // Vertically center headline block between brand lockup (y=93) and checkmarks (y=375)
  const bandTop = 128;
  const bandBottom = 352;
  const firstBaselineY = Math.round(
    bandTop + (bandBottom - bandTop - totalBlockHeight) / 2 + headlineSize * 0.82
  );

  const headlineTspans = allLines
    .map(
      (line, idx) =>
        `<tspan x="58" y="${firstBaselineY + idx * lineHeight}">${escapeXml(line)}</tspan>`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <defs>
    <linearGradient id="tealFade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#073948" stop-opacity="1"/>
      <stop offset="46%" stop-color="#093E4E" stop-opacity="1"/>
      <stop offset="54%" stop-color="#093E4E" stop-opacity="0.95"/>
      <stop offset="63%" stop-color="#093E4E" stop-opacity="0.52"/>
      <stop offset="72%" stop-color="#093E4E" stop-opacity="0.12"/>
      <stop offset="78%" stop-color="#093E4E" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="edgeVignette" cx="0.24" cy="0.46" r="0.32">
      <stop offset="0%" stop-color="#0F5263" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#093E4E" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- Left Teal Panel with Smooth Fade into Right Photo -->
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#tealFade)"/>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#edgeVignette)"/>

  <!-- Top-Left Brand Lockup -->
  <g transform="translate(58, 31)">
    <rect x="0" y="0" width="62" height="62" rx="14" fill="#FFFFFF"/>
    <g transform="translate(6, 6) scale(0.09765625)">
      <g fill="none" stroke="#083A47" stroke-width="38" stroke-linecap="round" stroke-linejoin="round">
        <path d="M112 270 L256 148 L400 270"/>
        <path d="M154 238 V384 H358 V238"/>
        <path d="M226 384 V308 H286 V384"/>
      </g>
      <path fill="#FE7515" d="M256 136 C243 118 222 100 222 78 A34 34 0 1 1 290 78 C290 100 269 118 256 136 Z"/>
      <circle cx="256" cy="78" r="12" fill="#FFFFFF"/>
    </g>
    <text x="80" y="44" fill="#FFFFFF" font-family="Be Vietnam Pro" font-size="38" font-weight="700" letter-spacing="-0.5">phongtrohcm.com</text>
  </g>

  <!-- Main Headline -->
  <text fill="#FFFFFF" font-family="Be Vietnam Pro" font-size="${headlineSize}" font-weight="700" letter-spacing="-1.2">
    ${headlineTspans}
  </text>

  <!-- Mint Check Lines -->
  <g transform="translate(58, 375)">
    <circle cx="16" cy="16" r="16" fill="#6CE8A9"/>
    <path d="M9.5 16.5 L14 21 L23 11.5" fill="none" stroke="#083A47" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="48" y="26" fill="#FFFFFF" font-family="Be Vietnam Pro" font-size="30" font-weight="500">Phòng thật, ảnh thật</text>
  </g>
  <g transform="translate(58, 430)">
    <circle cx="16" cy="16" r="16" fill="#6CE8A9"/>
    <path d="M9.5 16.5 L14 21 L23 11.5" fill="none" stroke="#083A47" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="48" y="26" fill="#FFFFFF" font-family="Be Vietnam Pro" font-size="30" font-weight="500">Giá rõ, không phí ẩn</text>
  </g>

  <!-- Bottom Hotline Pill -->
  <g transform="translate(58, 512)">
    <rect x="0" y="0" width="405" height="80" rx="24" fill="#FE7515"/>
    <text x="202.5" y="55" text-anchor="middle" fill="#FFFFFF" font-family="Be Vietnam Pro" font-size="44" font-weight="700" letter-spacing="0.5">0976 701 703</text>
  </g>
</svg>`;
}

async function prepareRoomBackdrop(): Promise<Buffer> {
  const approvedRaw = readFileSync(APPROVED_DEFAULT_OG);
  const croppedRight = await sharp(approvedRaw)
    .extract({
      left: ROOM_CROP_LEFT,
      top: 0,
      width: OG_WIDTH - ROOM_CROP_LEFT,
      height: OG_HEIGHT,
    })
    .resize(ROOM_OVERLAY_WIDTH, OG_HEIGHT, { fit: 'cover', position: 'right' })
    .toBuffer();

  return sharp({
    create: {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      channels: 4,
      background: { r: 9, g: 62, b: 78, alpha: 1 },
    },
  })
    .composite([{ input: croppedRight, left: ROOM_OVERLAY_LEFT, top: 0 }])
    .png()
    .toBuffer();
}

async function renderCollectionOgPng(spec: CollectionOgSpec, backdrop: Buffer): Promise<Buffer> {
  const svg = buildCollectionOgSvg(spec);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: OG_WIDTH },
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: 'Be Vietnam Pro',
    },
  });
  const overlayPng = Buffer.from(resvg.render().asPng());

  return sharp(backdrop)
    .composite([{ input: overlayPng, left: 0, top: 0 }])
    .png({ compressionLevel: 9, palette: true, quality: 92, effort: 10 })
    .toBuffer();
}

function formatSchoolSubject(shortName: string): string {
  if (/^(ĐH|Học viện|Cao đẳng|HV)\b/i.test(shortName)) {
    return `gần ${shortName}`;
  }
  return `gần ĐH ${shortName}`;
}

async function main() {
  mkdirSync(OG_DIR, { recursive: true });

  // 1. Default OG — exact approved mockup B, losslessly optimized under 300 KB
  const defaultPng = await sharp(APPROVED_DEFAULT_OG)
    .png({ compressionLevel: 9, effort: 10 })
    .toBuffer();
  writeFileSync(DEFAULT_OG_OUT, defaultPng);

  // 2. Shared backdrop from approved mockup B right-side room photo
  const backdrop = await prepareRoomBackdrop();

  // 3. Area OGs
  for (const area of AREAS_SEED) {
    const canonicalSlug = toCanonicalAreaSlug(area.slug);
    const areaPng = await renderCollectionOgPng(
      {
        firstLine: 'Phòng trọ',
        subject: area.name,
      },
      backdrop
    );
    writeFileSync(resolve(OG_DIR, `${canonicalSlug}.png`), areaPng);
  }

  // 4. School OGs
  for (const school of SCHOOLS_SEED) {
    const schoolPng = await renderCollectionOgPng(
      {
        firstLine: 'Phòng trọ',
        subject: formatSchoolSubject(school.short_name),
      },
      backdrop
    );
    writeFileSync(resolve(OG_DIR, `gan-${school.slug}.png`), schoolPng);
  }

  console.log(
    `Generated OG images: 1 default + ${AREAS_SEED.length} areas + ${SCHOOLS_SEED.length} schools`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
