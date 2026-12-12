import { describe, expect, it } from 'vitest';
import {
  buildMediaImgProps,
  deriveMediaVariantKeys,
  getMediaKeyFallback,
  guessMediaContentType,
  isValidPublicMediaKey,
} from '@/lib/media';

describe('media key guard', () => {
  it('accepts valid public listing media keys', () => {
    expect(isValidPublicMediaKey('l/lst_demo_01/pho_demo_01.webp')).toBe(true);
    expect(isValidPublicMediaKey('l/lst_demo_01/pho_demo_01-960.webp')).toBe(true);
    expect(isValidPublicMediaKey('l/01ABC/01DEF-480.webp')).toBe(true);
  });

  it('rejects empty, traversal, and private verification doc keys', () => {
    expect(isValidPublicMediaKey('')).toBe(false);
    expect(isValidPublicMediaKey(undefined)).toBe(false);
    expect(isValidPublicMediaKey('../secret.webp')).toBe(false);
    expect(isValidPublicMediaKey('l/lst_demo_01/../../etc/passwd')).toBe(false);
    expect(isValidPublicMediaKey('l/%2e%2e/secret.webp')).toBe(false);
    expect(isValidPublicMediaKey('/l/lst_demo_01/pho_demo_01.webp')).toBe(false);
    expect(isValidPublicMediaKey('private/v/usr_1/doc_1.webp')).toBe(false);
    expect(isValidPublicMediaKey('PRIVATE/v/usr_1/doc_1.webp')).toBe(false);
    expect(isValidPublicMediaKey('private')).toBe(false);
  });
});

describe('media size fallback & content type', () => {
  it('derives unsuffixed fallback for 480/960/1600 keys', () => {
    expect(getMediaKeyFallback('l/lst_demo_01/pho_demo_01-480.webp')).toBe(
      'l/lst_demo_01/pho_demo_01.webp'
    );
    expect(getMediaKeyFallback('l/lst_demo_01/pho_demo_01-960.webp')).toBe(
      'l/lst_demo_01/pho_demo_01.webp'
    );
    expect(getMediaKeyFallback('l/lst_demo_01/pho_demo_01-1600.webp')).toBe(
      'l/lst_demo_01/pho_demo_01.webp'
    );
    expect(getMediaKeyFallback('l/lst_demo_01/pho_demo_01.webp')).toBeNull();
    expect(getMediaKeyFallback('l/lst_demo_01/pho_demo_01-720.webp')).toBeNull();
  });

  it('guesses content types accurately', () => {
    expect(guessMediaContentType('a.webp')).toBe('image/webp');
    expect(guessMediaContentType('a.mp4')).toBe('video/mp4');
    expect(guessMediaContentType('a.jpg')).toBe('image/jpeg');
  });
});

describe('srcset variant derivation', () => {
  it('handles unsuffixed demo keys', () => {
    expect(deriveMediaVariantKeys('l/lst_demo_01/pho_demo_01.webp')).toEqual({
      w480: 'l/lst_demo_01/pho_demo_01-480.webp',
      w960: 'l/lst_demo_01/pho_demo_01-960.webp',
      w1600: 'l/lst_demo_01/pho_demo_01-1600.webp',
    });
  });

  it('handles already-sized keys', () => {
    expect(deriveMediaVariantKeys('l/lst_01/pho_01-960.webp')).toEqual({
      w480: 'l/lst_01/pho_01-480.webp',
      w960: 'l/lst_01/pho_01-960.webp',
      w1600: 'l/lst_01/pho_01-1600.webp',
    });
  });

  it('handles suffix-less r2_key_base', () => {
    expect(deriveMediaVariantKeys('l/lst_01/pho_01')).toEqual({
      w480: 'l/lst_01/pho_01-480.webp',
      w960: 'l/lst_01/pho_01-960.webp',
      w1600: 'l/lst_01/pho_01-1600.webp',
    });
  });

  it('builds priority and lazy img props', () => {
    const lcp = buildMediaImgProps({
      r2KeyBase: 'l/lst_demo_01/pho_demo_01.webp',
      width: 1152,
      height: 864,
      priority: true,
    });
    expect(lcp.src).toBe('/media/l/lst_demo_01/pho_demo_01-960.webp');
    expect(lcp.srcset).toContain('480w');
    expect(lcp.srcset).toContain('960w');
    expect(lcp.srcset).toContain('1600w');
    expect(lcp.loading).toBe('eager');
    expect(lcp.fetchpriority).toBe('high');

    const lazy = buildMediaImgProps({
      r2KeyBase: 'l/lst_demo_01/pho_demo_01.webp',
      width: 800,
      height: 600,
      priority: false,
    });
    expect(lazy.loading).toBe('lazy');
    expect(lazy.fetchpriority).toBeUndefined();
  });
});
