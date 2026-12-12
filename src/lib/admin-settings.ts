export interface AdminSettingsData {
  indexRule: {
    minListings: number;
    enterStreakDays: number;
    exitMinListings: number;
    exitStreakDays: number;
  };
  expiryDays: {
    confirmWarnDays: number;
    hideAfterDays: number;
    archiveAfterDays: number;
  };
  bannedPhrases: string[];
}

export const DEFAULT_ADMIN_SETTINGS: AdminSettingsData = {
  indexRule: {
    minListings: 5,
    enterStreakDays: 3,
    exitMinListings: 3,
    exitStreakDays: 14,
  },
  expiryDays: {
    confirmWarnDays: 14,
    hideAfterDays: 21,
    archiveAfterDays: 60,
  },
  bannedPhrases: [
    'chuyển khoản giữ phòng',
    'cọc trước giữ chỗ',
    'cọc online',
    'bao đậu',
    'giá ảo',
  ],
};

export const ADMIN_SETTING_KEYS = {
  indexRule: 'index_rule',
  expiryDays: 'expiry_days',
  bannedPhrases: 'banned_phrases',
} as const;

export function parseAdminSettingsFromRows(
  rows: Array<{ key: string; value_json: string }>
): AdminSettingsData {
  const byKey = new Map(rows.map((r) => [r.key, r.value_json]));
  const result: AdminSettingsData = {
    indexRule: { ...DEFAULT_ADMIN_SETTINGS.indexRule },
    expiryDays: { ...DEFAULT_ADMIN_SETTINGS.expiryDays },
    bannedPhrases: [...DEFAULT_ADMIN_SETTINGS.bannedPhrases],
  };

  const indexRaw = byKey.get(ADMIN_SETTING_KEYS.indexRule);
  if (indexRaw) {
    try {
      const parsed = JSON.parse(indexRaw) as Partial<AdminSettingsData['indexRule']>;
      if (typeof parsed.minListings === 'number' && parsed.minListings >= 1) {
        result.indexRule.minListings = Math.floor(parsed.minListings);
      }
      if (typeof parsed.enterStreakDays === 'number' && parsed.enterStreakDays >= 1) {
        result.indexRule.enterStreakDays = Math.floor(parsed.enterStreakDays);
      }
      if (typeof parsed.exitMinListings === 'number' && parsed.exitMinListings >= 0) {
        result.indexRule.exitMinListings = Math.floor(parsed.exitMinListings);
      }
      if (typeof parsed.exitStreakDays === 'number' && parsed.exitStreakDays >= 1) {
        result.indexRule.exitStreakDays = Math.floor(parsed.exitStreakDays);
      }
    } catch {
      // keep defaults
    }
  }

  const expiryRaw = byKey.get(ADMIN_SETTING_KEYS.expiryDays);
  if (expiryRaw) {
    try {
      const parsed = JSON.parse(expiryRaw) as Partial<AdminSettingsData['expiryDays']>;
      if (typeof parsed.confirmWarnDays === 'number' && parsed.confirmWarnDays >= 1) {
        result.expiryDays.confirmWarnDays = Math.floor(parsed.confirmWarnDays);
      }
      if (typeof parsed.hideAfterDays === 'number' && parsed.hideAfterDays >= 1) {
        result.expiryDays.hideAfterDays = Math.floor(parsed.hideAfterDays);
      }
      if (typeof parsed.archiveAfterDays === 'number' && parsed.archiveAfterDays >= 1) {
        result.expiryDays.archiveAfterDays = Math.floor(parsed.archiveAfterDays);
      }
    } catch {
      // keep defaults
    }
  }

  const phrasesRaw = byKey.get(ADMIN_SETTING_KEYS.bannedPhrases);
  if (phrasesRaw) {
    try {
      const parsed = JSON.parse(phrasesRaw) as unknown;
      if (Array.isArray(parsed)) {
        result.bannedPhrases = parsed
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
      }
    } catch {
      // keep defaults
    }
  }

  return result;
}

export function validateAdminSettingsPayload(input: unknown): {
  ok: true;
  data: AdminSettingsData;
} | {
  ok: false;
  message_vi: string;
} {
  if (!input || typeof input !== 'object') {
    return { ok: false, message_vi: 'Dữ liệu cài đặt không hợp lệ.' };
  }
  const obj = input as Record<string, unknown>;
  const ir = (obj.indexRule ?? {}) as Record<string, unknown>;
  const ed = (obj.expiryDays ?? {}) as Record<string, unknown>;

  const minListings = Number(ir.minListings);
  const enterStreakDays = Number(ir.enterStreakDays);
  const exitMinListings = Number(ir.exitMinListings);
  const exitStreakDays = Number(ir.exitStreakDays);

  if (
    !Number.isInteger(minListings) ||
    minListings < 1 ||
    minListings > 100 ||
    !Number.isInteger(enterStreakDays) ||
    enterStreakDays < 1 ||
    enterStreakDays > 30 ||
    !Number.isInteger(exitMinListings) ||
    exitMinListings < 0 ||
    exitMinListings > minListings ||
    !Number.isInteger(exitStreakDays) ||
    exitStreakDays < 1 ||
    exitStreakDays > 60
  ) {
    return {
      ok: false,
      message_vi: 'Ngưỡng index không hợp lệ (kiểm tra số tin tối thiểu và số ngày liên tiếp).',
    };
  }

  const confirmWarnDays = Number(ed.confirmWarnDays);
  const hideAfterDays = Number(ed.hideAfterDays);
  const archiveAfterDays = Number(ed.archiveAfterDays);

  if (
    !Number.isInteger(confirmWarnDays) ||
    confirmWarnDays < 1 ||
    !Number.isInteger(hideAfterDays) ||
    hideAfterDays < confirmWarnDays ||
    !Number.isInteger(archiveAfterDays) ||
    archiveAfterDays < hideAfterDays ||
    archiveAfterDays > 365
  ) {
    return {
      ok: false,
      message_vi: 'Số ngày hết hạn không hợp lệ (nhắc xác nhận ≤ ẩn tin ≤ lưu trữ ≤ 365).',
    };
  }

  const rawPhrases = obj.bannedPhrases;
  let bannedPhrases: string[] = [];
  if (Array.isArray(rawPhrases)) {
    bannedPhrases = Array.from(
      new Set(
        rawPhrases
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
          .slice(0, 200)
      )
    );
  } else if (typeof rawPhrases === 'string') {
    bannedPhrases = Array.from(
      new Set(
        rawPhrases
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 200)
      )
    );
  }

  return {
    ok: true,
    data: {
      indexRule: {
        minListings,
        enterStreakDays,
        exitMinListings,
        exitStreakDays,
      },
      expiryDays: {
        confirmWarnDays,
        hideAfterDays,
        archiveAfterDays,
      },
      bannedPhrases,
    },
  };
}
