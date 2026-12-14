import QRCode from 'qrcode';
import { FlashcardSet } from '../types';
import { decodeSetFromSharePayload, encodeSetForShare } from './storage';

const BASE44_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ$%*+-./:';
const QR_ALNUM_RE = /^[0-9A-Z$%*+\-./:]+$/;

export function encodeBase44(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      const val = bytes[i] * 256 + bytes[i + 1];
      const c0 = val % 44;
      const c1 = Math.floor(val / 44) % 44;
      const c2 = Math.floor(val / (44 * 44));
      out += BASE44_ALPHABET[c0] + BASE44_ALPHABET[c1] + BASE44_ALPHABET[c2];
    } else {
      const val = bytes[i];
      const c0 = val % 44;
      const c1 = Math.floor(val / 44);
      out += BASE44_ALPHABET[c0] + BASE44_ALPHABET[c1];
    }
  }
  return out;
}

export function decodeBase44(str: string): Uint8Array {
  const clean = str.trim().toUpperCase();
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 3) {
    if (i + 2 < clean.length) {
      const c0 = BASE44_ALPHABET.indexOf(clean[i]);
      const c1 = BASE44_ALPHABET.indexOf(clean[i + 1]);
      const c2 = BASE44_ALPHABET.indexOf(clean[i + 2]);
      if (c0 < 0 || c1 < 0 || c2 < 0) throw new Error('Invalid Base44 char');
      const val = c0 + c1 * 44 + c2 * 44 * 44;
      if (val > 65535) throw new Error('Invalid Base44 value');
      bytes.push(Math.floor(val / 256), val % 256);
    } else if (i + 1 < clean.length) {
      const c0 = BASE44_ALPHABET.indexOf(clean[i]);
      const c1 = BASE44_ALPHABET.indexOf(clean[i + 1]);
      if (c0 < 0 || c1 < 0) throw new Error('Invalid Base44 char');
      const val = c0 + c1 * 44;
      if (val > 255) throw new Error('Invalid Base44 byte');
      bytes.push(val);
    } else {
      throw new Error('Invalid Base44 length');
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Renders a QR code with exact integer pixel modules, pure #000000 on #FFFFFF,
 * and a 4-module quiet zone so cameras and jsQR never suffer from subpixel scaling.
 */
export function renderCrispQrDataUrl(
  text: string,
  targetSize = 340,
  errorCorrectionLevel: 'L' | 'M' = 'M'
): string {
  const qr = QRCode.create(text, { errorCorrectionLevel });
  const moduleCount = qr.modules.size;
  const margin = 4;
  const totalModules = moduleCount + margin * 2;
  const modulePx = Math.max(4, Math.floor(targetSize / totalModules));
  const canvasSize = totalModules * modulePx;

  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasSize, canvasSize);
  ctx.fillStyle = '#000000';

  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (qr.modules.get(r, c)) {
        ctx.fillRect((c + margin) * modulePx, (r + margin) * modulePx, modulePx, modulePx);
      }
    }
  }

  return canvas.toDataURL('image/png');
}

export interface QrChunkFrame {
  transferId: string;
  index: number;
  total: number;
  data: string;
  encoding?: 'base44' | 'raw';
}

export function buildMultiQrFrames(set: FlashcardSet, chunkSize = 360): string[] {
  const payload = encodeSetForShare(set);
  const transferId = Math.random().toString(36).slice(2, 6);
  const total = Math.max(1, Math.ceil(payload.length / chunkSize));
  const evenSize = Math.ceil(payload.length / total);
  const frames: string[] = [];

  for (let i = 0; i < total; i++) {
    const slice = payload.slice(i * evenSize, (i + 1) * evenSize);
    frames.push(`NQR|${transferId}|${i + 1}/${total}|${slice}`);
  }
  return frames;
}

