import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '@/db';
import {
  areas,
  auditLog,
  listingAmenities,
  listingCosts,
  listings,
  moderationFlags,
  partners,
  wardArea,
  wards,
} from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import { computeGeoMismatch, computePublicOffset } from '@/lib/geo-location';
import { newId, newPublicId } from '@/lib/id';
import {
  formatUnixToIsoDate,
  mapRoomTypeChoiceToDb,
  parseIsoDateToUnix,
  resolveRoomTypeChoice,
  step1AutosaveSchema,
  step1StrictSchema,
  step2AutosaveSchema,
  step2StrictSchema,
  step3AutosaveSchema,
  step3StrictSchema,
  type ElecMode,
  type FurnitureValue,
  type OtherFeeItem,
  type RoomTypeChoiceId,
  type WaterMode,
} from '@/lib/post-form';
import { listingSlugFromTitle } from '@/lib/slug';
import type { SessionUser } from '@/server/auth';

export class DraftError extends Error {
  readonly code: string;
  readonly status: 400 | 403 | 404 | 409;
  readonly message_vi: string;
  readonly field_errors?: Record<string, string>;

  constructor(
    code: string,
    status: 400 | 403 | 404 | 409,
    message_vi: string,
    field_errors?: Record<string, string>
  ) {
    super(message_vi);
    this.code = code;
    this.status = status;
    this.message_vi = message_vi;
    this.field_errors = field_errors;
  }
}

export interface DraftCostsDto {
  elec_mode: ElecMode;
  elec_price: number | null;
  water_mode: WaterMode;
  water_price: number | null;
  parking_mode: import('@/lib/costs').CostMode;
  parking_price: number | null;
  wifi_mode: import('@/lib/costs').CostMode;
  wifi_price: number | null;
  trash_mode: import('@/lib/costs').CostMode;
  trash_price: number | null;
  service_mode: import('@/lib/costs').CostMode;
  service_price: number | null;
  other_fees: OtherFeeItem[];
}

export interface DraftDto {
  id: string;
  public_id: string;
  slug: string;
  status: string;
  owner_kind: 'partner' | 'self';
  partner_id: string | null;
  room_type: RoomTypeChoiceId;
  type: string;
  title: string;
  description: string;
  area_m2: number;
  max_occupants: number;
  furniture: FurnitureValue;
  amenities: string[];
  available_from: string;
  ward_id: string;
  area_id: string;
  street: string;
  house_number: string | null;
  hide_house_number: boolean;
  lat: number;
  lng: number;
  public_lat: number;
  public_lng: number;
  geo_mismatch: boolean;
  price_month: number | null;
  deposit_amount: number | null;
  costs: DraftCostsDto | null;
  updated_at: number;
}

const DEFAULT_HCMC_LAT = 10.7769;
const DEFAULT_HCMC_LNG = 106.7009;

function canAccessDraft(
  row: { landlord_id: string | null; created_by: string },
  user: SessionUser
): boolean {
  if (user.role === 'admin') return true;
  return row.landlord_id === user.id || row.created_by === user.id;
}

/**
 * Shared guard for all landlord-side content mutations (steps 1-3 and photos).
 * - Rejects `admin_hidden` (403) and `rented` / `archived` / `deleted` (409).
 * - Demotes `active` / `pending` / `stale` back to `draft` with an audit log entry
 *   (`listing.edit_demoted`) and bumps the area HTML cache when it was `active`.
 * - Allows `draft` and `rejected` without demotion.
 */
