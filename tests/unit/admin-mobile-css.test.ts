import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Bug 11: admin mobile CSS rules (<=640px)', () => {
  const css = readFileSync(resolve('src/styles/admin.css'), 'utf8');

  it('defines horizontal scroll wrappers with touch scrolling and scroll hint', () => {
    expect(css).toContain('.ops-table-wrap');
    expect(css).toContain('overflow-x: auto');
    expect(css).toContain('-webkit-overflow-scrolling: touch');
  });

  it('enforces >=40px tap targets for admin controls and nav overflow cue at <=640px', () => {
    expect(css).toContain('@media (max-width: 640px)');
    expect(css).toContain('.adm-seg-btn');
    expect(css).toContain('.adm-input');
    expect(css).toContain('.crm-col-add');
    expect(css).toContain('.crm-btn-secondary');
    expect(css).toContain('input#adm-block-phone');
    expect(css).toContain('.adm-check-hit');
    expect(css).toContain('.adm-check-inline');
    expect(css).toContain('.adm-block-check');
    expect(css).toContain('.adm-view-btn');
    expect(css).toContain('min-width: 40px');
    expect(css).toContain('min-height: 40px');
    expect(css).toContain('height: auto');
    expect(css).toContain('mask-image: linear-gradient(to right');
  });
});
