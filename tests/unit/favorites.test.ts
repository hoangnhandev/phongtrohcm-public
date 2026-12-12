import { describe, expect, it } from 'vitest';
import {
  formatPriceDropVi,
  formatSavedAgoVi,
  isFavoriteId,
  MAX_FAVORITES,
  parseFavoritesRaw,
  toggleFavoriteEntry,
} from '@/lib/favorites';

describe('T14 favorites helpers', () => {
  it('parses valid JSON entries and deduplicates IDs', () => {
    const raw = JSON.stringify([
      { id: 'DEMO01', savedAt: 1000, savedPrice: 4_500_000 },
      'DEMO02',
      { id: 'DEMO01', savedAt: 2000 },
      { id: '' },
    ]);
    const parsed = parseFavoritesRaw(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ id: 'DEMO01', savedAt: 1000, savedPrice: 4_500_000 });
    expect(parsed[1]?.id).toBe('DEMO02');
  });

  it('handles malformed JSON gracefully', () => {
    expect(parseFavoritesRaw(null)).toEqual([]);
    expect(parseFavoritesRaw('{bad')).toEqual([]);
    expect(parseFavoritesRaw('"string"')).toEqual([]);
  });

  it('toggles favorite on and off and caps at MAX_FAVORITES', () => {
    const first = toggleFavoriteEntry([], 'DEMO01', { savedPrice: 4_200_000, nowMs: 5000 });
    expect(first.saved).toBe(true);
    expect(isFavoriteId(first.entries, 'DEMO01')).toBe(true);
    expect(first.entries[0]?.savedPrice).toBe(4_200_000);

    const removed = toggleFavoriteEntry(first.entries, 'DEMO01');
    expect(removed.saved).toBe(false);
    expect(removed.entries).toEqual([]);

    const full = Array.from({ length: MAX_FAVORITES }, (_, i) => ({
      id: `ID${i}`,
      savedAt: 1000 + i,
    }));
    const capped = toggleFavoriteEntry(full, 'NEW_ID', { nowMs: 9999 });
    expect(capped.entries).toHaveLength(MAX_FAVORITES);
    expect(capped.entries[0]?.id).toBe('NEW_ID');
  });

  it('formats saved-ago labels in Vietnamese', () => {
    const now = 1_700_000_000_000;
    expect(formatSavedAgoVi(now - 10_000, now)).toBe('Vừa lưu');
    expect(formatSavedAgoVi(now - 5 * 60_000, now)).toBe('Lưu 5 phút trước');
    expect(formatSavedAgoVi(now - 2 * 3_600_000, now)).toBe('Lưu 2 giờ trước');
    expect(formatSavedAgoVi(now - 3 * 86_400_000, now)).toBe('Lưu 3 ngày trước');
  });

  it('formats price drop only when drop >= 50,000 VND', () => {
    expect(formatPriceDropVi(6_000_000, 5_800_000)).toBe('Giảm 200.000đ');
    expect(formatPriceDropVi(5_800_000, 5_800_000)).toBeNull();
    expect(formatPriceDropVi(5_820_000, 5_800_000)).toBeNull();
    expect(formatPriceDropVi(undefined, 5_800_000)).toBeNull();
  });
});