export async function ensureEditableAndDemoteIfLive(
  db: Database,
  listing: { id: string; status: string; area_id: string },
  user: SessionUser,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<{ demoted: boolean; previousStatus: string }> {
  if (listing.status === 'admin_hidden') {
    throw new DraftError(
      'ADMIN_HIDDEN',
      403,
      'Tin đã bị quản trị viên ẩn. Liên hệ quản trị viên để được xem lại.'
    );
  }
  if (
    listing.status === 'rented' ||
    listing.status === 'archived' ||
    listing.status === 'deleted'
  ) {
    throw new DraftError(
      'LISTING_NOT_EDITABLE',
      409,
      'Tin ở trạng thái hiện tại không thể chỉnh sửa.'
    );
  }
  if (
    listing.status === 'active' ||
    listing.status === 'pending' ||
    listing.status === 'stale'
  ) {
    await db
      .update(listings)
      .set({ status: 'draft', updated_at: nowSec })
      .where(eq(listings.id, listing.id));

    await db.insert(auditLog).values({
      id: newId(),
      actor_user_id: user.id,
      actor_ip_hash: 'landlord-edit',
      action: 'listing.edit_demoted',
      entity: 'listings',
      entity_id: listing.id,
      diff_json: JSON.stringify({
        from_status: listing.status,
        to_status: 'draft',
      }),
      at: nowSec,
      created_at: nowSec,
      updated_at: nowSec,
    });

    if (listing.status === 'active') {
      await bumpCacheVersion(db, { areaId: listing.area_id });
    }

    return { demoted: true, previousStatus: listing.status };
  }

  return { demoted: false, previousStatus: listing.status };
}

async function loadAmenities(db: Database, listingId: string): Promise<string[]> {
  const rows = await db
    .select({ code: listingAmenities.code })
    .from(listingAmenities)
    .where(eq(listingAmenities.listing_id, listingId));
  return rows.map((r) => r.code);
}

function parseOtherFeesJson(raw: string | null | undefined): OtherFeeItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => item && typeof item === 'object')
      .map((item) => ({
        name: typeof item.name === 'string' ? item.name : '',
        amount: typeof item.amount === 'number' && Number.isFinite(item.amount) ? item.amount : 0,
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'đ/tháng',
      }));
  } catch {
    return [];
  }
}

async function loadCosts(db: Database, listingId: string): Promise<DraftCostsDto | null> {
  const rows = await db
    .select()
    .from(listingCosts)
    .where(eq(listingCosts.listing_id, listingId))
    .limit(1);
  const c = rows[0];
  if (!c) return null;
  return {
    elec_mode: c.elec_mode,
    elec_price:
      c.elec_mode === 'included'
        ? 0
        : c.elec_mode === 'state'
          ? null
          : c.elec_price > 0
            ? c.elec_price
            : null,
    water_mode: c.water_mode,
    water_price: c.water_mode === 'included' || c.water_mode === 'unknown' ? null : c.water_price > 0 ? c.water_price : null,
    parking_mode: c.parking_mode,
    parking_price: c.parking_mode === 'paid' && c.parking_price > 0 ? c.parking_price : null,
    wifi_mode: c.wifi_mode,
    wifi_price: c.wifi_mode === 'paid' && c.wifi_price > 0 ? c.wifi_price : null,
    trash_mode: c.trash_mode,
    trash_price: c.trash_mode === 'paid' && c.trash_price > 0 ? c.trash_price : null,
    service_mode: c.service_mode,
    service_price: c.service_mode === 'paid' && c.service_price && c.service_price > 0 ? c.service_price : null,
    other_fees: parseOtherFeesJson(c.other_fees_json),
  };
}

function toDraftDto(
  row: typeof listings.$inferSelect,
  amenities: string[],
  geoMismatch = false,
  costs: DraftCostsDto | null = null
): DraftDto {
  return {
    id: row.id,
    public_id: row.public_id,
    slug: row.slug,
    status: row.status,
    owner_kind: row.owner_kind,
    partner_id: row.partner_id,
    room_type: resolveRoomTypeChoice(row.type, amenities),
    type: row.type,
    title: row.title,
    description: row.description,
    area_m2: row.area_m2,
    max_occupants: row.max_occupants,
    furniture: row.furniture,
    amenities,
    available_from: formatUnixToIsoDate(row.available_from),
    ward_id: row.ward_id,
    area_id: row.area_id,
    street: row.street,
    house_number: row.house_number,
    hide_house_number: row.hide_house_number,
    lat: row.lat,
    lng: row.lng,
    public_lat: row.public_lat,
    public_lng: row.public_lng,
    geo_mismatch: geoMismatch,
    price_month: row.price_month > 0 ? row.price_month : null,
    deposit_amount: row.deposit_amount,
    costs,
    updated_at: row.updated_at,
  };
}

