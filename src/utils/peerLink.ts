/**
 * One-scan P2P transfer built on PeerJS.
 *
 * The device that SHOWS the QR code ("host", usually the computer) registers a
 * short peer ID on the public PeerJS signalling broker. The device that SCANS
 * ("guest", usually the phone) connects to that ID. Signalling (SDP/ICE) goes
 * through the broker automatically, so only ONE scan is ever needed. The data
 * itself travels over an encrypted WebRTC data channel (direct when possible,
 * via TURN relay when the network blocks direct connections).
 */
import { Peer } from 'peerjs';
import type { DataConnection, PeerError, PeerErrorType } from 'peerjs';
import { FlashcardSet } from '../types';
import { NaucaSyncBundle } from './sync';

export type P2pKind = 'set' | 'sync' | 'receive-set';

export type P2pErrorCode =
  | 'not-found' // host code unknown / host closed the window
  | 'timeout'
  | 'network' // cannot reach signalling server (offline?)
  | 'webrtc' // WebRTC connection failed (firewall / NAT)
  | 'unsupported'
  | 'invalid-data'
  | 'unknown';

const PEER_PREFIX = 'nauca-v1-';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CHUNK_SIZE = 16 * 1024;
const PROTOCOL_VERSION = 1;

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
    // Public PeerJS TURN relay (fallback when a direct path is impossible)
    {
      urls: [
        'turn:eu-0.turn.peerjs.com:3478',
        'turn:us-0.turn.peerjs.com:3478',
      ],
      username: 'peerjs',
      credential: 'peerjsp',
    },
  ],
};

// ---------------------------------------------------------------------------
// Codes & URLs
// ---------------------------------------------------------------------------

export function generateP2pCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeP2pCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]/g, '');
  if (cleaned.length !== CODE_LENGTH) return null;
  for (const ch of cleaned) {
    if (!CODE_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

/** Extract a P2P code from a scanned URL (`?p2p=CODE`) or a bare 6-char code. */
export function extractP2pCode(raw: string): string | null {
  const trimmed = raw.trim();
  const paramMatch = trimmed.match(/[?&#]p2p=([A-Za-z0-9-]{4,12})/);
  if (paramMatch) return normalizeP2pCode(paramMatch[1]);
  return normalizeP2pCode(trimmed);
}

function peerIdForCode(code: string): string {
  return `${PEER_PREFIX}${code}`;
}

/** Base URL of the running app (origin + path without the file name). */
export function currentAppBaseUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  const path = window.location.pathname.replace(/[^/]*$/, '');
  return `${window.location.origin}${path}`;
}

export function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url);
}

/**
 * When the app runs on localhost (dev server), a phone cannot open
 * `localhost`. Ask the dev server for the LAN IP and rewrite the base URL.
 */
export async function resolveShareableBaseUrl(): Promise<string> {
  const base = currentAppBaseUrl();
  if (!isLocalhostUrl(base)) return base;
  try {
    const resp = await fetch('/api/network-info');
    if (!resp.ok) return base;
    const info = (await resp.json()) as { origin?: string | null };
    if (!info?.origin) return base;
    const path = window.location.pathname.replace(/[^/]*$/, '');
    return `${info.origin}${path}`;
  } catch {
    return base;
  }
}

export function buildP2pJoinUrl(baseUrl: string, code: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}?p2p=${code}`;
}

export function isP2pSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function';
}

// ---------------------------------------------------------------------------
// Wire protocol (string messages over a reliable, ordered data channel)
//   H{json}  hello   { v, kind }
//   B{json}  begin   { size }
//   D<text>  data chunk
//   E        end of payload
//   K        ack (payload received & processed)
// ---------------------------------------------------------------------------

interface HelloMsg {
  v: number;
  kind: P2pKind;
}

function mapPeerError(type: PeerErrorType | string | undefined): P2pErrorCode {
  switch (type) {
    case 'peer-unavailable':
      return 'not-found';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'network';
    case 'webrtc':
    case 'negotiation-failed':
      return 'webrtc';
    case 'browser-incompatible':
      return 'unsupported';
    default:
      return 'unknown';
  }
}

async function waitForBufferDrain(conn: DataConnection): Promise<void> {
  const dc = conn.dataChannel as RTCDataChannel | undefined;
  if (!dc) return;
  const limit = 1024 * 1024;
  if (dc.bufferedAmount < limit) return;
  await new Promise<void>((resolve) => {
    const prev = dc.bufferedAmountLowThreshold;
    dc.bufferedAmountLowThreshold = limit / 4;
    const done = () => {
      dc.removeEventListener('bufferedamountlow', done);
      dc.bufferedAmountLowThreshold = prev;
      window.clearInterval(poll);
      resolve();
    };
    // Poll as a safety net – some browsers are unreliable with the event
    const poll = window.setInterval(() => {
      if (dc.readyState !== 'open' || dc.bufferedAmount < limit / 4) done();
    }, 50);
    dc.addEventListener('bufferedamountlow', done);
  });
}

async function sendPayload(
  conn: DataConnection,
  payload: string,
  onProgress?: (ratio: number) => void
): Promise<void> {
  conn.send(`B${JSON.stringify({ size: payload.length })}`);
  for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
    await waitForBufferDrain(conn);
    if (!conn.open) throw new Error('Connection closed');
    conn.send(`D${payload.slice(i, i + CHUNK_SIZE)}`);
    onProgress?.(Math.min(1, (i + CHUNK_SIZE) / payload.length));
  }
  conn.send('E');
}

interface Receiver {
  onMessage: (raw: unknown) => void;
}

function createReceiver(handlers: {
  onHello?: (hello: HelloMsg) => void;
  onPayload?: (payload: string) => void;
  onAck?: () => void;
  onProgress?: (ratio: number) => void;
  onInvalid: () => void;
}): Receiver {
  let parts: string[] = [];
  let received = 0;
  let expected = 0;
  return {
    onMessage: (raw: unknown) => {
      if (typeof raw !== 'string' || raw.length === 0) return;
      const tag = raw[0];
      const body = raw.slice(1);
      try {
        if (tag === 'H') {
          const hello = JSON.parse(body) as HelloMsg;
          if (hello.kind !== 'set' && hello.kind !== 'sync' && hello.kind !== 'receive-set') {
            handlers.onInvalid();
            return;
          }
          handlers.onHello?.(hello);
        } else if (tag === 'B') {
          const meta = JSON.parse(body) as { size?: number };
          parts = [];
          received = 0;
          expected = Number(meta.size) || 0;
          handlers.onProgress?.(0);
        } else if (tag === 'D') {
          parts.push(body);
          received += body.length;
          if (expected > 0) handlers.onProgress?.(Math.min(1, received / expected));
        } else if (tag === 'E') {
          const payload = parts.join('');
          parts = [];
          handlers.onPayload?.(payload);
        } else if (tag === 'K') {
          handlers.onAck?.();
        }
      } catch {
        handlers.onInvalid();
      }
    },
  };
}

function parseSetPayload(payload: string): FlashcardSet | null {
  try {
    const parsed = JSON.parse(payload) as FlashcardSet;
    if (!parsed || typeof parsed.title !== 'string' || !Array.isArray(parsed.cards)) return null;
    const now = Date.now();
    return {
      ...parsed,
      id: `p2p-${now}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
      updatedAt: now,
    };
  } catch {
    return null;
  }
}

