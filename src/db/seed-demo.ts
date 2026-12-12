import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { toSlug } from '@/lib/slug';
import { buildAreaStatsRecomputeSql } from './area-stats';
import { buildGeoSeedSql } from './seed-geo';

export interface DemoMediaAsset {
  listingId: string;
  photoId: string;
  sourceFile: string;
  r2Key: string;
  width: number;
  height: number;
}

export const DEMO_ADMIN = {
  id: 'usr_demo_admin_nhan',
  phone_e164: '+84976701703',
  display_name: 'Nhân',
  role: 'admin' as const,
  status: 'active' as const,
};

export const DEMO_PARTNER = {
  id: 'prt_demo_royalhomesg',
  slug: 'minh-trung-royalhomesg',
  name: 'Minh Trung Royalhomesg',
  display_name: 'Minh Trung Royalhomesg',
  intro:
    'Hệ thống phòng trọ và căn hộ dịch vụ tại Bình Thạnh, Gò Vấp — hỗ trợ xem phòng trực tiếp qua đội ngũ phongtrohcm.com.',
  coverage_area_ids_json: JSON.stringify(['area-binh-thanh', 'area-go-vap']),
  private_phone_e164: null as string | null,
  private_zalo: null as string | null,
  private_address: null as string | null,
  private_note: 'Đối tác demo trên môi trường staging.',
  commission_rate_bp: null as number | null,
  status: 'active' as const,
  is_demo: 1,
  created_by: DEMO_ADMIN.id,
};

export const DEMO_SELF_LANDLORD = {
  id: 'usr_demo_landlord_hanh',
  phone_e164: '+84900000001',
  display_name: 'Cô Hạnh (demo)',
  role: 'landlord' as const,
  status: 'active' as const,
  profile: {
    public_name: 'Cô Hạnh (demo)',
    zalo_phone: '+84900000001',
    call_phone: '+84900000001',
    bio: 'Chủ nhà trọ chính chủ khu vực Gò Vấp (tài khoản demo staging).',
    verified_level: 'none' as const,
    is_demo: 1,
  },
};

