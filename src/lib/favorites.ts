export const FAVORITES_STORAGE_KEY = 'ptc_fav';
export const BOOKINGS_STORAGE_KEY = 'ptc_bookings';
export const MAX_FAVORITES = 50;

export interface FavoriteEntry {
  id: string;
  savedAt: number;
  savedPrice?: number;
}

export interface LocalBookingEntry {
  listingId: string;
  slotLabel: string;
  createdAt: number;
}

export function parseFavoritesRaw(raw: string | null): FavoriteEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: FavoriteEntry[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        const id = item.trim();
        if (id && !seen.has(id)) {
          seen.add(id);
          out.push({ id, savedAt: Date.now() });
        }
      } else if (item && typeof item === 'object' && 'id' in item) {
        const rec = item as Record<string, unknown>;
        const id = typeof rec.id === 'string' ? rec.id.trim() : '';
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const savedAt =
          typeof rec.savedAt === 'number' && Number.isFinite(rec.savedAt)
            ? rec.savedAt
            : Date.now();
        const savedPrice =
          typeof rec.savedPrice === 'number' && Number.isFinite(rec.savedPrice) && rec.savedPrice > 0
            ? rec.savedPrice
            : undefined;
        out.push(savedPrice !== undefined ? { id, savedAt, savedPrice } : { id, savedAt });
      }
      if (out.length >= MAX_FAVORITES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function readFavorites(storage: Pick<Storage, 'getItem'> | null | undefined): FavoriteEntry[] {
  if (!storage) return [];
  try {
    return parseFavoritesRaw(storage.getItem(FAVORITES_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function writeFavorites(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  entries: FavoriteEntry[]
): void {
  if (!storage) return;
  try {
    storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_FAVORITES)));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function isFavoriteId(entries: FavoriteEntry[], id: string): boolean {
  return entries.some((item) => item.id === id);
}

export function toggleFavoriteEntry(
  entries: FavoriteEntry[],
  id: string,
  opts: { savedPrice?: number; nowMs?: number } = {}
): { entries: FavoriteEntry[]; saved: boolean } {
  const cleanId = id.trim();
  if (!cleanId) return { entries, saved: false };
  const exists = entries.some((item) => item.id === cleanId);
  if (exists) {
    return {
      entries: entries.filter((item) => item.id !== cleanId),
      saved: false,
    };
  }
  const next: FavoriteEntry = {
    id: cleanId,
    savedAt: opts.nowMs ?? Date.now(),
    ...(opts.savedPrice && opts.savedPrice > 0 ? { savedPrice: opts.savedPrice } : {}),
  };
  return {
    entries: [next, ...entries].slice(0, MAX_FAVORITES),
    saved: true,
  };
}

export function formatSavedAgoVi(savedAtMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - savedAtMs) / 1000));
  if (diffSec < 60) return 'Vừa lưu';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Lưu ${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Lưu ${diffHours} giờ trước`;
  const diffDays = Math.floor(diffHours / 24);
  return `Lưu ${diffDays} ngày trước`;
}

export function formatPriceDropVi(savedPrice: number | undefined, currentPrice: number): string | null {
  if (!savedPrice || savedPrice <= currentPrice) return null;
  const drop = savedPrice - currentPrice;
  if (drop < 50_000) return null;
  return `Giảm ${drop.toLocaleString('vi-VN')}đ`;
}

export function parseBookingsRaw(raw: string | null): LocalBookingEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: LocalBookingEntry[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && 'listingId' in item && 'slotLabel' in item) {
        const rec = item as Record<string, unknown>;
        if (typeof rec.listingId === 'string' && typeof rec.slotLabel === 'string') {
          out.push({
            listingId: rec.listingId,
            slotLabel: rec.slotLabel,
            createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
          });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}