function parseSyncPayload(payload: string): NaucaSyncBundle | null {
  try {
    const parsed = JSON.parse(payload) as NaucaSyncBundle;
    if (parsed && parsed.format === 'nauca-sync-v1' && Array.isArray(parsed.sets)) return parsed;
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// HOST (shows the QR code)
// ---------------------------------------------------------------------------

export type P2pHostStatus =
  | { state: 'starting' }
  | { state: 'ready' }
  | { state: 'connecting' }
  | { state: 'transferring'; progress: number }
  | { state: 'done'; count: number }
  | { state: 'error'; code: P2pErrorCode };

export interface P2pHostOptions {
  kind: P2pKind;
  /** Called lazily for every connecting guest so the data is always fresh. */
  getPayload?: () => FlashcardSet | NaucaSyncBundle;
  onStatus: (status: P2pHostStatus) => void;
  onCode: (code: string) => void;
  /** Sync only: bundle received from the guest. */
  onRemoteBundle?: (bundle: NaucaSyncBundle) => void;
  /** Receive-set only: set received from the guest. */
  onRemoteSet?: (set: FlashcardSet) => void;
}

export interface P2pHostSession {
  close: () => void;
}

export function startP2pHost(opts: P2pHostOptions): P2pHostSession {
  let closed = false;
  let peer: Peer | null = null;
  let attempts = 0;
  let completed = 0;
  let activeTransfers = 0;
  const connections = new Set<DataConnection>();

  if (!isP2pSupported()) {
    opts.onStatus({ state: 'error', code: 'unsupported' });
    return { close: () => {} };
  }

  const emit = (s: P2pHostStatus) => {
    if (!closed) opts.onStatus(s);
  };

  const handleConnection = (conn: DataConnection) => {
    connections.add(conn);
    let finished = false;
    let payloadSent = opts.kind === 'receive-set';
    let remoteReceived = opts.kind === 'set';
    let ackReceived = opts.kind === 'receive-set';

    const tryFinish = () => {
      if (finished || !payloadSent || !remoteReceived || !ackReceived) return;
      finished = true;
      activeTransfers = Math.max(0, activeTransfers - 1);
      completed += 1;
      emit({ state: 'done', count: completed });
      // Give the last message time to flush before closing.
      window.setTimeout(() => conn.close(), 1500);
    };

    const fail = (code: P2pErrorCode) => {
      if (finished) return;
      finished = true;
      activeTransfers = Math.max(0, activeTransfers - 1);
      try {
        conn.close();
      } catch {
        // ignore
      }
      // Host keeps listening; just report the problem if nothing succeeded yet.
      if (completed === 0) emit({ state: 'error', code });
      else emit({ state: 'done', count: completed });
    };

    const receiver = createReceiver({
      onPayload: (payload) => {
        if (opts.kind === 'sync') {
          const bundle = parseSyncPayload(payload);
          if (!bundle) {
            fail('invalid-data');
            return;
          }
          opts.onRemoteBundle?.(bundle);
          remoteReceived = true;
          conn.send('K');
          tryFinish();
        } else if (opts.kind === 'receive-set') {
          const set = parseSetPayload(payload);
          if (!set) {
            fail('invalid-data');
            return;
          }
          opts.onRemoteSet?.(set);
          remoteReceived = true;
          conn.send('K');
          tryFinish();
        }
      },
      onAck: () => {
        ackReceived = true;
        tryFinish();
      },
      onProgress: (p) => emit({ state: 'transferring', progress: p }),
      onInvalid: () => fail('invalid-data'),
    });

    emit({ state: 'connecting' });
    const openTimeout = window.setTimeout(() => {
      if (!conn.open) fail('webrtc');
    }, 30000);

    conn.on('open', async () => {
      window.clearTimeout(openTimeout);
      activeTransfers += 1;
      emit({ state: 'transferring', progress: 0 });
      try {
        conn.send(`H${JSON.stringify({ v: PROTOCOL_VERSION, kind: opts.kind } satisfies HelloMsg)}`);
        if (opts.kind !== 'receive-set' && opts.getPayload) {
          await sendPayload(conn, JSON.stringify(opts.getPayload()), (p) =>
            emit({ state: 'transferring', progress: p })
          );
          payloadSent = true;
          tryFinish();
        }
      } catch {
        fail('webrtc');
      }
    });
    conn.on('data', (data) => receiver.onMessage(data));
    conn.on('error', () => fail('webrtc'));
    conn.on('iceStateChanged', (state) => {
      if (state === 'failed') fail('webrtc');
    });
    conn.on('close', () => {
      window.clearTimeout(openTimeout);
      connections.delete(conn);
      if (!finished) fail('webrtc');
    });
  };

  const createPeer = () => {
    if (closed) return;
    attempts += 1;
    const code = generateP2pCode();
    emit({ state: 'starting' });
    const p = new Peer(peerIdForCode(code), { config: ICE_CONFIG, debug: 1 });
    peer = p;

    p.on('open', () => {
      if (closed) return;
      opts.onCode(code);
      emit({ state: 'ready' });
    });
    p.on('connection', (conn) => {
      if (!closed) handleConnection(conn);
    });
    p.on('disconnected', () => {
      // Lost the signalling socket – reconnect so new guests can still find us.
      if (!closed && !p.destroyed) {
        window.setTimeout(() => {
          if (!closed && !p.destroyed && p.disconnected) p.reconnect();
        }, 1000);
      }
    });
    p.on('error', (err: PeerError<string>) => {
      if (closed) return;
      if (err.type === 'unavailable-id' && attempts < 5) {
        p.destroy();
        createPeer();
        return;
      }
      // Errors during an ongoing transfer are handled per-connection.
      if (activeTransfers > 0 || completed > 0) return;
      emit({ state: 'error', code: mapPeerError(err.type) });
    });
  };

  createPeer();

  return {
    close: () => {
      closed = true;
      connections.forEach((c) => {
        try {
          c.close();
        } catch {
          // ignore
        }
      });
      connections.clear();
      try {
        peer?.destroy();
      } catch {
        // ignore
      }
    },
  };
}

// ---------------------------------------------------------------------------
// GUEST (scans the QR code)
// ---------------------------------------------------------------------------

export type P2pGuestStatus =
  | { state: 'connecting' }
  | { state: 'transferring'; progress: number; kind?: P2pKind }
  | { state: 'done'; kind: P2pKind }
  | { state: 'error'; code: P2pErrorCode };

export interface P2pGuestOptions {
  code: string;
  /** Needed to answer a sync request. */
  getSyncBundle?: () => NaucaSyncBundle;
  /** Needed when sending a set to a `receive-set` host. */
  getSet?: () => FlashcardSet;
  onStatus: (status: P2pGuestStatus) => void;
  onSet: (set: FlashcardSet) => void;
  onSyncBundle: (bundle: NaucaSyncBundle) => void;
}

export interface P2pGuestSession {
  close: () => void;
}

export function joinP2p(opts: P2pGuestOptions): P2pGuestSession {
  let closed = false;
  let finished = false;
  let conn: DataConnection | null = null;
  let kind: P2pKind | undefined;
  let hostPayloadDone = false;
  let ownPayloadAcked = false;

  if (!isP2pSupported()) {
    opts.onStatus({ state: 'error', code: 'unsupported' });
    return { close: () => {} };
  }

  const peer = new Peer({ config: ICE_CONFIG, debug: 1 });

  const emit = (s: P2pGuestStatus) => {
    if (!closed && !finished) opts.onStatus(s);
  };

  const fail = (code: P2pErrorCode) => {
    if (closed || finished) return;
    emit({ state: 'error', code });
    finished = true;
    window.clearTimeout(timeout);
    try {
      peer.destroy();
    } catch {
      // ignore
    }
  };

  const succeed = () => {
    if (closed || finished || !kind) return;
    const k = kind;
    emit({ state: 'done', kind: k });
    finished = true;
    window.clearTimeout(timeout);
    window.setTimeout(() => {
      try {
        peer.destroy();
      } catch {
        // ignore
      }
    }, 1500);
  };

  const tryFinish = () => {
    if (!kind) return;
    if (kind === 'set' && hostPayloadDone) succeed();
    if (kind === 'receive-set' && ownPayloadAcked) succeed();
    if (kind === 'sync' && hostPayloadDone && ownPayloadAcked) succeed();
  };

  // Whole handshake (signalling + ICE + transfer start) must happen in time.
  let timeout = window.setTimeout(() => fail('timeout'), 30000);

  const receiver = createReceiver({
    onHello: (hello) => {
      kind = hello.kind;
      emit({ state: 'transferring', progress: 0, kind });
      window.clearTimeout(timeout);
      // Generous timeout for the actual transfer.
      timeout = window.setTimeout(() => fail('timeout'), 120000);
      if (hello.kind === 'sync') {
        if (!opts.getSyncBundle || !conn) {
          fail('invalid-data');
          return;
        }
        const c = conn;
        sendPayload(c, JSON.stringify(opts.getSyncBundle())).catch(() => fail('webrtc'));
      } else if (hello.kind === 'receive-set') {
        if (!opts.getSet || !conn) {
          fail('invalid-data');
          return;
        }
        const c = conn;
        sendPayload(c, JSON.stringify(opts.getSet())).catch(() => fail('webrtc'));
      }
    },
    onPayload: (payload) => {
      if (!kind) {
        fail('invalid-data');
        return;
      }
      if (kind === 'set') {
        const set = parseSetPayload(payload);
        if (!set) {
          fail('invalid-data');
          return;
        }
        opts.onSet(set);
      } else {
        const bundle = parseSyncPayload(payload);
        if (!bundle) {
          fail('invalid-data');
          return;
        }
        opts.onSyncBundle(bundle);
      }
      hostPayloadDone = true;
      conn?.send('K');
      tryFinish();
    },
    onAck: () => {
      ownPayloadAcked = true;
      tryFinish();
    },
    onProgress: (p) => emit({ state: 'transferring', progress: p, kind }),
    onInvalid: () => fail('invalid-data'),
  });

  emit({ state: 'connecting' });

  peer.on('open', () => {
    if (closed) return;
    const c = peer.connect(peerIdForCode(opts.code), { reliable: true, serialization: 'raw' });
    conn = c;
    c.on('data', (data) => receiver.onMessage(data));
    c.on('error', () => fail('webrtc'));
    c.on('iceStateChanged', (state) => {
      if (state === 'failed') fail('webrtc');
    });
    c.on('close', () => {
      if (!finished) fail('webrtc');
    });
  });
  peer.on('error', (err: PeerError<string>) => fail(mapPeerError(err.type)));

  return {
    close: () => {
      closed = true;
      window.clearTimeout(timeout);
      try {
        peer.destroy();
      } catch {
        // ignore
      }
    },
  };
}
