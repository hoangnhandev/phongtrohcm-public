import { z } from 'zod';

export const POST_STEPS = [
  { step: 1, key: 'info', label: 'Thông tin' },
  { step: 2, key: 'location', label: 'Vị trí' },
  { step: 3, key: 'costs', label: 'Chi phí' },
  { step: 4, key: 'photos', label: 'Ảnh' },
  { step: 5, key: 'review', label: 'Xem lại' },
] as const;

export type PostStepNumber = (typeof POST_STEPS)[number]['step'];

export function parsePostStep(raw: string | undefined): PostStepNumber | null {
  if (!raw) return null;
  const n = Number(raw);
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n;
  return null;
}

export const ROOM_TYPE_CHOICES = [
  { id: 'phong-tro', dbType: 'phong-tro', label: 'Phòng trọ', impliesLoft: false },
  { id: 'phong-co-gac', dbType: 'phong-tro', label: 'Phòng có gác', impliesLoft: true },
  { id: 'chung-cu-mini', dbType: 'chung-cu-mini', label: 'Studio / CHDV', impliesLoft: false },
  { id: 'o-ghep', dbType: 'o-ghep', label: 'Ở ghép', impliesLoft: false },
  { id: 'nha-nguyen-can', dbType: 'nha-nguyen-can', label: 'Nhà nguyên căn', impliesLoft: false },
] as const;

export type RoomTypeChoiceId = (typeof ROOM_TYPE_CHOICES)[number]['id'];
export type ListingDbType = 'phong-tro' | 'chung-cu-mini' | 'o-ghep' | 'nha-nguyen-can' | 'ky-tuc-xa';

export const FURNITURE_OPTIONS = [
  {
    value: 'none',
    label: 'Trống',
    help: 'Trống: chưa có giường, tủ hay máy lạnh.',
  },
  {
    value: 'basic',
    label: 'Cơ bản',
    help: 'Cơ bản: giường, tủ, máy lạnh.',
  },
  {
    value: 'full',
    label: 'Đầy đủ',
    help: 'Đầy đủ: giường, tủ, máy lạnh, tủ lạnh, bàn ghế.',
  },
] as const;

export type FurnitureValue = (typeof FURNITURE_OPTIONS)[number]['value'];

export const AMENITY_OPTIONS = [
  { code: 'may_lanh', label: 'Máy lạnh' },
  { code: 'wc_rieng', label: 'WC riêng' },
  { code: 'gac_lung', label: 'Gác lửng' },
  { code: 'cua_so', label: 'Cửa sổ' },
  { code: 'gio_tu_do', label: 'Giờ tự do' },
  { code: 'khong_chung_chu', label: 'Không chung chủ' },
  { code: 'ke_bep', label: 'Kệ bếp' },
  { code: 'may_giat', label: 'Máy giặt' },
  { code: 'thang_may', label: 'Thang máy' },
  { code: 'cho_de_xe', label: 'Chỗ để xe' },
  { code: 'bao_ve_camera', label: 'Bảo vệ, camera' },
  { code: 'nuoi_thu_cung', label: 'Nuôi thú cưng' },
] as const;

export const VALID_AMENITY_CODES: ReadonlySet<string> = new Set(AMENITY_OPTIONS.map((a) => a.code));

const ROOM_TYPE_IDS = ROOM_TYPE_CHOICES.map((c) => c.id) as [RoomTypeChoiceId, ...RoomTypeChoiceId[]];
const FURNITURE_VALUES = ['none', 'basic', 'full'] as const;

/**
 * Resolve UI room type choice from persisted DB type + amenities.
 */
export function resolveRoomTypeChoice(dbType: string, amenities: readonly string[]): RoomTypeChoiceId {
  if (dbType === 'chung-cu-mini') return 'chung-cu-mini';
  if (dbType === 'o-ghep') return 'o-ghep';
  if (dbType === 'nha-nguyen-can') return 'nha-nguyen-can';
  if (amenities.includes('gac_lung')) return 'phong-co-gac';
  return 'phong-tro';
}

/**
 * Map UI room type choice to DB type + normalized amenities list.
 */