async function hasGeoMismatchFlag(db: Database, listingId: string): Promise<boolean> {
  const rows = await db
    .select({ id: moderationFlags.id })
    .from(moderationFlags)
    .where(and(eq(moderationFlags.listing_id, listingId), eq(moderationFlags.code, 'GEO_MISMATCH')))
    .limit(1);
  return rows.length > 0;
}

export async function createListingDraft(
  db: Database,
  user: SessionUser,
  options?: { partnerId?: string }
): Promise<DraftDto> {
  const now = Math.floor(Date.now() / 1000);
  const partnerId = options?.partnerId?.trim() || null;

  if (partnerId && user.role !== 'admin') {
    throw new DraftError('FORBIDDEN', 403, 'Chỉ quản trị viên mới có thể đăng tin thay đối tác.');
  }

  if (partnerId) {
    const partnerRows = await db
      .select({ id: partners.id })
      .from(partners)
      .where(eq(partners.id, partnerId))
      .limit(1);
    if (partnerRows.length === 0) {
      throw new DraftError('PARTNER_NOT_FOUND', 404, 'Không tìm thấy đối tác.');
    }
  }

  // Pick a valid seeded ward + area as placeholder until Step 2 (location) is completed.
  const wardRows = await db
    .select({ id: wardArea.ward_id, area_id: wardArea.area_id })
    .from(wardArea)
    .limit(1);
  if (wardRows.length === 0) {
    throw new DraftError('GEO_NOT_SEEDED', 400, 'Dữ liệu khu vực chưa sẵn sàng.');
  }
  const defaultWard = wardRows[0]!;

  const id = newId();
  const publicId = newPublicId();
  const slug = `nhap-${publicId.toLowerCase()}`;
  const ownerKind: 'partner' | 'self' = partnerId ? 'partner' : 'self';
  const todayIso = formatUnixToIsoDate(now);
  const todayUnix = parseIsoDateToUnix(todayIso) ?? now;

  await db.insert(listings).values({
    id,
    public_id: publicId,
    slug,
    owner_kind: ownerKind,
    partner_id: partnerId,
    landlord_id: ownerKind === 'self' ? user.id : null,
    created_by: user.id,
    status: 'draft',
    type: 'phong-tro',
    title: '',
    description: '',
    area_m2: 0,
    max_occupants: 2,
    furniture: 'basic',
    price_month: 0,
    available_from: todayUnix,
    ward_id: defaultWard.id,
    area_id: defaultWard.area_id,
    street: '',
    house_number: null,
    hide_house_number: true,
    lat: DEFAULT_HCMC_LAT,
    lng: DEFAULT_HCMC_LNG,
    public_lat: DEFAULT_HCMC_LAT,
    public_lng: DEFAULT_HCMC_LNG,
    is_managed: ownerKind === 'partner',
    is_demo: false,
    risk_score: 0,
    created_at: now,
    updated_at: now,
  });

  const created = await db
    .select()
    .from(listings)
    .where(eq(listings.id, id))
    .limit(1);

  return toDraftDto(created[0]!, []);
}

export async function getLatestDraftForUser(
  db: Database,
  user: SessionUser
): Promise<DraftDto | null> {
  const rows = await db
    .select()
    .from(listings)
    .where(and(eq(listings.created_by, user.id), eq(listings.status, 'draft')))
    .orderBy(desc(listings.updated_at))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  const [amenities, geoMismatch, costs] = await Promise.all([
    loadAmenities(db, row.id),
    hasGeoMismatchFlag(db, row.id),
    loadCosts(db, row.id),
  ]);
  return toDraftDto(row, amenities, geoMismatch, costs);
}

/**
 * True when a draft carries no landlord input yet (no title, self-posted, not
 * partner-bound). `/chu-nha/dang-tin` reuses such a draft instead of piling up
 * empty ones on repeated visits.
 */
export function isUntouchedEmptyDraft(dto: {
  title: string;
  owner_kind: 'partner' | 'self';
  partner_id: string | null;
}): boolean {
  return dto.owner_kind === 'self' && !dto.partner_id && !dto.title?.trim();
}

