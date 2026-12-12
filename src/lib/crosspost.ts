export type CrosspostChannel = 'facebook_group' | 'zalo_group' | 'other';

export interface CrosspostCostInput {
  elecMode?: string | null;
  elecPrice?: number | null;
  waterMode?: string | null;
  waterPrice?: number | null;
  parkingMode?: string | null;
  parkingPrice?: number | null;
  wifiMode?: string | null;
  wifiPrice?: number | null;
  trashMode?: string | null;
  trashPrice?: number | null;
}

export interface CrosspostTemplateInput {
  title: string;
  slug: string;
  wardName: string | null;
  areaName: string;
  areaSlug: string;
  nearestSchoolName?: string | null;
  nearestSchoolKm?: number | null;
  priceVnd: number;
  depositVnd?: number | null;
  costs: CrosspostCostInput;
  badgeLine: string;
  photoDateLabel: string;
  baseUrl: string;
  groupName?: string | null;
  hotline?: string;
}

export interface CrosspostTemplateResult {
  groupSlug: string;
  facebookUrl: string;
  zaloUrl: string;
  facebookText: string;
  zaloText: string;
}

export const DEFAULT_HOTLINE_DISPLAY = '0976 701 703';

export function slugifyGroupName(input: string | null | undefined): string {
  const raw = (input ?? '').trim();
  if (!raw) return 'nhom-mac-dinh';
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'nhom-mac-dinh';
}

export function formatAreaHashtag(areaName: string, areaSlug: string): string {
  const source = areaSlug || areaName;
  const cleaned = source
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return cleaned ? `#phongtro${cleaned}` : '#phongtro';
}

