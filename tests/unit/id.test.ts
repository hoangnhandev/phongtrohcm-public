import { describe, expect, it } from 'vitest';
import { newId, newPublicId } from '@/lib/id';

describe('id utils', () => {
  it('generates valid 26-char ULIDs', () => {
    const a = newId();
    const b = newId();
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(b).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a).not.toBe(b);
  });

  it('generates 6-char Crockford base32 public IDs', () => {
    for (let i = 0; i < 20; i++) {
      const pid = newPublicId();
      expect(pid).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    }
  });
});
