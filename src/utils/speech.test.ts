import { describe, expect, it } from 'vitest';
import { selectBestVoice } from './speech';

describe('selectBestVoice', () => {
  it('prefers Natural / Online / Google voices over legacy local voices', () => {
    const voices = [
      { name: 'Microsoft Paulina - Polish (Poland)', lang: 'pl-PL', localService: true },
      { name: 'Google polski', lang: 'pl-PL', localService: false },
      { name: 'Microsoft Zofia Online (Natural) - Polish (Poland)', lang: 'pl-PL', localService: false },
    ];
    expect(selectBestVoice(voices, 'pl-PL')?.name).toBe(
      'Microsoft Zofia Online (Natural) - Polish (Poland)'
    );
  });

  it('prefers Google voice over legacy local voice when Natural is absent', () => {
    const voices = [
      { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true },
      { name: 'Google US English', lang: 'en-US', localService: false },
    ];
    expect(selectBestVoice(voices, 'en-US')?.name).toBe('Google US English');
  });

  it('falls back to base language match when exact region is missing', () => {
    const voices = [
      { name: 'Microsoft Paulina - Polish (Poland)', lang: 'pl-PL', localService: true },
      { name: 'Microsoft Hazel - English (Great Britain)', lang: 'en-GB', localService: true },
    ];
    expect(selectBestVoice(voices, 'en-US')?.name).toBe(
      'Microsoft Hazel - English (Great Britain)'
    );
  });

  it('returns undefined when no voice matches the language', () => {
    const voices = [
      { name: 'Microsoft Paulina - Polish (Poland)', lang: 'pl-PL', localService: true },
    ];
    expect(selectBestVoice(voices, 'ja-JP')).toBeUndefined();
  });
});
