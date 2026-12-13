const ENCRYPTED_PREFIX = 'NAUCA_ENC_V1:';
const VERIFIER_PLAINTEXT = 'NAUCA_PROFILE_VERIFIED_V1';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function isEncryptedPayload(raw: string | null): boolean {
  return Boolean(raw && raw.startsWith(ENCRYPTED_PREFIX));
}

export function generateSaltBase64(): string {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return toBase64(salt);
}

export async function deriveProfileKey(password: string, saltBase64: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const saltBytes = fromBase64(saltBase64);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJsonWithKey(data: unknown, key: CryptoKey): Promise<string> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    plaintext
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const combined = new Uint8Array(iv.length + cipherBytes.length);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.length);
  return ENCRYPTED_PREFIX + toBase64(combined);
}

export async function decryptJsonWithKey<T>(payload: string, key: CryptoKey): Promise<T> {
  if (!payload.startsWith(ENCRYPTED_PREFIX)) {
    return JSON.parse(payload) as T;
  }
  const combined = fromBase64(payload.slice(ENCRYPTED_PREFIX.length));
  const iv = combined.slice(0, 12);
  const cipherBytes = combined.slice(12);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    cipherBytes.buffer as ArrayBuffer
  );
  const json = new TextDecoder().decode(plainBuffer);
  return JSON.parse(json) as T;
}

export async function createPasswordVerifier(key: CryptoKey): Promise<string> {
  return encryptJsonWithKey({ magic: VERIFIER_PLAINTEXT }, key);
}

export async function verifyPasswordKey(verifier: string, key: CryptoKey): Promise<boolean> {
  try {
    const res = await decryptJsonWithKey<{ magic?: string }>(verifier, key);
    return res?.magic === VERIFIER_PLAINTEXT;
  } catch {
    return false;
  }
}
