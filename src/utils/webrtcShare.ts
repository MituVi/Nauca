import { FlashcardSet } from '../types';
import { decodeBase44, encodeBase44 } from './qrTransfer';
import { NaucaSyncBundle } from './sync';

function toBase64UrlBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64UrlBytes(token: string): Uint8Array {
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(str: string): string {
  return toBase64UrlBytes(new TextEncoder().encode(str));
}

function fromBase64Url(token: string): string {
  return new TextDecoder().decode(fromBase64UrlBytes(token));
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

interface CompactSdp {
  v: 1;
  t: 'o' | 'a';
  u: string;
  p: string;
  f: string;
  fa?: string;
  s: 'ap' | 'ac' | 'pa';
  m?: string;
  sp?: string;
  ms?: string;
  c: string[];
}

type CompactCandidateTuple =
  | [string, string, number, string]
  | [string, string, number, string, string, number];

type UltraCompactSdpArray = [
  1, // version 2 array format marker? Use 2!
  'o' | 'a',
  string, // ufrag
  string, // pwd
  string, // fp b64url (or hex)
  'ap' | 'ac' | 'pa',
  (CompactCandidateTuple | string)[],
  string?, // mid (if != '0')
  string?, // sctpPort (if != '5000')
  string?, // maxMsgSize (if != '262144')
  string?, // fpAlgo (if != 'sha-256')
];

function hexToBase64Url(hex: string): string {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return hex;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return toBase64UrlBytes(bytes);
}

function base64UrlToHex(b64u: string): string {
  if (/^[0-9a-fA-F]{40,}$/.test(b64u)) return b64u;
  const bytes = fromBase64UrlBytes(b64u);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return hex;
}

function packCandidate(cand: string): CompactCandidateTuple | string {
  const parts = cand.split(/\s+/);
  if (parts.length < 8) return cand;
  const transport = parts[2].toLowerCase();
  const ip = parts[4];
  const port = Number(parts[5]);
  const typIdx = parts.indexOf('typ');
  const typ = typIdx !== -1 ? parts[typIdx + 1].toLowerCase() : '';
  if (!Number.isInteger(port) || (transport !== 'udp' && transport !== 'tcp')) return cand;
  if (parts.includes('tcptype')) return cand;

  const trShort = transport === 'udp' ? 'u' : 't';
  const typShort =
    typ === 'host' ? 'h' : typ === 'srflx' ? 's' : typ === 'relay' ? 'r' : typ === 'prflx' ? 'p' : '';
  if (!typShort) return cand;

  const raddrIdx = parts.indexOf('raddr');
  const rportIdx = parts.indexOf('rport');
  if (raddrIdx !== -1 && rportIdx !== -1 && parts[raddrIdx + 1] && parts[rportIdx + 1]) {
    const rport = Number(parts[rportIdx + 1]);
    if (Number.isInteger(rport)) {
      return [trShort, ip, port, typShort, parts[raddrIdx + 1], rport];
    }
  }
  return [trShort, ip, port, typShort];
}

function unpackCandidate(item: CompactCandidateTuple | string, idx: number): string {
  if (typeof item === 'string') return item;
  const [trShort, ip, port, typShort, raddr, rport] = item;
  const transport = trShort === 't' ? 'tcp' : 'udp';
  const typ =
    typShort === 's' ? 'srflx' : typShort === 'r' ? 'relay' : typShort === 'p' ? 'prflx' : 'host';
  const priority = typ === 'host' ? 2113937151 : typ === 'srflx' ? 1677729535 : 41885439;
  const base = `${idx + 1} 1 ${transport} ${priority} ${ip} ${port} typ ${typ}`;
  return raddr && rport ? `${base} raddr ${raddr} rport ${rport}` : base;
}

function stripCandidateNoise(cand: string): string {
  return cand.replace(/\s+(?:generation|ufrag|network-id|network-cost)\s+\S+/g, '').trim();
}

function prioritizeCandidates(rawCandidates: string[], maxCount = 5): string[] {
  const seen = new Set<string>();
  const scored: { cand: string; score: number }[] = [];

  for (const raw of rawCandidates) {
    const clean = stripCandidateNoise(raw);
    const parts = clean.split(/\s+/);
    if (parts.length < 8) continue;
    const transport = (parts[2] || '').toLowerCase();
    const ip = parts[4] || '';
    const port = parts[5] || '';
    const typIdx = parts.indexOf('typ');
    const typ = typIdx !== -1 ? (parts[typIdx + 1] || '') : '';

    // Deduplicate by transport + ip + port + type
    const dedupKey = `${transport}|${ip}|${port}|${typ}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const isIpv4 = /^\d+\.\d+\.\d+\.\d+$/.test(ip);
    const isMdns = ip.endsWith('.local');
    const isLoopback = ip === '127.0.0.1' || ip === '::1';
    const isLinkLocal = ip.startsWith('169.254.') || ip.toLowerCase().startsWith('fe80:');
    if (isLoopback || isLinkLocal) continue;

    let score = 0;
    if (transport === 'udp') score += 50;
    if (typ === 'srflx') {
      score += 48; // Always keep STUN public candidate for cross-subnet/mDNS fallback
    } else if (typ === 'host' && isIpv4) {
      if (ip.startsWith('192.168.') && !ip.startsWith('192.168.56.')) score += 45;
      else if (ip.startsWith('10.')) score += 42;
      else score += 30; // Docker/WSL/VirtualBox 172.x / 192.168.56.x
    } else if (typ === 'host' && isMdns) {
      score += 25;
    } else if (typ === 'host') {
      score += 15;
    } else if (typ === 'relay') {
      score += 10;
    }

    scored.push({ cand: clean, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map((x) => x.cand);
}

export function compactSdp(desc: RTCSessionDescriptionInit): CompactSdp | null {
  const sdp = desc.sdp;
  if (!sdp || (desc.type !== 'offer' && desc.type !== 'answer')) return null;

  const lines = sdp.split(/\r?\n/);
  const mLines = lines.filter((l) => l.startsWith('m='));
  if (mLines.length !== 1 || !mLines[0].includes('webrtc-datachannel')) return null;

  let ufrag = '';
  let pwd = '';
  let fpAlgo = 'sha-256';
  let fpHex = '';
  let setup: 'ap' | 'ac' | 'pa' = 'ap';
  let mid = '0';
  let sctpPort = '5000';
  let maxMsgSize = '262144';
  const rawCandidates: string[] = [];

  for (const line of lines) {
    if (line.startsWith('a=ice-ufrag:')) {
      ufrag = line.slice('a=ice-ufrag:'.length).trim();
    } else if (line.startsWith('a=ice-pwd:')) {
      pwd = line.slice('a=ice-pwd:'.length).trim();
    } else if (line.startsWith('a=fingerprint:')) {
      const rest = line.slice('a=fingerprint:'.length).trim();
      const spaceIdx = rest.indexOf(' ');
      if (spaceIdx !== -1) {
        fpAlgo = rest.slice(0, spaceIdx).trim();
        fpHex = rest.slice(spaceIdx + 1).replace(/:/g, '').trim();
      }
    } else if (line.startsWith('a=setup:')) {
      const val = line.slice('a=setup:'.length).trim();
      setup = val === 'active' ? 'ac' : val === 'passive' ? 'pa' : 'ap';
    } else if (line.startsWith('a=mid:')) {
      mid = line.slice('a=mid:'.length).trim();
    } else if (line.startsWith('a=sctp-port:')) {
      sctpPort = line.slice('a=sctp-port:'.length).trim();
    } else if (line.startsWith('a=max-message-size:')) {
      maxMsgSize = line.slice('a=max-message-size:'.length).trim();
    } else if (line.startsWith('a=candidate:')) {
      rawCandidates.push(line.slice('a=candidate:'.length).trim());
    }
  }

  if (!ufrag || !pwd || !fpHex) return null;

  const out: CompactSdp = {
    v: 1,
    t: desc.type === 'offer' ? 'o' : 'a',
    u: ufrag,
    p: pwd,
    f: fpHex,
    s: setup,
    c: prioritizeCandidates(rawCandidates, 5),
  };
  if (fpAlgo !== 'sha-256') out.fa = fpAlgo;
  if (mid !== '0') out.m = mid;
  if (sctpPort !== '5000') out.sp = sctpPort;
  if (maxMsgSize !== '262144') out.ms = maxMsgSize;
  return out;
}

export function expandSdp(compact: CompactSdp): RTCSessionDescriptionInit {
  const mid = compact.m || '0';
  const setupFull =
    compact.s === 'ac' ? 'active' : compact.s === 'pa' ? 'passive' : 'actpass';
  const fpFormatted = compact.f.match(/.{1,2}/g)?.join(':') ?? compact.f;

  const lines = [
    'v=0',
    'o=- 0 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    `a=group:BUNDLE ${mid}`,
    'a=extmap-allow-mixed',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${compact.u}`,
    `a=ice-pwd:${compact.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:${compact.fa || 'sha-256'} ${fpFormatted}`,
    `a=setup:${setupFull}`,
    `a=mid:${mid}`,
    `a=sctp-port:${compact.sp || '5000'}`,
    `a=max-message-size:${compact.ms || '262144'}`,
    ...compact.c.map((cand) => `a=candidate:${cand}`),
  ];

  return {
    type: compact.t === 'o' ? 'offer' : 'answer',
    sdp: `${lines.join('\r\n')}\r\n`,
  };
}

export type WebRtcPurpose = 'set' | 'sync';

export function compactSdpToArray(compact: CompactSdp): UltraCompactSdpArray {
  const arr: UltraCompactSdpArray = [
    1,
    compact.t,
    compact.u,
    compact.p,
    hexToBase64Url(compact.f),
    compact.s,
    compact.c.map(packCandidate),
  ];
  if (compact.m || compact.sp || compact.ms || compact.fa) {
    arr.push(compact.m);
  }
  if (compact.sp || compact.ms || compact.fa) {
    arr.push(compact.sp);
  }
  if (compact.ms || compact.fa) {
    arr.push(compact.ms);
  }
  if (compact.fa) {
    arr.push(compact.fa);
  }
  return arr;
}

export function arrayToCompactSdp(arr: UltraCompactSdpArray): CompactSdp {
  return {
    v: 1,
    t: arr[1],
    u: arr[2],
    p: arr[3],
    f: base64UrlToHex(arr[4]),
    s: arr[5],
    c: arr[6].map((item, idx) => unpackCandidate(item, idx)),
    m: arr[7] || undefined,
    sp: arr[8] || undefined,
    ms: arr[9] || undefined,
    fa: arr[10] || undefined,
  };
}

export async function encodeSdpToken(
  desc: RTCSessionDescriptionInit,
  role: 'offer' | 'answer',
  purpose: WebRtcPurpose = 'set'
): Promise<string> {
  const compact = compactSdp(desc);
  const rawPayload = compact
    ? JSON.stringify(compactSdpToArray(compact))
    : JSON.stringify(desc);
  const bytes = new TextEncoder().encode(rawPayload);
  const compressed = await deflateRaw(bytes);

  const prefixBase =
    role === 'offer'
      ? purpose === 'sync'
        ? 'NRTC_SO'
        : 'NRTC_O'
      : 'NRTC_A';

  if (compressed && compressed.length < bytes.length) {
    return `${prefixBase}4:${encodeBase44(compressed)}`;
  }
  if (compact) {
    return `${prefixBase}C|${toBase64Url(rawPayload)}`;
  }
  return `${prefixBase}|${toBase64Url(rawPayload)}`;
}

export async function decodeSdpToken(rawToken: string): Promise<{
  desc: RTCSessionDescriptionInit;
  purpose: WebRtcPurpose;
}> {
  const trimmed = rawToken.trim();
  const sepIdx = trimmed.search(/[|:]/);
  const prefix = sepIdx !== -1 ? trimmed.slice(0, sepIdx) : '';
  const body = sepIdx !== -1 ? trimmed.slice(sepIdx + 1) : trimmed;

  const purpose: WebRtcPurpose = prefix.startsWith('NRTC_SO') ? 'sync' : 'set';

  let jsonStr: string;
  if (prefix.endsWith('4')) {
    const inflated = await inflateRaw(decodeBase44(body));
    if (!inflated) {
      throw new Error('Could not decompress WebRTC token');
    }
    jsonStr = new TextDecoder().decode(inflated);
  } else if (prefix.endsWith('Z')) {
    const inflated = await inflateRaw(fromBase64UrlBytes(body));
    if (!inflated) {
      throw new Error('Could not decompress WebRTC token');
    }
    jsonStr = new TextDecoder().decode(inflated);
  } else {
    jsonStr = fromBase64Url(body);
  }

  const parsed = JSON.parse(jsonStr) as CompactSdp | UltraCompactSdpArray | RTCSessionDescriptionInit;
  if (Array.isArray(parsed) && parsed[0] === 1) {
    return { desc: expandSdp(arrayToCompactSdp(parsed)), purpose };
  }
  if (!Array.isArray(parsed) && 'v' in parsed && parsed.v === 1 && ('t' in parsed)) {
    return { desc: expandSdp(parsed), purpose };
  }
  return { desc: parsed as RTCSessionDescriptionInit, purpose };
}

export function isWebRtcOfferToken(raw: string): boolean {
  const t = raw.trim();
  return (
    t.startsWith('NRTC_O|') ||
    t.startsWith('NRTC_OC|') ||
    t.startsWith('NRTC_OZ|') ||
    t.startsWith('NRTC_O4:') ||
    t.startsWith('NRTC_SO|') ||
    t.startsWith('NRTC_SOC|') ||
    t.startsWith('NRTC_SOZ|') ||
    t.startsWith('NRTC_SO4:')
  );
}

export function isWebRtcSyncOfferToken(raw: string): boolean {
  const t = raw.trim();
  return (
    t.startsWith('NRTC_SO|') ||
    t.startsWith('NRTC_SOC|') ||
    t.startsWith('NRTC_SOZ|') ||
    t.startsWith('NRTC_SO4:')
  );
}

export function isWebRtcAnswerToken(raw: string): boolean {
  const t = raw.trim();
  return (
    t.startsWith('NRTC_A|') ||
    t.startsWith('NRTC_AC|') ||
    t.startsWith('NRTC_AZ|') ||
    t.startsWith('NRTC_A4:')
  );
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);

    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

function sendChunked(channel: RTCDataChannel, payload: string): void {
  const chunkSize = 16000;
  for (let i = 0; i < payload.length; i += chunkSize) {
    channel.send(payload.slice(i, i + chunkSize));
  }
  channel.send('__NAUCA_EOF__');
}

export interface WebRtcSenderSession {
  offerToken: string;
  acceptAnswer: (answerToken: string) => Promise<void>;
  close: () => void;
}

export async function createWebRtcSender(
  set: FlashcardSet,
  onStatus: (status: 'waiting' | 'connecting' | 'connected' | 'sent' | 'error') => void
): Promise<WebRtcSenderSession> {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') onStatus('error');
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed') onStatus('error');
  };

  const channel = pc.createDataChannel('nauca-p2p');
  channel.onopen = () => {
    onStatus('connected');
    sendChunked(channel, JSON.stringify(set));
    onStatus('sent');
  };

  channel.onerror = () => onStatus('error');

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc);

  if (!pc.localDescription) {
    throw new Error('Missing local WebRTC description');
  }
  const offerToken = await encodeSdpToken(pc.localDescription, 'offer', 'set');

  return {
    offerToken,
    acceptAnswer: async (rawAnswer: string) => {
      onStatus('connecting');
      const { desc } = await decodeSdpToken(rawAnswer);
      await pc.setRemoteDescription(desc);
    },
    close: () => {
      try {
        channel.close();
        pc.close();
      } catch {
        // Ignore
      }
    },
  };
}

