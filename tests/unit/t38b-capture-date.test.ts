import { describe, expect, it } from 'vitest';
import { formatCaptureDate, formatPhotoDateLabel } from '@/lib/home-helpers';

describe('T38b: formatCaptureDate & formatPhotoDateLabel', () => {
  it('normalizes unix seconds (< 1e11) and milliseconds to the same DD/MM/YYYY without 1970', () => {
    const sec = 1796800000;
    const ms = sec * 1000;
    const fromSec = formatCaptureDate(sec);
    const fromMs = formatCaptureDate(ms);
    expect(fromSec).toBeTruthy();
    expect(fromSec).not.toContain('1970');
    expect(fromSec).toBe(fromMs);
  });

  it('uses Cập nhật for admin source and Chụp for exif/manual sources', () => {
    expect(formatPhotoDateLabel('admin', '09/12/2026', false)).toBe('Cập nhật ngày 09/12/2026');
    expect(formatPhotoDateLabel('admin', '09/12/2026', true)).toBe('Cập nhật 09/12/2026');
    expect(formatPhotoDateLabel('exif', '09/12/2026', false)).toBe('Chụp ngày 09/12/2026');
    expect(formatPhotoDateLabel('manual', '09/12/2026', true)).toBe('Chụp 09/12/2026');
  });
});
