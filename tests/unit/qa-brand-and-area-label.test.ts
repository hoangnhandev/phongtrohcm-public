import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatAreaOptionLabel } from '@/lib/geo-location';

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

describe('Bug 9: all /brand/ asset references in src/ exist in public/brand/', () => {
  it('has no broken /brand/*.svg or /brand/*.png references', () => {
    const srcFiles = walkFiles(resolve('src'));
    const brandRefRe = /\/brand\/([a-zA-Z0-9._-]+\.(?:svg|png))/g;
    const missing: string[] = [];

    for (const file of srcFiles) {
      const content = readFileSync(file, 'utf8');
      for (const match of content.matchAll(brandRefRe)) {
        const filename = match[1]!;
        const diskPath = resolve('public', 'brand', filename);
        if (!existsSync(diskPath)) {
          missing.push(`${file}: /brand/${filename}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});

describe('Bug 10: formatAreaOptionLabel formats numeric and named HCMC districts cleanly', () => {
  it('prefixes purely numeric district names with Quận and preserves existing prefixes', () => {
    expect(formatAreaOptionLabel('1')).toBe('Quận 1');
    expect(formatAreaOptionLabel('10')).toBe('Quận 10');
    expect(formatAreaOptionLabel('Quận 1')).toBe('Quận 1');
    expect(formatAreaOptionLabel('Huyện Bình Chánh')).toBe('Huyện Bình Chánh');
    expect(formatAreaOptionLabel('TP. Thủ Đức')).toBe('TP. Thủ Đức');
    expect(formatAreaOptionLabel('Thành phố Thủ Đức')).toBe('Thành phố Thủ Đức');
    expect(formatAreaOptionLabel('Gò Vấp')).toBe('Gò Vấp');
  });
});
