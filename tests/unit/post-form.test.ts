import { describe, expect, it } from 'vitest';
import {
  formatIsoDateToVn,
  formatUnixToIsoDate,
  mapRoomTypeChoiceToDb,
  parseIsoDateToUnix,
  parsePostStep,
  resolveRoomTypeChoice,
  step1AutosaveSchema,
  step1StrictSchema,
} from '@/lib/post-form';

describe('post-form helpers and schemas (T16)', () => {
  it('parses valid step numbers 1..5 and rejects others', () => {
    expect(parsePostStep('1')).toBe(1);
    expect(parsePostStep('5')).toBe(5);
    expect(parsePostStep('0')).toBeNull();
    expect(parsePostStep('6')).toBeNull();
    expect(parsePostStep('abc')).toBeNull();
    expect(parsePostStep(undefined)).toBeNull();
  });

  it('maps room type choices to DB type and amenities', () => {
    const loft = mapRoomTypeChoiceToDb('phong-co-gac', ['may_lanh', 'invalid_code']);
    expect(loft.dbType).toBe('phong-tro');
    expect(loft.amenities).toEqual(['may_lanh', 'gac_lung']);

    const studio = mapRoomTypeChoiceToDb('chung-cu-mini', ['wc_rieng']);
    expect(studio.dbType).toBe('chung-cu-mini');
    expect(studio.amenities).toEqual(['wc_rieng']);

    expect(resolveRoomTypeChoice('phong-tro', ['gac_lung'])).toBe('phong-co-gac');
    expect(resolveRoomTypeChoice('phong-tro', ['may_lanh'])).toBe('phong-tro');
    expect(resolveRoomTypeChoice('chung-cu-mini', [])).toBe('chung-cu-mini');
  });

  it('formats and parses ISO dates to/from unix seconds and VN format', () => {
    const unix = parseIsoDateToUnix('2026-12-05');
    expect(unix).toBe(Math.floor(Date.UTC(2026, 11, 5) / 1000));
    expect(formatUnixToIsoDate(unix)).toBe('2026-12-05');
    expect(formatIsoDateToVn('2026-12-05')).toBe('05/12/2026');
    expect(parseIsoDateToUnix('2026-02-30')).toBeNull();
    expect(parseIsoDateToUnix('invalid')).toBeNull();
  });

  it('validates strict Step 1 schema with Vietnamese error messages', () => {
    const valid = step1StrictSchema.safeParse({
      room_type: 'phong-co-gac',
      title: 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech',
      area_m2: '22',
      max_occupants: '2',
      furniture: 'basic',
      amenities: ['may_lanh', 'wc_rieng'],
      description: 'Giờ giấc tự do',
      available_from: '2026-12-05',
    });
    expect(valid.success).toBe(true);

    const invalid = step1StrictSchema.safeParse({
      room_type: 'phong-tro',
      title: 'Ngắn',
      area_m2: '2',
      max_occupants: '0',
      furniture: 'basic',
      amenities: [],
      description: '',
      available_from: 'not-a-date',
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const messages = invalid.error.issues.map((i) => i.message);
      expect(messages).toContain('Tiêu đề cần ít nhất 10 ký tự.');
      expect(messages).toContain('Diện tích tối thiểu 5 m².');
      expect(messages).toContain('Số người ở tối đa tối thiểu 1 người.');
      expect(messages).toContain('Ngày còn trống không hợp lệ.');
    }
  });

  it('allows partial payloads in autosave schema', () => {
    const partial = step1AutosaveSchema.safeParse({
      title: 'Phòng mới',
      area_m2: '',
      amenities: ['may_lanh'],
    });
    expect(partial.success).toBe(true);

    const tooLong = step1AutosaveSchema.safeParse({
      title: 'a'.repeat(71),
    });
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) {
      expect(tooLong.error.issues[0]?.message).toBe('Tiêu đề tối đa 70 ký tự.');
    }
  });
});