/**
 * Decide whether `/chu-nha/dang-tin` should reuse the user's latest draft.
 * - Without `new=1` and without partner_id: always resume the latest draft
 *   (in-progress work must never be abandoned).
 * - With `new=1` (no partner_id): reuse only an untouched empty draft.
 * - With partner_id: never reuse — always create a fresh partner draft.
 */
export function shouldReuseExistingDraft(params: {
  forceNew: boolean;
  partnerId?: string;
  latestDraft: { title: string; owner_kind: 'partner' | 'self'; partner_id: string | null } | null;
  latestDraftPhotoCount: number;
}): boolean {
  if (params.partnerId) return false;
  if (!params.latestDraft) return false;
  if (!params.forceNew) return true;
  return isUntouchedEmptyDraft(params.latestDraft) && params.latestDraftPhotoCount === 0;
}

export async function getDraftById(
  db: Database,
  draftId: string,
  user: SessionUser
): Promise<DraftDto | null> {
  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.id, draftId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  if (!canAccessDraft(row, user)) {
    throw new DraftError('FORBIDDEN', 403, 'Bạn không có quyền truy cập tin nháp này.');
  }
  const [amenities, geoMismatch, costs] = await Promise.all([
    loadAmenities(db, row.id),
    hasGeoMismatchFlag(db, row.id),
    loadCosts(db, row.id),
  ]);
  return toDraftDto(row, amenities, geoMismatch, costs);
}

export async function updateDraftStep1(
  db: Database,
  draftId: string,
  user: SessionUser,
  rawData: Record<string, unknown>,
  options: { autosave: boolean }
): Promise<{ draft: DraftDto; saved_at: number }> {
  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.id, draftId))
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new DraftError('NOT_FOUND', 404, 'Không tìm thấy tin nháp.');
  }
  if (!canAccessDraft(existing, user)) {
    throw new DraftError('FORBIDDEN', 403, 'Bạn không có quyền chỉnh sửa tin nháp này.');
  }

  const now = Math.floor(Date.now() / 1000);
  await ensureEditableAndDemoteIfLive(db, existing, user, now);
  const existingAmenities = await loadAmenities(db, draftId);

  if (!options.autosave) {
    const parsed = step1StrictSchema.safeParse(rawData);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) {
          fieldErrors[key] = issue.message;
        }
      }
      const firstMessage = parsed.error.issues[0]?.message ?? 'Vui lòng kiểm tra lại thông tin.';
      throw new DraftError('VALIDATION_ERROR', 400, firstMessage, fieldErrors);
    }

    const data = parsed.data;
    const mapped = mapRoomTypeChoiceToDb(data.room_type, data.amenities);
    const availableUnix = parseIsoDateToUnix(data.available_from) ?? existing.available_from ?? now;
    const nextSlug = listingSlugFromTitle(data.title, existing.public_id);

    await db
      .update(listings)
      .set({
        type: mapped.dbType,
        title: data.title,
        slug: nextSlug,
        description: data.description,
        area_m2: data.area_m2,
        max_occupants: data.max_occupants,
        furniture: data.furniture,
        available_from: availableUnix,
        updated_at: now,
      })
      .where(eq(listings.id, draftId));

    await replaceAmenities(db, draftId, mapped.amenities, now);

    const updated = await db
      .select()
      .from(listings)
      .where(eq(listings.id, draftId))
      .limit(1);

    return {
      draft: toDraftDto(updated[0]!, mapped.amenities),
      saved_at: now,
    };
  }

  // Autosave mode: partial update
  const parsed = step1AutosaveSchema.safeParse(rawData);
  if (!parsed.success) {
    const firstMessage = parsed.error.issues[0]?.message ?? 'Dữ liệu nháp không hợp lệ.';
    throw new DraftError('VALIDATION_ERROR', 400, firstMessage);
  }

  const data = parsed.data;
  const patch: Partial<typeof listings.$inferInsert> = {
    updated_at: now,
  };

  let nextAmenities = existingAmenities;
  let amenitiesChanged = false;

  if (data.amenities !== undefined || data.room_type !== undefined) {
    const targetRoomType =
      data.room_type ?? resolveRoomTypeChoice(existing.type, existingAmenities);
    const baseAmenities = data.amenities ?? existingAmenities;
    const mapped = mapRoomTypeChoiceToDb(targetRoomType, baseAmenities);
    patch.type = mapped.dbType;
    nextAmenities = mapped.amenities;
    amenitiesChanged = true;
  }

  if (data.title !== undefined) {
    const trimmed = data.title.trim();
    patch.title = trimmed;
    if (trimmed) {
      patch.slug = listingSlugFromTitle(trimmed, existing.public_id);
    }
  }

  if (data.description !== undefined) {
    patch.description = data.description.trim();
  }

  if (data.area_m2 !== undefined && data.area_m2 !== '') {
    patch.area_m2 = data.area_m2;
  }

  if (data.max_occupants !== undefined && data.max_occupants !== '') {
    patch.max_occupants = data.max_occupants;
  }

  if (data.furniture !== undefined) {
    patch.furniture = data.furniture;
  }

  if (data.available_from !== undefined && data.available_from.trim() !== '') {
    const parsedDate = parseIsoDateToUnix(data.available_from);
    if (parsedDate !== null) {
      patch.available_from = parsedDate;
    }
  }

  await db.update(listings).set(patch).where(eq(listings.id, draftId));

  if (amenitiesChanged) {
    await replaceAmenities(db, draftId, nextAmenities, now);
  }

  const updated = await db
    .select()
    .from(listings)
    .where(eq(listings.id, draftId))
    .limit(1);

  return {
    draft: toDraftDto(updated[0]!, nextAmenities),
    saved_at: now,
  };
}