export function formatCrosspostPriceMillions(priceVnd: number): string {
  const millions = priceVnd / 1_000_000;
  if (!Number.isFinite(millions) || millions <= 0) return '0';
  return Number.isInteger(millions)
    ? String(millions)
    : millions.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

export function formatCrosspostDeposit(depositVnd: number | null | undefined, priceVnd: number): string {
  if (depositVnd === null || depositVnd === undefined || depositVnd < 0) {
    return 'thỏa thuận';
  }
  if (depositVnd === 0) return 'không cọc';
  if (priceVnd > 0 && depositVnd === priceVnd) return '1 tháng';
  if (priceVnd > 0 && depositVnd === priceVnd * 2) return '2 tháng';
  return `${formatCrosspostPriceMillions(depositVnd)} triệu`;
}

function formatK(amountVnd: number): string {
  if (amountVnd >= 1_000_000) {
    return `${formatCrosspostPriceMillions(amountVnd)}tr`;
  }
  if (amountVnd >= 1000) {
    const k = Math.round((amountVnd / 1000) * 10) / 10;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace('.', ',')}k`;
  }
  return `${amountVnd}đ`;
}

export function formatCrosspostCost(
  kind: 'elec' | 'water' | 'parking' | 'wifi' | 'trash',
  mode: string | null | undefined,
  amountVnd: number | null | undefined
): string {
  const m = (mode ?? '').trim().toLowerCase();
  if (m === 'unknown') return '';
  if (m === 'free') return 'miễn phí';
  if (m === 'included_rent' || m === 'included') return 'đã gồm trong tiền phòng';
  if (m === 'included_service') return 'đã gồm trong phí dịch vụ';
  if (m === 'state' || m === 'evn' || m === 'nha_nuoc') return 'giá nhà nước';
  if (amountVnd !== null && amountVnd !== undefined && amountVnd > 0) {
    if (kind === 'elec') return `${formatK(amountVnd)}/kWh`;
    if (kind === 'water') {
      if (m === 'per_person' || m === 'person') return `${formatK(amountVnd)}/người`;
      if (m === 'per_m3' || m === 'm3' || m === 'meter') return `${formatK(amountVnd)}/m³`;
      return `${formatK(amountVnd)}/tháng`;
    }
    if (kind === 'parking') {
      if (m === 'per_bike' || m === 'bike') return `${formatK(amountVnd)}/xe`;
      return `${formatK(amountVnd)}/tháng`;
    }
    if (kind === 'wifi') return `${formatK(amountVnd)}/phòng`;
    return `${formatK(amountVnd)}/tháng`;
  }
  if (m === 'fixed') return 'cố định';
  return 'liên hệ';
}

export function buildCrosspostUrl(
  baseUrl: string,
  slug: string,
  source: 'facebook' | 'zalo',
  groupSlug: string
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const url = new URL(`${cleanBase}/phong/${slug}`);
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', 'group');
  url.searchParams.set('utm_campaign', groupSlug);
  return url.toString();
}

export function formatHotlineDisplay(hotline: string | null | undefined): string {
  const digits = (hotline ?? '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return DEFAULT_HOTLINE_DISPLAY;
}

export function buildCrosspostTemplates(input: CrosspostTemplateInput): CrosspostTemplateResult {
  const groupSlug = slugifyGroupName(input.groupName);
  const facebookUrl = buildCrosspostUrl(input.baseUrl, input.slug, 'facebook', groupSlug);
  const zaloUrl = buildCrosspostUrl(input.baseUrl, input.slug, 'zalo', groupSlug);

  const locationBase = input.wardName
    ? `${input.wardName} (quận cũ ${input.areaName})`
    : input.areaName;
  const schoolPart =
    input.nearestSchoolName && typeof input.nearestSchoolKm === 'number'
      ? ` · gần ${input.nearestSchoolName} ${input.nearestSchoolKm.toFixed(1).replace('.', ',')} km`
      : input.nearestSchoolName
        ? ` · gần ${input.nearestSchoolName}`
        : '';

  const priceLine = `💰 ${formatCrosspostPriceMillions(input.priceVnd)} triệu/tháng · cọc ${formatCrosspostDeposit(input.depositVnd, input.priceVnd)}`;
  const costsLine = [
    `⚡ Điện ${formatCrosspostCost('elec', input.costs.elecMode, input.costs.elecPrice)}`,
    `💧 Nước ${formatCrosspostCost('water', input.costs.waterMode, input.costs.waterPrice)}`,
    `🛵 Xe ${formatCrosspostCost('parking', input.costs.parkingMode, input.costs.parkingPrice)}`,
    `📶 Wifi ${formatCrosspostCost('wifi', input.costs.wifiMode, input.costs.wifiPrice)}`,
    `🗑 Rác ${formatCrosspostCost('trash', input.costs.trashMode, input.costs.trashPrice)}`,
  ].join(' · ');

  const hotlineDisplay = formatHotlineDisplay(input.hotline);
  const hashtag = formatAreaHashtag(input.areaName, input.areaSlug);

  const facebookLines = [
    `🏠 ${input.title}`,
    `📍 ${locationBase}${schoolPart}`,
    priceLine,
    costsLine,
    `✅ ${input.badgeLine}`,
    `📸 Ảnh chụp ngày ${input.photoDateLabel}`,
    `👉 Xem ảnh, chi phí và đặt lịch xem: ${facebookUrl}`,
    `⚠️ Chưa xem phòng thì chưa cọc. Hotline ${hotlineDisplay}`,
    `${hashtag} #phongtrohcm`,
  ];

  // Zalo: shorter, no hashtags (spec §14)
  const zaloLines = [
    `🏠 ${input.title}`,
    `📍 ${locationBase}${schoolPart}`,
    priceLine,
    costsLine,
    `✅ ${input.badgeLine}`,
    `👉 Xem phòng & đặt lịch: ${zaloUrl}`,
    `⚠️ Chưa xem phòng thì chưa cọc. Hotline ${hotlineDisplay}`,
  ];

  return {
    groupSlug,
    facebookUrl,
    zaloUrl,
    facebookText: facebookLines.join('\n'),
    zaloText: zaloLines.join('\n'),
  };
}

// ---------------------------------------------------------------------------
// Minimal zero-dependency Store-mode ZIP builder for client-side photo download
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    crc = (CRC_TABLE[(crc ^ b) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildStoreZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.data;
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // local file header signature
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // store (no compression)
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0, true); // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // central file header signature
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // store
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra
    cv.setUint16(32, 0, true); // comment
    cv.setUint16(34, 0, true); // disk number
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // local header offset
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // end of central dir signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}