export function parseQrChunkFrame(raw: string): QrChunkFrame | null {
  if (!raw.startsWith('NQR|')) return null;
  const parts = raw.split('|');
  if (parts.length < 4) return null;
  const transferId = parts[1];
  const [idxStr, totalStr] = parts[2].split('/');
  const index = Number(idxStr);
  const total = Number(totalStr);
  if (!transferId || !Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
    return null;
  }
  const data = parts.slice(3).join('|');
  return { transferId, index, total, data, encoding: 'raw' };
}

export function assembleQrChunks(
  chunks: Map<number, string>,
  total: number
): FlashcardSet | null {
  if (chunks.size < total) return null;
  let full = '';
  for (let i = 1; i <= total; i++) {
    const part = chunks.get(i);
    if (part === undefined) return null;
    full += part;
  }
  return decodeSetFromSharePayload(full);
}

/**
 * Builds evenly-sized QR Alphanumeric frames so every frame stays at the same
 * small QR version (~Version 3, 29x29 modules with ECC M).
 */
export function buildMultiQrTextFrames(
  payload: string,
  maxAlnumChars = 64,
  prefix = 'N4P'
): string[] {
  const transferId = Math.random().toString(36).slice(2, 6).toUpperCase();
  const alreadyAlnum = QR_ALNUM_RE.test(payload);
  const framePrefix = alreadyAlnum && prefix === 'N4P' ? 'N4A' : prefix;
  const encoded = alreadyAlnum
    ? payload
    : encodeBase44(new TextEncoder().encode(payload));

  const total = Math.max(1, Math.ceil(encoded.length / maxAlnumChars));
  const evenLen = Math.ceil(encoded.length / total);
  const frames: string[] = [];

  for (let i = 0; i < total; i++) {
    const slice = encoded.slice(i * evenLen, (i + 1) * evenLen);
    frames.push(`${framePrefix}:${transferId}:${i + 1}/${total}:${slice}`);
  }
  return frames;
}

export function parseMultiQrTextFrame(
  raw: string,
  prefix = 'N4P'
): QrChunkFrame | null {
  if (raw.startsWith('N4A:')) {
    const parts = raw.split(':');
    if (parts.length < 4) return null;
    const transferId = parts[1];
    const [idxStr, totalStr] = parts[2].split('/');
    const index = Number(idxStr);
    const total = Number(totalStr);
    if (!transferId || !Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
      return null;
    }
    const data = parts.slice(3).join(':');
    return { transferId, index, total, data, encoding: 'raw' };
  }

  if (raw.startsWith(`${prefix}:`)) {
    const parts = raw.split(':');
    if (parts.length < 4) return null;
    const transferId = parts[1];
    const [idxStr, totalStr] = parts[2].split('/');
    const index = Number(idxStr);
    const total = Number(totalStr);
    if (!transferId || !Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
      return null;
    }
    const data = parts.slice(3).join(':');
    return { transferId, index, total, data, encoding: 'base44' };
  }

  // Legacy pipe format fallback
  if (raw.startsWith('NQRP|')) {
    const parts = raw.split('|');
    if (parts.length < 4) return null;
    const transferId = parts[1];
    const [idxStr, totalStr] = parts[2].split('/');
    const index = Number(idxStr);
    const total = Number(totalStr);
    if (!transferId || !Number.isInteger(index) || !Number.isInteger(total) || index < 1 || index > total) {
      return null;
    }
    const data = parts.slice(3).join('|');
    return { transferId, index, total, data, encoding: 'raw' };
  }

  return null;
}

export function assembleTextChunks(
  chunks: Map<number, string>,
  total: number,
  encoding: 'base44' | 'raw' = 'base44'
): string | null {
  if (chunks.size < total) return null;
  let full = '';
  for (let i = 1; i <= total; i++) {
    const part = chunks.get(i);
    if (part === undefined) return null;
    full += part;
  }
  if (encoding === 'base44') {
    try {
      const bytes = decodeBase44(full);
      return new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }
  return full;
}