async function syncGeoMismatchFlag(
  db: Database,
  listingId: string,
  mismatch: boolean,
  detail: string | null,
  now: number
): Promise<void> {
  await db
    .delete(moderationFlags)
    .where(and(eq(moderationFlags.listing_id, listingId), eq(moderationFlags.code, 'GEO_MISMATCH')));

  if (!mismatch) return;

  await db.insert(moderationFlags).values({
    id: newId(),
    listing_id: listingId,
    code: 'GEO_MISMATCH',
    severity: 15,
    detail: detail ?? 'Ghim vị trí không khớp với phường đã chọn.',
    auto: true,
    created_at: now,
    updated_at: now,
  });
}

export async function updateDraftStep2(
  db: Database,
  draftId: string,
  user: SessionUser,
  rawData: Record<string, unknown>,
  options: { autosave: boolean }
): Promise<{ draft: DraftDto; saved_at: number }> {
  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.id, draftId))
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new DraftError('NOT_FOUND', 404, 'Không tìm thấy tin nháp.');
  }
  if (!canAccessDraft(existing, user)) {
    throw new DraftError('FORBIDDEN', 403, 'Bạn không có quyền chỉnh sửa tin nháp này.');
  }

  const now = Math.floor(Date.now() / 1000);
  await ensureEditableAndDemoteIfLive(db, existing, user, now);
  const existingAmenities = await loadAmenities(db, draftId);

  if (!options.autosave) {
    const parsed = step2StrictSchema.safeParse(rawData);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) {
          fieldErrors[key] = issue.message;
        }
      }
      const firstMessage = parsed.error.issues[0]?.message ?? 'Vui lòng kiểm tra lại vị trí phòng.';
      throw new DraftError('VALIDATION_ERROR', 400, firstMessage, fieldErrors);
    }

    const data = parsed.data;
    const [wardRows, areaRows] = await Promise.all([
      db.select().from(wards).where(eq(wards.id, data.ward_id)).limit(1),
      db.select().from(areas).where(eq(areas.id, data.area_id)).limit(1),
    ]);

    const ward = wardRows[0];
    if (!ward) {
      throw new DraftError('INVALID_WARD', 400, 'Phường mới không hợp lệ.', {
        ward_id: 'Vui lòng chọn phường mới hợp lệ.',
      });
    }
    if (areaRows.length === 0) {
      throw new DraftError('INVALID_AREA', 400, 'Quận/huyện cũ không hợp lệ.', {
        area_id: 'Vui lòng chọn quận/huyện cũ hợp lệ.',
      });
    }

    const offset = computePublicOffset(data.lat, data.lng, existing.id);
    const geoCheck = computeGeoMismatch(data.lat, data.lng, ward.centroid_lat, ward.centroid_lng);

    await db
      .update(listings)
      .set({
        street: data.street,
        house_number: data.house_number,
        ward_id: data.ward_id,
        area_id: data.area_id,
        lat: data.lat,
        lng: data.lng,
        public_lat: offset.public_lat,
        public_lng: offset.public_lng,
        hide_house_number: data.hide_house_number,
        updated_at: now,
      })
      .where(eq(listings.id, draftId));

    await syncGeoMismatchFlag(db, draftId, geoCheck.mismatch, geoCheck.detail, now);

    const updated = await db
      .select()
      .from(listings)
      .where(eq(listings.id, draftId))
      .limit(1);

    return {
      draft: toDraftDto(updated[0]!, existingAmenities, geoCheck.mismatch),
      saved_at: now,
    };
  }

  // Autosave mode
  const parsed = step2AutosaveSchema.safeParse(rawData);
  if (!parsed.success) {
    const firstMessage = parsed.error.issues[0]?.message ?? 'Dữ liệu vị trí nháp không hợp lệ.';
    throw new DraftError('VALIDATION_ERROR', 400, firstMessage);
  }

  const data = parsed.data;
  const patch: Partial<typeof listings.$inferInsert> = {
    updated_at: now,
  };

  if (data.street !== undefined) {
    patch.street = data.street.trim();
  }
  if (data.house_number !== undefined) {
    const trimmed = data.house_number?.trim() ?? '';
    patch.house_number = trimmed.length > 0 ? trimmed : null;
  }
  if (data.hide_house_number !== undefined) {
    patch.hide_house_number = data.hide_house_number;
  }

  let nextWardId = existing.ward_id;
  if (data.ward_id !== undefined && data.ward_id.trim() !== '') {
    const foundWard = await db
      .select()
      .from(wards)
      .where(eq(wards.id, data.ward_id.trim()))
      .limit(1);
    if (foundWard.length > 0) {
      patch.ward_id = foundWard[0]!.id;
      nextWardId = foundWard[0]!.id;
    }
  }

  if (data.area_id !== undefined && data.area_id.trim() !== '') {
    const foundArea = await db
      .select({ id: areas.id })
      .from(areas)
      .where(eq(areas.id, data.area_id.trim()))
      .limit(1);
    if (foundArea.length > 0) {
      patch.area_id = foundArea[0]!.id;
    }
  }

  let nextLat = existing.lat;
  let nextLng = existing.lng;
  if (data.lat !== undefined && data.lng !== undefined) {
    nextLat = data.lat;
    nextLng = data.lng;
    const offset = computePublicOffset(nextLat, nextLng, existing.id);
    patch.lat = nextLat;
    patch.lng = nextLng;
    patch.public_lat = offset.public_lat;
    patch.public_lng = offset.public_lng;
  }

  await db.update(listings).set(patch).where(eq(listings.id, draftId));

  const wardRows = await db.select().from(wards).where(eq(wards.id, nextWardId)).limit(1);
  let geoMismatch = false;
  if (wardRows[0]) {
    const geoCheck = computeGeoMismatch(
      nextLat,
      nextLng,
      wardRows[0].centroid_lat,
      wardRows[0].centroid_lng
    );
    geoMismatch = geoCheck.mismatch;
    await syncGeoMismatchFlag(db, draftId, geoCheck.mismatch, geoCheck.detail, now);
  }

  const updated = await db
    .select()
    .from(listings)
    .where(eq(listings.id, draftId))
    .limit(1);

  return {
    draft: toDraftDto(updated[0]!, existingAmenities, geoMismatch),
    saved_at: now,
  };
}