export interface WebRtcReceiverSession {
  answerToken: string;
  close: () => void;
}

export async function createWebRtcReceiver(
  rawOffer: string,
  onReceiveSet: (set: FlashcardSet) => void,
  onError: () => void
): Promise<WebRtcReceiverSession> {
  const { desc: offerDesc } = await decodeSdpToken(rawOffer);

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') onError();
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed') onError();
  };

  let buffer = '';
  pc.ondatachannel = (event) => {
    const ch = event.channel;
    ch.onmessage = (msg) => {
      const text = String(msg.data ?? '');
      if (text === '__NAUCA_EOF__') {
        try {
          const parsed = JSON.parse(buffer) as FlashcardSet;
          if (parsed && parsed.title && Array.isArray(parsed.cards)) {
            const now = Date.now();
            onReceiveSet({
              ...parsed,
              id: `p2p-${now}-${Math.random().toString(36).slice(2, 6)}`,
              createdAt: now,
              updatedAt: now,
            });
          } else {
            onError();
          }
        } catch {
          onError();
        }
        return;
      }
      buffer += text;
    };
    ch.onerror = () => onError();
  };

  await pc.setRemoteDescription(offerDesc);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc);

  if (!pc.localDescription) {
    throw new Error('Missing local WebRTC answer');
  }
  const answerToken = await encodeSdpToken(pc.localDescription, 'answer', 'set');

  return {
    answerToken,
    close: () => {
      try {
        pc.close();
      } catch {
        // Ignore
      }
    },
  };
}

