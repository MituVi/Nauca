import { describe, expect, it } from 'vitest';
import {
  buildP2pJoinUrl,
  extractP2pCode,
  generateP2pCode,
  isLocalhostUrl,
  normalizeP2pCode,
} from './peerLink';

describe('peerLink helpers', () => {
  it('generates valid 6-char codes using unambiguous alphabet', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateP2pCode();
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
      expect(normalizeP2pCode(code)).toBe(code);
    }
  });

  it('normalizes codes with spaces/dashes/lowercase and rejects invalid ones', () => {
    expect(normalizeP2pCode(' k7m-9p2 ')).toBe('K7M9P2');
    expect(normalizeP2pCode('k7m9p2')).toBe('K7M9P2');
    expect(normalizeP2pCode('000000')).toBeNull(); // 0 is excluded
    expect(normalizeP2pCode('K7M9P')).toBeNull();
    expect(normalizeP2pCode('K7M9P2X')).toBeNull();
  });

  it('extracts P2P code from URLs and raw codes', () => {
    expect(extractP2pCode('https://example.github.io/Quizy/?p2p=K7M9P2')).toBe('K7M9P2');
    expect(extractP2pCode('http://192.168.1.15:5173/?p2p=k7m9p2')).toBe('K7M9P2');
    expect(extractP2pCode('k7m 9p2')).toBe('K7M9P2');
    expect(extractP2pCode('https://example.com/#share=abc')).toBeNull();
  });

  it('builds join URLs cleanly', () => {
    expect(buildP2pJoinUrl('https://user.github.io/Quizy/', 'K7M9P2')).toBe(
      'https://user.github.io/Quizy/?p2p=K7M9P2'
    );
    expect(buildP2pJoinUrl('http://192.168.1.15:5173', 'K7M9P2')).toBe(
      'http://192.168.1.15:5173/?p2p=K7M9P2'
    );
  });

  it('detects localhost URLs', () => {
    expect(isLocalhostUrl('http://localhost:5173/')).toBe(true);
    expect(isLocalhostUrl('http://127.0.0.1:5173/')).toBe(true);
    expect(isLocalhostUrl('http://192.168.1.15:5173/')).toBe(false);
    expect(isLocalhostUrl('https://user.github.io/Quizy/')).toBe(false);
  });
});
