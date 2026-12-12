import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const listingCardSource = readFileSync(
  resolve(process.cwd(), 'src/components/ListingCard.astro'),
  'utf8'
);

describe('T38: ListingCard stand-in badge logic', () => {
  it('bases isStandIn solely on listing.is_demo and never on cover_source', () => {
    expect(listingCardSource).toContain('const isStandIn = Boolean(listing.is_demo);');
    expect(listingCardSource).not.toMatch(/cover_source\s*===\s*['"]admin['"]/);
  });
});