// =========================================================================
// Bidirectional WebRTC Progress Sync
// =========================================================================

export async function createWebRtcSyncInitiator(
  localBundle: NaucaSyncBundle,
  onStatus: (status: 'waiting' | 'connecting' | 'connected' | 'synced' | 'error') => void,
  onReceiveRemoteBundle: (remote: NaucaSyncBundle) => void
): Promise<WebRtcSenderSession> {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') onStatus('error');
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed') onStatus('error');
  };

  const channel = pc.createDataChannel('nauca-sync-p2p');
  let buffer = '';

  channel.onopen = () => {
    onStatus('connected');
    sendChunked(channel, JSON.stringify(localBundle));
  };

  channel.onmessage = (msg) => {
    const text = String(msg.data ?? '');
    if (text === '__NAUCA_EOF__') {
      try {
        const parsed = JSON.parse(buffer) as NaucaSyncBundle;
        buffer = '';
        if (parsed && parsed.format === 'nauca-sync-v1' && Array.isArray(parsed.sets)) {
          onReceiveRemoteBundle(parsed);
          onStatus('synced');
        } else {
          onStatus('error');
        }
      } catch {
        onStatus('error');
      }
      return;
    }
    buffer += text;
  };

  channel.onerror = () => onStatus('error');

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc);

  if (!pc.localDescription) {
    throw new Error('Missing local WebRTC sync offer');
  }
  const offerToken = await encodeSdpToken(pc.localDescription, 'offer', 'sync');

  return {
    offerToken,
    acceptAnswer: async (rawAnswer: string) => {
      onStatus('connecting');
      const { desc } = await decodeSdpToken(rawAnswer);
      await pc.setRemoteDescription(desc);
    },
    close: () => {
      try {
        channel.close();
        pc.close();
      } catch {
        // Ignore
      }
    },
  };
}

