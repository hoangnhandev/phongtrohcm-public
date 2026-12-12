import { describe, expect, it } from 'vitest';
import { getIctDateString, getVietnamBookingDateOptions } from '@/lib/booking';
import { buildMediaImgProps } from '@/lib/media';
import { formatUnixToIsoDate } from '@/lib/post-form';

describe('Round-2 fixes: Asia/Ho_Chi_Minh (UTC+7) date helpers', () => {
  it('computes VN calendar day during 00:00-06:59 UTC+7 midnight window', () => {
    // 2026-12-02T17:25:00Z === 2026-12-03 00:25:00 Asia/Ho_Chi_Minh
    const utcMs = Date.parse('2026-12-02T17:25:00Z');
    const utcSec = Math.floor(utcMs / 1000);

    expect(getIctDateString(utcMs)).toBe('2026-12-03');
    expect(formatUnixToIsoDate(utcSec)).toBe('2026-12-03');
    expect(formatUnixToIsoDate(null, utcMs)).toBe('2026-12-03');

    const options = getVietnamBookingDateOptions(utcMs, 5);
    expect(options).toHaveLength(5);
    expect(options[0]).toMatchObject({
      ymd: '2026-12-03',
      dmy: '03/12',
      shortLabel: 'Hôm nay',
      isToday: true,
    });
    expect(options[1]).toMatchObject({
      ymd: '2026-12-04',
      dmy: '04/12',
      isToday: false,
    });
  });

  it('keeps same day at 23:59 UTC+7 before midnight rollover', () => {
    // 2026-12-02T16:59:00Z === 2026-12-02 23:59:00 Asia/Ho_Chi_Minh
    const utcMs = Date.parse('2026-12-02T16:59:00Z');
    expect(getIctDateString(utcMs)).toBe('2026-12-02');
    expect(formatUnixToIsoDate(Math.floor(utcMs / 1000))).toBe('2026-12-02');
  });
});

describe('Round-2 fixes: portrait image srcset width descriptors', () => {
  it('computes proportional width descriptors for portrait images so Chrome picks -1600 on 636px cards', () => {
    const props = buildMediaImgProps({
      r2KeyBase: 'demo/pho_demo_03',
      width: 571,
      height: 864,
    });

    expect(props.src).toBe('/media/demo/pho_demo_03-1600.webp');
    expect(props.srcset).toContain('/media/demo/pho_demo_03-480.webp 317w');
    expect(props.srcset).toContain('/media/demo/pho_demo_03-960.webp 634w');
    expect(props.srcset).toContain('/media/demo/pho_demo_03-1600.webp 1057w');
  });

  it('preserves 480w/960w/1600w descriptors for landscape images', () => {
    const props = buildMediaImgProps({
      r2KeyBase: 'demo/pho_demo_01',
      width: 1200,
      height: 900,
    });

    expect(props.src).toBe('/media/demo/pho_demo_01-960.webp');
    expect(props.srcset).toBe(
      '/media/demo/pho_demo_01-480.webp 480w, /media/demo/pho_demo_01-960.webp 960w, /media/demo/pho_demo_01-1600.webp 1600w'
    );
  });
});
