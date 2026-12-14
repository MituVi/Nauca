import { FlashcardSet } from '../types';
import { decodeSetFromSharePayload, encodeSetForShare } from './storage';

export interface QrChunkFrame {
  transferId: string;
  index: number;
  total: number;
  data: string;
}

export function buildMultiQrFrames(set: FlashcardSet, chunkSize = 360): string[] {
  const payload = encodeSetForShare(set);
  const transferId = Math.random().toString(36).slice(2, 6);
  const total = Math.max(1, Math.ceil(payload.length / chunkSize));
  const frames: string[] = [];

  for (let i = 0; i < total; i++) {
    const slice = payload.slice(i * chunkSize, (i + 1) * chunkSize);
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
  return { transferId, index, total, data };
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

export function buildMultiQrTextFrames(
  payload: string,
  chunkSize = 110,
  prefix = 'NQRP'
): string[] {
  const transferId = Math.random().toString(36).slice(2, 6);
  const total = Math.max(1, Math.ceil(payload.length / chunkSize));
  const frames: string[] = [];

  for (let i = 0; i < total; i++) {
    const slice = payload.slice(i * chunkSize, (i + 1) * chunkSize);
    frames.push(`${prefix}|${transferId}|${i + 1}/${total}|${slice}`);
  }
  return frames;
}

export function parseMultiQrTextFrame(
  raw: string,
  prefix = 'NQRP'
): QrChunkFrame | null {
  if (!raw.startsWith(`${prefix}|`)) return null;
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
  return { transferId, index, total, data };
}

export function assembleTextChunks(
  chunks: Map<number, string>,
  total: number
): string | null {
  if (chunks.size < total) return null;
  let full = '';
  for (let i = 1; i <= total; i++) {
    const part = chunks.get(i);
    if (part === undefined) return null;
    full += part;
  }
  return full;
}