export const DEMO_LISTINGS = [
  {
    id: 'lst_demo_01',
    public_id: 'DEMO01',
    owner_kind: 'partner' as const,
    partner_id: DEMO_PARTNER.id,
    landlord_id: null as string | null,
    created_by: DEMO_ADMIN.id,
    status: 'active' as const,
    type: 'phong-tro' as const,
    title: 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech',
    description:
      'Phòng gác lửng rộng rãi 22 m², cửa sổ đón gió tự nhiên, cách ĐH HUTECH khoảng 5 phút di chuyển. Khu vực an ninh, giờ giấc tự do, phù hợp sinh viên và nhân viên văn phòng.',
    area_m2: 22,
    max_occupants: 2,
    furniture: 'basic' as const,
    price_month: 4_200_000,
    deposit_months: 1,
    ward_id: 'ward-thanh-my-tay',
    area_id: 'area-binh-thanh',
    street: 'Đường Điện Biên Phủ',
    lat: 10.7998,
    lng: 106.7176,
    public_lat: 10.8015,
    public_lng: 106.7186,
    is_managed: 1,
    is_demo: 1,
    costs: {
      elec_mode: 'per_kwh' as const,
      elec_price: 3800,
      water_mode: 'per_person' as const,
      water_price: 100_000,
      parking_mode: 'paid' as const,
      parking_price: 100_000,
      wifi_mode: 'unknown' as const,
      wifi_price: 0,
      trash_mode: 'paid' as const,
      trash_price: 20_000,
      service_mode: 'unknown' as const,
      service_price: null as number | null,
    },
    photo: {
      id: 'pho_demo_01',
      sourceFile: 'design/assets/img/room-1.webp',
      r2_key_base: 'l/lst_demo_01/pho_demo_01.webp',
      width: 1152,
      height: 864,
      dhash: 'demo01room1webp00',
    },
  },
  {
    id: 'lst_demo_02',
    public_id: 'DEMO02',
    owner_kind: 'partner' as const,
    partner_id: DEMO_PARTNER.id,
    landlord_id: null as string | null,
    created_by: DEMO_ADMIN.id,
    status: 'active' as const,
    type: 'chung-cu-mini' as const,
    title: 'Studio 25 m² có ban công, bếp riêng, nội thất đầy đủ',
    description:
      'Căn hộ studio 25 m² có ban công thoáng mát, kệ bếp riêng và đầy đủ nội thất cơ bản đến cao cấp (máy lạnh, tủ lạnh, giường nệm, tủ đồ). Dọn vào ở ngay tại trung tâm Bình Thạnh.',
    area_m2: 25,
    max_occupants: 2,
    furniture: 'full' as const,
    price_month: 5_800_000,
    deposit_months: 1,
    ward_id: 'ward-gia-dinh',
    area_id: 'area-binh-thanh',
    street: 'Đường Phan Đăng Lưu',
    lat: 10.8027,
    lng: 106.6974,
    public_lat: 10.8043,
    public_lng: 106.6964,
    is_managed: 1,
    is_demo: 1,
    costs: {
      elec_mode: 'per_kwh' as const,
      elec_price: 3500,
      water_mode: 'per_m3' as const,
      water_price: 25_000,
      parking_price: 150_000,
      parking_included: 0,
      wifi_price: 100_000,
      wifi_included: 0,
      trash_price: 30_000,
      trash_included: 0,
    },
    photo: {
      id: 'pho_demo_02',
      sourceFile: 'design/assets/img/room-2.webp',
      r2_key_base: 'l/lst_demo_02/pho_demo_02.webp',
      width: 1152,
      height: 864,
      dhash: 'demo02room2webp00',
    },
  },
  {
    id: 'lst_demo_03',
    public_id: 'DEMO03',
    owner_kind: 'partner' as const,
    partner_id: DEMO_PARTNER.id,
    landlord_id: null as string | null,
    created_by: DEMO_ADMIN.id,
    status: 'active' as const,
    type: 'phong-tro' as const,
    title: 'Phòng 18 m² WC riêng, giờ tự do, hợp sinh viên',
    description:
      'Phòng 18 m² gọn gàng, nhà vệ sinh riêng trong phòng, lối đi riêng không chung chủ. Gửi xe miễn phí, thuận tiện di chuyển ra Quang Trung và các trường đại học khu Gò Vấp.',
    area_m2: 18,
    max_occupants: 2,
    furniture: 'basic' as const,
    price_month: 3_300_000,
    deposit_months: 1,
    ward_id: 'ward-hanh-thong',
    area_id: 'area-go-vap',
    street: 'Đường Quang Trung',
    lat: 10.8267,
    lng: 106.6789,
    public_lat: 10.8251,
    public_lng: 106.6799,
    is_managed: 1,
    is_demo: 1,
    costs: {
      elec_mode: 'per_kwh' as const,
      elec_price: 3800,
      water_mode: 'per_person' as const,
      water_price: 80_000,
      parking_price: 0,
      parking_included: 1,
      wifi_price: 50_000,
      wifi_included: 0,
      trash_price: 15_000,
      trash_included: 0,
    },
    photo: {
      id: 'pho_demo_03',
      sourceFile: 'design/assets/img/desk-1.webp',
      r2_key_base: 'l/lst_demo_03/pho_demo_03.webp',
      width: 571,
      height: 864,
      dhash: 'demo03desk1webp00',
    },
  },
  {
    id: 'lst_demo_04',
    public_id: 'DEMO04',
    owner_kind: 'partner' as const,
    partner_id: DEMO_PARTNER.id,
    landlord_id: null as string | null,
    created_by: DEMO_ADMIN.id,
    status: 'active' as const,
    type: 'phong-tro' as const,
    title: 'Nhà trọ mới xây, phòng 20 m², máy lạnh, có bảo vệ',
    description:
      'Tòa nhà mới xây sạch đẹp tại P. Thạnh Mỹ Tây, phòng 20 m² trang bị sẵn máy lạnh, khóa vân tay và bảo vệ trực 24/7. Hầm xe rộng rãi, wifi tốc độ cao miễn phí.',
    area_m2: 20,
    max_occupants: 2,
    furniture: 'basic' as const,
    price_month: 4_900_000,
    deposit_months: 1,
    ward_id: 'ward-thanh-my-tay',
    area_id: 'area-binh-thanh',
    street: 'Đường Xô Viết Nghệ Tĩnh',
    lat: 10.8012,
    lng: 106.7155,
    public_lat: 10.7996,
    public_lng: 106.7165,
    is_managed: 1,
    is_demo: 1,
    costs: {
      elec_mode: 'per_kwh' as const,
      elec_price: 4000,
      water_mode: 'per_person' as const,
      water_price: 100_000,
      parking_mode: 'paid' as const,
      parking_price: 100_000,
      wifi_mode: 'unknown' as const,
      wifi_price: 0,
      trash_mode: 'paid' as const,
      trash_price: 20_000,
      service_mode: 'unknown' as const,
      service_price: null as number | null,
    },
    photo: {
      id: 'pho_demo_04',
      sourceFile: 'design/assets/img/building-1.webp',
      r2_key_base: 'l/lst_demo_04/pho_demo_04.webp',
      width: 1152,
      height: 864,
      dhash: 'demo04bldg1webp00',
    },
  },
  {
    id: 'lst_demo_05',
    public_id: 'DEMO05',
    owner_kind: 'self' as const,
    partner_id: null as string | null,
    landlord_id: DEMO_SELF_LANDLORD.id,
    created_by: DEMO_SELF_LANDLORD.id,
    status: 'active' as const,
    type: 'phong-tro' as const,
    title: 'Phòng 21 m² sạch sẽ, gần chợ Hạnh Thông Tây, chính chủ',
    description:
      'Phòng chính chủ 21 m², nhà vệ sinh riêng sạch sẽ, khu dân cư yên tĩnh gần chợ Hạnh Thông Tây. Giờ giấc tự do, thích hợp cho sinh viên hoặc người đi làm thuê lâu dài.',
    area_m2: 21,
    max_occupants: 2,
    furniture: 'basic' as const,
    price_month: 3_600_000,
    deposit_months: 1,
    ward_id: 'ward-hanh-thong',
    area_id: 'area-go-vap',
    street: 'Đường Lê Văn Thọ',
    lat: 10.8294,
    lng: 106.6752,
    public_lat: 10.831,
    public_lng: 106.6742,
    is_managed: 0,
    is_demo: 1,
    costs: {
      elec_mode: 'per_kwh' as const,
      elec_price: 3800,
      water_mode: 'per_person' as const,
      water_price: 100_000,
      parking_price: 100_000,
      parking_included: 0,
      wifi_price: 50_000,
      wifi_included: 0,
      trash_price: 20_000,
      trash_included: 0,
    },
    photo: {
      id: 'pho_demo_05',
      sourceFile: 'design/assets/img/bath-1.webp',
      r2_key_base: 'l/lst_demo_05/pho_demo_05.webp',
      width: 576,
      height: 864,
      dhash: 'demo05bath1webp00',
    },
  },
];

