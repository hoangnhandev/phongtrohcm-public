import { describe, expect, it } from 'vitest';
import { getInitials, validateProfileUpdateInput } from '@/lib/account';

describe('account helpers (T22)', () => {
  describe('getInitials', () => {
    it('extracts first two word initials in uppercase', () => {
      expect(getInitials('Minh Trung Royalhomesg')).toBe('MT');
      expect(getInitials('Nhân Hoàng')).toBe('NH');
    });

    it('uses first two letters for single-word names', () => {
      expect(getInitials('Nhân')).toBe('NH');
    });

    it('falls back to CN for empty or whitespace names', () => {
      expect(getInitials('')).toBe('CN');
      expect(getInitials('   ')).toBe('CN');
      expect(getInitials(null)).toBe('CN');
    });
  });

  describe('validateProfileUpdateInput', () => {
    it('accepts valid display_name, VN zalo_phone, and bio', () => {
      const res = validateProfileUpdateInput({
        display_name: '  Minh Trung Royalhomesg  ',
        zalo_phone: '0976 701 703',
        bio: '  Quản lý phòng trọ Bình Thạnh  ',
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data).toEqual({
          display_name: 'Minh Trung Royalhomesg',
          zalo_phone: '+84976701703',
          bio: 'Quản lý phòng trọ Bình Thạnh',
        });
      }
    });

    it('allows empty optional zalo_phone and bio', () => {
      const res = validateProfileUpdateInput({
        display_name: 'Chủ nhà A',
        zalo_phone: '',
        bio: '',
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data).toEqual({
          display_name: 'Chủ nhà A',
          zalo_phone: null,
          bio: null,
        });
      }
    });

    it('rejects too-short display_name with Vietnamese message', () => {
      const res = validateProfileUpdateInput({ display_name: 'A' });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('ít nhất 2 ký tự');
      }
    });

    it('rejects invalid VN zalo_phone', () => {
      const res = validateProfileUpdateInput({
        display_name: 'Chủ nhà A',
        zalo_phone: '12345',
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('Số Zalo không hợp lệ');
      }
    });
  });
});