async function replaceAmenities(
  db: Database,
  listingId: string,
  codes: readonly string[],
  now: number
): Promise<void> {
  await db.delete(listingAmenities).where(eq(listingAmenities.listing_id, listingId));
  if (codes.length === 0) return;
  await db.insert(listingAmenities).values(
    codes.map((code) => ({
      listing_id: listingId,
      code,
      created_at: now,
      updated_at: now,
    }))
  );
}

export async function updateDraftStep3(
  db: Database,
  draftId: string,
  user: SessionUser,
  rawData: Record<string, unknown>,
  options: { autosave: boolean }
): Promise<{ draft: DraftDto; saved_at: number }> {
  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.id, draftId))
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    throw new DraftError('NOT_FOUND', 404, 'Không tìm thấy tin nháp.');
  }
  if (!canAccessDraft(existing, user)) {
    throw new DraftError('FORBIDDEN', 403, 'Bạn không có quyền chỉnh sửa tin nháp này.');
  }

  const now = Math.floor(Date.now() / 1000);
  await ensureEditableAndDemoteIfLive(db, existing, user, now);
  const [existingAmenities, existingGeoMismatch, existingCostRows] = await Promise.all([
    loadAmenities(db, draftId),
    hasGeoMismatchFlag(db, draftId),
    db.select().from(listingCosts).where(eq(listingCosts.listing_id, draftId)).limit(1),
  ]);
  const prevCost = existingCostRows[0] ?? null;

  if (!options.autosave) {
    const parsed = step3StrictSchema.safeParse(rawData);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) {
          fieldErrors[key] = issue.message;
        }
      }
      const firstMessage = parsed.error.issues[0]?.message ?? 'Vui lòng kiểm tra lại chi phí.';
      throw new DraftError('VALIDATION_ERROR', 400, firstMessage, fieldErrors);
    }

    const d = parsed.data;
    const priceMonth = d.price_month!;
    const depositAmount = d.deposit_amount!;
    const elecMode: ElecMode = d.elec_mode;
    const elecPrice =
      elecMode === 'state' || elecMode === 'included' || elecMode === 'unknown'
        ? 0
        : (d.elec_price ?? 0);
    const waterMode: WaterMode = d.water_mode;
    const waterPrice =
      waterMode === 'included' || waterMode === 'unknown' ? 0 : (d.water_price ?? 0);
    const parkingMode = d.parking_mode;
    const parkingPrice = parkingMode === 'paid' ? (d.parking_price ?? 0) : 0;
    const wifiMode = d.wifi_mode;
    const wifiPrice = wifiMode === 'paid' ? (d.wifi_price ?? 0) : 0;
    const trashMode = d.trash_mode;
    const trashPrice = trashMode === 'paid' ? (d.trash_price ?? 0) : 0;
    const serviceMode = d.service_mode;
    const servicePrice = serviceMode === 'paid' ? (d.service_price ?? null) : null;
    const otherFeesJson = JSON.stringify(d.other_fees);

    await db
      .update(listings)
      .set({
        price_month: priceMonth,
        deposit_amount: depositAmount,
        updated_at: now,
      })
      .where(eq(listings.id, draftId));

    const costValues = {
      listing_id: draftId,
      elec_mode: elecMode,
      elec_price: elecPrice,
      water_mode: waterMode,
      water_price: waterPrice,
      parking_mode: parkingMode,
      parking_price: parkingPrice,
      parking_included: false,
      wifi_mode: wifiMode,
      wifi_price: wifiPrice,
      wifi_included: false,
      trash_mode: trashMode,
      trash_price: trashPrice,
      trash_included: false,
      service_mode: serviceMode,
      service_price: servicePrice,
      other_fees_json: otherFeesJson,
      created_at: prevCost?.created_at ?? now,
      updated_at: now,
    };

    if (prevCost) {
      await db.update(listingCosts).set(costValues).where(eq(listingCosts.listing_id, draftId));
    } else {
      await db.insert(listingCosts).values(costValues);
    }

    const [updatedRows, updatedCosts] = await Promise.all([
      db.select().from(listings).where(eq(listings.id, draftId)).limit(1),
      loadCosts(db, draftId),
    ]);

    return {
      draft: toDraftDto(updatedRows[0]!, existingAmenities, existingGeoMismatch, updatedCosts),
      saved_at: now,
    };
  }

  // Autosave mode
  const parsed = step3AutosaveSchema.safeParse(rawData);
  if (!parsed.success) {
    const firstMessage = parsed.error.issues[0]?.message ?? 'Dữ liệu lưu nháp không hợp lệ.';
    throw new DraftError('VALIDATION_ERROR', 400, firstMessage);
  }
  const d = parsed.data;

  const listingPatch: Partial<typeof listings.$inferInsert> = {
    updated_at: now,
  };
  if (d.price_month !== undefined) {
    listingPatch.price_month = d.price_month ?? 0;
  }
  if (d.deposit_amount !== undefined) {
    listingPatch.deposit_amount = d.deposit_amount;
  }
  await db.update(listings).set(listingPatch).where(eq(listings.id, draftId));

  const nextElecMode: ElecMode =
    d.elec_mode !== undefined
      ? d.elec_mode === 'fixed' && d.elec_price === 0
        ? 'included'
        : d.elec_mode
      : (prevCost?.elec_mode ?? 'per_kwh');
  const nextElecPrice =
    nextElecMode === 'state' || nextElecMode === 'included'
      ? 0
      : d.elec_price !== undefined
        ? (d.elec_price ?? 0)
        : (prevCost?.elec_price ?? 0);

  const nextWaterMode: WaterMode =
    d.water_mode !== undefined
      ? d.water_mode === 'fixed' && d.water_price === 0
        ? 'included'
        : d.water_mode
      : (prevCost?.water_mode ?? 'per_person');
  const nextWaterPrice =
    nextWaterMode === 'included'
      ? 0
      : d.water_price !== undefined
        ? (d.water_price ?? 0)
        : (prevCost?.water_price ?? 0);

  const nextParkingMode = d.parking_mode ?? prevCost?.parking_mode ?? 'unknown';
  const nextParkingPrice =
    nextParkingMode !== 'paid'
      ? 0
      : d.parking_price !== undefined
        ? (d.parking_price ?? 0)
        : (prevCost?.parking_price ?? 0);

  const nextWifiMode = d.wifi_mode ?? prevCost?.wifi_mode ?? 'unknown';
  const nextWifiPrice =
    nextWifiMode !== 'paid'
      ? 0
      : d.wifi_price !== undefined
        ? (d.wifi_price ?? 0)
        : (prevCost?.wifi_price ?? 0);

  const nextTrashMode = d.trash_mode ?? prevCost?.trash_mode ?? 'unknown';
  const nextTrashPrice =
    nextTrashMode !== 'paid'
      ? 0
      : d.trash_price !== undefined
        ? (d.trash_price ?? 0)
        : (prevCost?.trash_price ?? 0);

  const nextServiceMode = d.service_mode ?? prevCost?.service_mode ?? 'unknown';
  const nextServicePrice =
    nextServiceMode !== 'paid'
      ? null
      : d.service_price !== undefined
        ? (d.service_price ?? null)
        : (prevCost?.service_price ?? null);

  const nextOtherFeesJson =
    d.other_fees !== undefined
      ? JSON.stringify(
          d.other_fees
            .filter((item) => item.name.trim().length > 0 || (item.amount ?? 0) > 0)
            .map((item) => ({
              name: item.name.trim(),
              amount: item.amount ?? 0,
              unit: item.unit?.trim() || 'đ/tháng',
            }))
        )
      : (prevCost?.other_fees_json ?? '[]');

  const costValues = {
    listing_id: draftId,
    elec_mode: nextElecMode,
    elec_price: nextElecPrice,
    water_mode: nextWaterMode,
    water_price: nextWaterPrice,
    parking_mode: nextParkingMode,
    parking_price: nextParkingPrice,
    parking_included: false,
    wifi_mode: nextWifiMode,
    wifi_price: nextWifiPrice,
    wifi_included: false,
    trash_mode: nextTrashMode,
    trash_price: nextTrashPrice,
    trash_included: false,
    service_mode: nextServiceMode,
    service_price: nextServicePrice,
    other_fees_json: nextOtherFeesJson,
    created_at: prevCost?.created_at ?? now,
    updated_at: now,
  };

  if (prevCost) {
    await db.update(listingCosts).set(costValues).where(eq(listingCosts.listing_id, draftId));
  } else {
    await db.insert(listingCosts).values(costValues);
  }

  const [updatedRows, updatedCosts] = await Promise.all([
    db.select().from(listings).where(eq(listings.id, draftId)).limit(1),
    loadCosts(db, draftId),
  ]);

  return {
    draft: toDraftDto(updatedRows[0]!, existingAmenities, existingGeoMismatch, updatedCosts),
    saved_at: now,
  };
}