export function mapRoomTypeChoiceToDb(
  choice: RoomTypeChoiceId,
  amenities: readonly string[]
): { dbType: ListingDbType; amenities: string[] } {
  const unique = Array.from(new Set(amenities.filter((code) => VALID_AMENITY_CODES.has(code))));
  if (choice === 'phong-co-gac') {
    if (!unique.includes('gac_lung')) {
      unique.push('gac_lung');
    }
    return { dbType: 'phong-tro', amenities: unique };
  }
  const found = ROOM_TYPE_CHOICES.find((c) => c.id === choice);
  return {
    dbType: (found?.dbType ?? 'phong-tro') as ListingDbType,
    amenities: unique,
  };
}

const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Format unix seconds timestamp as YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+7)
 * (for <input type="date">).
 */
export function formatUnixToIsoDate(
  tsSec: number | null | undefined,
  nowMs = Date.now()
): string {
  const baseMs = tsSec && Number.isFinite(tsSec) ? tsSec * 1000 : nowMs;
  const date = new Date(baseMs + ICT_OFFSET_MS);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Format YYYY-MM-DD as DD/MM/YYYY for Vietnamese display.
 */
export function formatIsoDateToVn(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Parse YYYY-MM-DD to unix seconds (UTC midnight). Returns null if invalid.
 */
export function parseIsoDateToUnix(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(date.getTime() / 1000);
}

/**
 * Strict schema for Step 1 ("Thông tin") when clicking "Tiếp tục".
 */
export const step1StrictSchema = z.object({
  room_type: z.enum(ROOM_TYPE_IDS, {
    errorMap: () => ({ message: 'Vui lòng chọn loại phòng.' }),
  }),
  title: z
    .string({ required_error: 'Vui lòng nhập tiêu đề phòng.' })
    .trim()
    .min(10, 'Tiêu đề cần ít nhất 10 ký tự.')
    .max(70, 'Tiêu đề tối đa 70 ký tự.'),
  area_m2: z.coerce
    .number({ invalid_type_error: 'Vui lòng nhập diện tích hợp lệ.' })
    .min(5, 'Diện tích tối thiểu 5 m².')
    .max(500, 'Diện tích tối đa 500 m².'),
  max_occupants: z.coerce
    .number({ invalid_type_error: 'Vui lòng nhập số người ở tối đa.' })
    .int('Số người ở tối đa phải là số nguyên.')
    .min(1, 'Số người ở tối đa tối thiểu 1 người.')
    .max(20, 'Số người ở tối đa tối đa 20 người.'),
  furniture: z.enum(FURNITURE_VALUES, {
    errorMap: () => ({ message: 'Vui lòng chọn tình trạng nội thất.' }),
  }),
  amenities: z.array(z.string()).default([]),
  description: z
    .string()
    .trim()
    .max(2000, 'Mô tả thêm tối đa 2.000 ký tự.')
    .optional()
    .default(''),
  available_from: z
    .string({ required_error: 'Vui lòng chọn ngày còn trống.' })
    .trim()
    .refine((v) => parseIsoDateToUnix(v) !== null, {
      message: 'Ngày còn trống không hợp lệ.',
    }),
});

/**
 * Partial schema for autosave ("Tự lưu nháp") — accepts incomplete fields so
 * drafts are preserved as the user types without blocking on required fields.
 */
export const step1AutosaveSchema = z.object({
  room_type: z.enum(ROOM_TYPE_IDS).optional(),
  title: z.string().max(70, 'Tiêu đề tối đa 70 ký tự.').optional(),
  area_m2: z.union([z.coerce.number().min(0).max(500), z.literal('')]).optional(),
  max_occupants: z.union([z.coerce.number().int().min(1).max(20), z.literal('')]).optional(),
  furniture: z.enum(FURNITURE_VALUES).optional(),
  amenities: z.array(z.string()).optional(),
  description: z.string().max(2000, 'Mô tả thêm tối đa 2.000 ký tự.').optional(),
  available_from: z.string().optional(),
});

export const step2StrictSchema = z.object({
  street: z
    .string({ required_error: 'Vui lòng nhập địa chỉ phòng.' })
    .trim()
    .min(2, 'Vui lòng nhập tên đường hoặc địa chỉ.')
    .max(200, 'Địa chỉ tối đa 200 ký tự.'),
  house_number: z
    .string()
    .trim()
    .max(50, 'Số nhà tối đa 50 ký tự.')
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  ward_id: z
    .string({ required_error: 'Vui lòng chọn phường mới.' })
    .trim()
    .min(1, 'Vui lòng chọn phường mới.'),
  area_id: z
    .string({ required_error: 'Vui lòng chọn quận/huyện cũ.' })
    .trim()
    .min(1, 'Vui lòng chọn quận/huyện cũ.'),
  lat: z.coerce
    .number({ invalid_type_error: 'Tọa độ ghim không hợp lệ.' })
    .min(10.35, 'Vị trí ghim phải nằm trong TP.HCM.')
    .max(11.2, 'Vị trí ghim phải nằm trong TP.HCM.'),
  lng: z.coerce
    .number({ invalid_type_error: 'Tọa độ ghim không hợp lệ.' })
    .min(106.3, 'Vị trí ghim phải nằm trong TP.HCM.')
    .max(107.05, 'Vị trí ghim phải nằm trong TP.HCM.'),
  hide_house_number: z.boolean().default(true),
});

export const step2AutosaveSchema = z.object({
  street: z.string().max(200, 'Địa chỉ tối đa 200 ký tự.').optional(),
  house_number: z.string().max(50, 'Số nhà tối đa 50 ký tự.').nullable().optional(),
  ward_id: z.string().optional(),
  area_id: z.string().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  hide_house_number: z.boolean().optional(),
});

export const ELEC_MODE_OPTIONS = [
  { value: 'per_kwh', label: 'Theo kWh', suffix: 'đ/kWh' },
  { value: 'state', label: 'Giá nhà nước', suffix: 'đ/kWh' },
  { value: 'fixed', label: 'Khoán', suffix: 'đ/tháng' },
  { value: 'unknown', label: 'Chưa rõ (hỏi chủ nhà)', suffix: '' },
] as const;

export const WATER_MODE_OPTIONS = [
  { value: 'per_person', label: 'Theo người', suffix: 'đ/người/tháng' },
  { value: 'per_m3', label: 'Theo m³', suffix: 'đ/m³' },
  { value: 'fixed', label: 'Khoán', suffix: 'đ/tháng' },
  { value: 'unknown', label: 'Chưa rõ (hỏi chủ nhà)', suffix: '' },
] as const;

export type { CostMode, ElecMode, WaterMode };

import {
  COST_MODES,
  ELEC_MODES,
  WATER_MODES,
  type CostMode,
  type ElecMode,
  type WaterMode,
} from './costs';

const ELEC_MODE_VALUES = ELEC_MODES;
const WATER_MODE_VALUES = WATER_MODES;
const COST_MODE_VALUES = COST_MODES;

export interface OtherFeeItem {
  name: string;
  amount: number;
  unit: string;
}

/**
 * Parse a Vietnamese formatted currency input (e.g. "4.200.000" or "0") to a non-negative integer.
 * Returns null when empty or invalid.
 */
export function parseVndInput(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/[.,\s_]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

/**
 * Format a non-negative integer as Vietnamese thousands-separated string (e.g. 4200000 -> "4.200.000").
 */
export function formatVndInput(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount) || amount < 0) {
    return '';
  }
  return Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export interface MonthlyEstimateInput {
  price_month: number | null;
  elec_mode: ElecMode;
  elec_price: number | null;
  water_mode: WaterMode;
  water_price: number | null;
  parking_mode: CostMode;
  parking_price: number | null;
  wifi_mode: CostMode;
  wifi_price: number | null;
  trash_mode: CostMode;
  trash_price: number | null;
  service_mode?: CostMode;
  service_price?: number | null;
  other_fees?: readonly { amount: number }[];
}

const DEFAULT_ESTIMATE_KWH = 80;
const DEFAULT_ESTIMATE_M3 = 4;
const STATE_ELEC_ESTIMATE_PER_KWH = 2500;

/**
 * Compute monthly estimated total in VND (1 person, 1 vehicle), rounded to nearest 100.000đ.
 */
export function computeMonthlyEstimateVnd(input: MonthlyEstimateInput): number {
  const rent = input.price_month && input.price_month > 0 ? input.price_month : 0;
  let elec = 0;
  if (input.elec_mode === 'per_kwh') {
    elec = (input.elec_price ?? 0) * DEFAULT_ESTIMATE_KWH;
  } else if (input.elec_mode === 'state') {
    elec = STATE_ELEC_ESTIMATE_PER_KWH * DEFAULT_ESTIMATE_KWH;
  } else if (input.elec_mode === 'fixed') {
    elec = input.elec_price ?? 0;
  }

  let water = 0;
  if (input.water_mode === 'per_m3') {
    water = (input.water_price ?? 0) * DEFAULT_ESTIMATE_M3;
  } else if (input.water_mode === 'per_person' || input.water_mode === 'fixed') {
    water = input.water_price ?? 0;
  }

  const parking = input.parking_mode === 'paid' ? (input.parking_price ?? 0) : 0;
  const wifi = input.wifi_mode === 'paid' ? (input.wifi_price ?? 0) : 0;
  const trash = input.trash_mode === 'paid' ? (input.trash_price ?? 0) : 0;
  const service = input.service_mode === 'paid' ? (input.service_price ?? 0) : 0;
  const otherTotal = (input.other_fees ?? []).reduce(
    (sum, item) => sum + (Number.isFinite(item.amount) && item.amount > 0 ? item.amount : 0),
    0
  );

  const rawTotal = rent + elec + water + parking + wifi + trash + service + otherTotal;
  if (rawTotal <= 0) return 0;
  return Math.round(rawTotal / 100_000) * 100_000;
}

const otherFeeItemSchema = z.object({
  name: z
    .string({ required_error: 'Vui lòng nhập tên khoản phí.' })
    .trim()
    .min(1, 'Vui lòng nhập tên khoản phí.')
    .max(60, 'Tên khoản phí tối đa 60 ký tự.'),
  amount: z
    .union([z.number(), z.string()])
    .transform((v) => parseVndInput(v))
    .refine((v): v is number => v !== null && v >= 0 && v <= 100_000_000, {
      message: 'Số tiền phí khác không hợp lệ.',
    }),
  unit: z
    .string()
    .trim()
    .max(30, 'Đơn vị tối đa 30 ký tự.')
    .optional()
    .default('đ/tháng')
    .transform((v) => (v && v.length > 0 ? v : 'đ/tháng')),
});

const optionalVndField = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => parseVndInput(v));

/**
 * Strict schema for Step 3 ("Chi phí") when clicking "Tiếp tục".
 * All five core costs (điện, nước, gửi xe, wifi, rác) + rent + deposit are required.
 */
export const step3StrictSchema = z
  .object({
    price_month: optionalVndField,
    deposit_amount: optionalVndField,
    elec_mode: z.enum(ELEC_MODE_VALUES, {
      errorMap: () => ({ message: 'Vui lòng chọn cách tính tiền điện.' }),
    }),
    elec_price: optionalVndField,
    water_mode: z.enum(WATER_MODE_VALUES, {
      errorMap: () => ({ message: 'Vui lòng chọn cách tính tiền nước.' }),
    }),
    water_price: optionalVndField,
    parking_mode: z.enum(COST_MODE_VALUES).optional().default('unknown'),
    parking_price: optionalVndField,
    wifi_mode: z.enum(COST_MODE_VALUES).optional().default('unknown'),
    wifi_price: optionalVndField,
    trash_mode: z.enum(COST_MODE_VALUES).optional().default('unknown'),
    trash_price: optionalVndField,
    service_mode: z.enum(COST_MODE_VALUES).optional().default('unknown'),
    service_price: optionalVndField,
    other_fees: z.array(otherFeeItemSchema).max(10, 'Tối đa 10 khoản phí khác.').default([]),
  })
  .superRefine((val, ctx) => {
    if (val.price_month === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['price_month'],
        message: 'Vui lòng nhập tiền phòng.',
      });
    } else if (val.price_month < 100_000 || val.price_month > 500_000_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['price_month'],
        message: 'Tiền phòng cần từ 100.000đ đến 500.000.000đ.',
      });
    }

    if (val.deposit_amount === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deposit_amount'],
        message: 'Vui lòng nhập tiền cọc. Nếu không cần cọc, nhập 0.',
      });
    } else if (val.deposit_amount > 1_000_000_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deposit_amount'],
        message: 'Tiền cọc không hợp lệ.',
      });
    }

    if (val.elec_mode === 'per_kwh' || val.elec_mode === 'fixed') {
      if (val.elec_price === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['elec_price'],
          message: 'Vui lòng nhập tiền điện. Nếu miễn phí, chọn Khoán và nhập 0.',
        });
      } else if (val.elec_mode === 'per_kwh' && (val.elec_price < 500 || val.elec_price > 50_000)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['elec_price'],
          message: 'Giá điện theo kWh cần từ 500đ đến 50.000đ.',
        });
      } else if (val.elec_price > 50_000_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['elec_price'],
          message: 'Tiền điện không hợp lệ.',
        });
      }
    }

    if (val.water_mode !== 'included') {
      if (val.water_price === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['water_price'],
          message: 'Vui lòng nhập tiền nước. Nếu miễn phí, nhập 0.',
        });
      } else if (val.water_price > 50_000_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['water_price'],
          message: 'Tiền nước không hợp lệ.',
        });
      }
    }

    const serviceHasFee =
      val.service_mode === 'paid' && val.service_price !== null && val.service_price > 0;

    const validateCostMode = (
      mode: CostMode,
      price: number | null,
      pricePath: 'parking_price' | 'wifi_price' | 'trash_price' | 'service_price',
      modePath: 'parking_mode' | 'wifi_mode' | 'trash_mode' | 'service_mode',
      label: string
    ) => {
      if (mode === 'included_service' && !serviceHasFee) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [modePath],
          message: `${label}: "Đã gồm trong phí dịch vụ" chỉ hợp lệ khi có phí dịch vụ.`,
        });
      }
      if (mode === 'paid') {
        if (price === null || price <= 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [pricePath],
            message: `Vui lòng nhập ${label.toLowerCase()}.`,
          });
        } else if (price > 50_000_000) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [pricePath],
            message: `${label} không hợp lệ.`,
          });
        }
      }
    };

    validateCostMode(val.service_mode, val.service_price, 'service_price', 'service_mode', 'Phí dịch vụ');
    validateCostMode(val.parking_mode, val.parking_price, 'parking_price', 'parking_mode', 'Phí gửi xe');
    validateCostMode(val.wifi_mode, val.wifi_price, 'wifi_price', 'wifi_mode', 'Phí wifi');
    validateCostMode(val.trash_mode, val.trash_price, 'trash_price', 'trash_mode', 'Phí rác');
  });