export async function createWebRtcSyncResponder(
  rawOffer: string,
  localBundle: NaucaSyncBundle,
  onReceiveRemoteBundle: (remote: NaucaSyncBundle) => void,
  onError: () => void
): Promise<WebRtcReceiverSession> {
  const { desc: offerDesc } = await decodeSdpToken(rawOffer);

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') onError();
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed') onError();
  };

  let buffer = '';
  pc.ondatachannel = (event) => {
    const ch = event.channel;
    ch.onmessage = (msg) => {
      const text = String(msg.data ?? '');
      if (text === '__NAUCA_EOF__') {
        try {
          const parsed = JSON.parse(buffer) as NaucaSyncBundle;
          buffer = '';
          if (parsed && parsed.format === 'nauca-sync-v1' && Array.isArray(parsed.sets)) {
            sendChunked(ch, JSON.stringify(localBundle));
            onReceiveRemoteBundle(parsed);
          } else {
            onError();
          }
        } catch {
          onError();
        }
        return;
      }
      buffer += text;
    };
    ch.onerror = () => onError();
  };

  await pc.setRemoteDescription(offerDesc);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc);

  if (!pc.localDescription) {
    throw new Error('Missing local WebRTC sync answer');
  }
  const answerToken = await encodeSdpToken(pc.localDescription, 'answer', 'sync');

  return {
    answerToken,
    close: () => {
      try {
        pc.close();
      } catch {
        // Ignore
      }
    },
  };
}
