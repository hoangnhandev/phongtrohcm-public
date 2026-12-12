import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { AREAS_SEED } from '../../src/db/data/geo-areas';
import { SCHOOLS_SEED } from '../../src/db/data/geo-schools';
import { toCanonicalAreaSlug } from '../../src/lib/collections';

const ROOT = process.cwd();
const MAX_OG_BYTES = 300 * 1024;

describe('OG images', () => {
  it('default OG image exists, is 1200x630 PNG, and under 300 KB', async () => {
    const file = resolve(ROOT, 'public/brand/og-default.png');
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThanOrEqual(MAX_OG_BYTES);
    const meta = await sharp(file).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
  });

  it('all area and school OG images exist, are 1200x630 PNG, and under 300 KB', async () => {
    const expectedFiles = [
      ...AREAS_SEED.map((a) => resolve(ROOT, 'public/og', `${toCanonicalAreaSlug(a.slug)}.png`)),
      ...SCHOOLS_SEED.map((s) => resolve(ROOT, 'public/og', `gan-${s.slug}.png`)),
    ];

    expect(expectedFiles).toHaveLength(54);

    for (const file of expectedFiles) {
      expect(existsSync(file), `missing ${file}`).toBe(true);
      expect(statSync(file).size, `${file} exceeds 300 KB`).toBeLessThanOrEqual(MAX_OG_BYTES);
      const meta = await sharp(file).metadata();
      expect(meta.format).toBe('png');
      expect(meta.width).toBe(1200);
      expect(meta.height).toBe(630);
    }
  });
});