/**
 * Partial schema for Step 3 autosave ("Tự lưu nháp").
 */
export const step3AutosaveSchema = z.object({
  price_month: optionalVndField.optional(),
  deposit_amount: optionalVndField.optional(),
  elec_mode: z.enum(ELEC_MODE_VALUES).optional(),
  elec_price: optionalVndField.optional(),
  water_mode: z.enum(WATER_MODE_VALUES).optional(),
  water_price: optionalVndField.optional(),
  parking_mode: z.enum(COST_MODE_VALUES).optional(),
  parking_price: optionalVndField.optional(),
  wifi_mode: z.enum(COST_MODE_VALUES).optional(),
  wifi_price: optionalVndField.optional(),
  trash_mode: z.enum(COST_MODE_VALUES).optional(),
  trash_price: optionalVndField.optional(),
  service_mode: z.enum(COST_MODE_VALUES).optional(),
  service_price: optionalVndField.optional(),
  other_fees: z
    .array(
      z.object({
        name: z.string().max(60).optional().default(''),
        amount: optionalVndField.optional(),
        unit: z.string().max(30).optional().default('đ/tháng'),
      })
    )
    .max(10)
    .optional(),
});

export const createDraftSchema = z.object({
  partner_id: z.string().trim().min(1).optional(),
});

export const patchDraftSchema = z.object({
  step: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  autosave: z.boolean().default(false),
  data: z.record(z.unknown()),
});

export type Step1Data = z.infer<typeof step1StrictSchema>;
export type Step2Data = z.infer<typeof step2StrictSchema>;
export type Step3Data = z.infer<typeof step3StrictSchema>;