export const DEMO_MEDIA_ASSETS: DemoMediaAsset[] = DEMO_LISTINGS.map((l) => ({
  listingId: l.id,
  photoId: l.photo.id,
  sourceFile: l.photo.sourceFile,
  r2Key: l.photo.r2_key_base,
  width: l.photo.width,
  height: l.photo.height,
}));

function sqlStr(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

function sqlStrOrNull(v: string | null): string {
  return v === null ? 'NULL' : sqlStr(v);
}

function sqlNumOrNull(v: number | null): string {
  return v === null ? 'NULL' : String(v);
}

/**
 * Guard that ensures demo seed can only run for staging and never production.
 */
export function assertStagingOnly(envName: string | undefined, cliEnv: string | undefined): void {
  const effective = cliEnv ?? envName;
  if (effective === 'production' || envName === 'production' || cliEnv === 'production') {
    throw new Error('Refusing to run demo seed against production.');
  }
  if (effective !== 'staging') {
    throw new Error(
      'Demo seed is staging-only. Pass APP_ENV=staging or --env staging to run this script.'
    );
  }
}

/**
 * Build idempotent SQL for geo + demo seed (admin, partner, L1-L4 partner listings,
 * 1 demo self-posting landlord + 1 self listing, costs, and stand-in photos).
 */
export function buildDemoSeedSql(now = Date.now()): string {
  const lines: string[] = [buildGeoSeedSql()];

  // 1. Admin user
  lines.push(
    `INSERT INTO users (id, phone_e164, phone_verified_at, display_name, role, status, created_at, updated_at) VALUES (${sqlStr(DEMO_ADMIN.id)}, ${sqlStr(DEMO_ADMIN.phone_e164)}, ${now}, ${sqlStr(DEMO_ADMIN.display_name)}, ${sqlStr(DEMO_ADMIN.role)}, ${sqlStr(DEMO_ADMIN.status)}, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET phone_e164=excluded.phone_e164, phone_verified_at=excluded.phone_verified_at, display_name=excluded.display_name, role=excluded.role, status=excluded.status, updated_at=excluded.updated_at;`
  );

  // 2. Demo self-posting landlord + profile
  lines.push(
    `INSERT INTO users (id, phone_e164, phone_verified_at, display_name, role, status, created_at, updated_at) VALUES (${sqlStr(DEMO_SELF_LANDLORD.id)}, ${sqlStr(DEMO_SELF_LANDLORD.phone_e164)}, ${now}, ${sqlStr(DEMO_SELF_LANDLORD.display_name)}, ${sqlStr(DEMO_SELF_LANDLORD.role)}, ${sqlStr(DEMO_SELF_LANDLORD.status)}, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET phone_e164=excluded.phone_e164, phone_verified_at=excluded.phone_verified_at, display_name=excluded.display_name, role=excluded.role, status=excluded.status, updated_at=excluded.updated_at;`
  );

  lines.push(
    `INSERT INTO landlord_profiles (user_id, public_name, zalo_phone, call_phone, bio, verified_level, is_demo, created_at, updated_at) VALUES (${sqlStr(DEMO_SELF_LANDLORD.id)}, ${sqlStr(DEMO_SELF_LANDLORD.profile.public_name)}, ${sqlStr(DEMO_SELF_LANDLORD.profile.zalo_phone)}, ${sqlStr(DEMO_SELF_LANDLORD.profile.call_phone)}, ${sqlStr(DEMO_SELF_LANDLORD.profile.bio)}, ${sqlStr(DEMO_SELF_LANDLORD.profile.verified_level)}, ${DEMO_SELF_LANDLORD.profile.is_demo}, ${now}, ${now}) ON CONFLICT(user_id) DO UPDATE SET public_name=excluded.public_name, zalo_phone=excluded.zalo_phone, call_phone=excluded.call_phone, bio=excluded.bio, verified_level=excluded.verified_level, is_demo=excluded.is_demo, updated_at=excluded.updated_at;`
  );

  // 3. Partner (Minh Trung Royalhomesg)
  lines.push(
    `INSERT INTO partners (id, slug, name, display_name, intro, coverage_area_ids_json, private_phone_e164, private_zalo, private_address, private_note, commission_rate_bp, status, is_demo, created_by, created_at, updated_at) VALUES (${sqlStr(DEMO_PARTNER.id)}, ${sqlStr(DEMO_PARTNER.slug)}, ${sqlStr(DEMO_PARTNER.name)}, ${sqlStr(DEMO_PARTNER.display_name)}, ${sqlStr(DEMO_PARTNER.intro)}, ${sqlStr(DEMO_PARTNER.coverage_area_ids_json)}, ${sqlStrOrNull(DEMO_PARTNER.private_phone_e164)}, ${sqlStrOrNull(DEMO_PARTNER.private_zalo)}, ${sqlStrOrNull(DEMO_PARTNER.private_address)}, ${sqlStrOrNull(DEMO_PARTNER.private_note)}, ${sqlNumOrNull(DEMO_PARTNER.commission_rate_bp)}, ${sqlStr(DEMO_PARTNER.status)}, ${DEMO_PARTNER.is_demo}, ${sqlStr(DEMO_PARTNER.created_by)}, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, display_name=excluded.display_name, intro=excluded.intro, coverage_area_ids_json=excluded.coverage_area_ids_json, private_phone_e164=excluded.private_phone_e164, private_zalo=excluded.private_zalo, private_address=excluded.private_address, private_note=excluded.private_note, commission_rate_bp=excluded.commission_rate_bp, status=excluded.status, is_demo=excluded.is_demo, updated_at=excluded.updated_at;`
  );

  // 4. Listings, costs, and stand-in cover photos
  for (const l of DEMO_LISTINGS) {
    const slug = toSlug(l.title);
    lines.push(
      `INSERT INTO listings (id, public_id, slug, owner_kind, partner_id, landlord_id, created_by, status, type, title, description, area_m2, max_occupants, furniture, price_month, deposit_months, ward_id, area_id, street, house_number, hide_house_number, lat, lng, public_lat, public_lng, is_managed, is_demo, published_at, available_confirmed_at, created_at, updated_at) VALUES (${sqlStr(l.id)}, ${sqlStr(l.public_id)}, ${sqlStr(slug)}, ${sqlStr(l.owner_kind)}, ${sqlStrOrNull(l.partner_id)}, ${sqlStrOrNull(l.landlord_id)}, ${sqlStr(l.created_by)}, ${sqlStr(l.status)}, ${sqlStr(l.type)}, ${sqlStr(l.title)}, ${sqlStr(l.description)}, ${l.area_m2}, ${l.max_occupants}, ${sqlStr(l.furniture)}, ${l.price_month}, ${l.deposit_months}, ${sqlStr(l.ward_id)}, ${sqlStr(l.area_id)}, ${sqlStr(l.street)}, NULL, 1, ${l.lat}, ${l.lng}, ${l.public_lat}, ${l.public_lng}, ${l.is_managed}, ${l.is_demo}, ${now}, ${now}, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET public_id=excluded.public_id, slug=excluded.slug, owner_kind=excluded.owner_kind, partner_id=excluded.partner_id, landlord_id=excluded.landlord_id, status=excluded.status, type=excluded.type, title=excluded.title, description=excluded.description, area_m2=excluded.area_m2, max_occupants=excluded.max_occupants, furniture=excluded.furniture, price_month=excluded.price_month, deposit_months=excluded.deposit_months, ward_id=excluded.ward_id, area_id=excluded.area_id, street=excluded.street, house_number=excluded.house_number, hide_house_number=excluded.hide_house_number, lat=excluded.lat, lng=excluded.lng, public_lat=excluded.public_lat, public_lng=excluded.public_lng, is_managed=excluded.is_managed, is_demo=excluded.is_demo, published_at=excluded.published_at, available_confirmed_at=excluded.available_confirmed_at, updated_at=excluded.updated_at;`
    );

    const c = l.costs;
    lines.push(
      `INSERT INTO listing_costs (listing_id, elec_mode, elec_price, water_mode, water_price, parking_mode, parking_price, parking_included, wifi_mode, wifi_price, wifi_included, trash_mode, trash_price, trash_included, service_mode, service_price, other_fees_json, created_at, updated_at) VALUES (${sqlStr(l.id)}, ${sqlStr(c.elec_mode)}, ${c.elec_price}, ${sqlStr(c.water_mode)}, ${c.water_price}, ${sqlStr(c.parking_mode ?? 'unknown')}, ${c.parking_price}, 0, ${sqlStr(c.wifi_mode ?? 'unknown')}, ${c.wifi_price}, 0, ${sqlStr(c.trash_mode ?? 'unknown')}, ${c.trash_price}, 0, ${sqlStr(c.service_mode ?? 'unknown')}, ${c.service_price ?? 'NULL'}, '[]', ${now}, ${now}) ON CONFLICT(listing_id) DO UPDATE SET elec_mode=excluded.elec_mode, elec_price=excluded.elec_price, water_mode=excluded.water_mode, water_price=excluded.water_price, parking_mode=excluded.parking_mode, parking_price=excluded.parking_price, parking_included=0, wifi_mode=excluded.wifi_mode, wifi_price=excluded.wifi_price, wifi_included=0, trash_mode=excluded.trash_mode, trash_price=excluded.trash_price, trash_included=0, service_mode=excluded.service_mode, service_price=excluded.service_price, updated_at=excluded.updated_at;`
    );

    const p = l.photo;
    lines.push(
      `INSERT INTO photos (id, listing_id, r2_key_base, width, height, sort, captured_at, captured_at_source, uploaded_by, dhash, is_cover, alt, created_at, updated_at) VALUES (${sqlStr(p.id)}, ${sqlStr(l.id)}, ${sqlStr(p.r2_key_base)}, ${p.width}, ${p.height}, 0, ${now}, 'admin', ${sqlStr(l.created_by)}, ${sqlStr(p.dhash)}, 1, 'Ảnh minh hoạ', ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET r2_key_base=excluded.r2_key_base, width=excluded.width, height=excluded.height, sort=excluded.sort, captured_at_source=excluded.captured_at_source, uploaded_by=excluded.uploaded_by, dhash=excluded.dhash, is_cover=excluded.is_cover, alt=excluded.alt, updated_at=excluded.updated_at;`
    );
  }

  // 5. Recompute precomputed area_stats (counts active, non-demo listings)
  lines.push(buildAreaStatsRecomputeSql(now));

  return lines.join('\n');
}

function parseCliArgs(argv: string[]) {
  let cliEnv: string | undefined;
  let remote = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--env' && argv[i + 1]) {
      cliEnv = argv[i + 1];
      i++;
    } else if (argv[i] === '--remote') {
      remote = true;
    }
  }
  return { cliEnv, remote };
}

const isMain = process.argv[1]?.endsWith('seed-demo.ts');
if (isMain) {
  const { cliEnv, remote } = parseCliArgs(process.argv.slice(2));
  assertStagingOnly(process.env.APP_ENV, cliEnv);

  const outDir = resolve('.wrangler');
  mkdirSync(outDir, { recursive: true });
  const sqlPath = resolve(outDir, 'seed-demo.sql');
  writeFileSync(sqlPath, buildDemoSeedSql(), 'utf8');

  const args = remote
    ? [
        'wrangler',
        'd1',
        'execute',
        'phongtrohcm-db-staging',
        '--remote',
        '--env',
        'staging',
        `--file=${sqlPath}`,
      ]
    : ['wrangler', 'd1', 'execute', 'phongtrohcm-db', '--local', `--file=${sqlPath}`];

  execFileSync('npx', args, { stdio: 'inherit' });
  console.log(
    `Demo seed complete (${remote ? 'remote staging' : 'local'}): admin=1, partner=1, self_landlord=1, listings=${DEMO_LISTINGS.length}`
  );
}
