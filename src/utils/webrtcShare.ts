import { FlashcardSet } from '../types';

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): string {
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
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

export interface WebRtcSenderSession {
  offerToken: string;
  acceptAnswer: (answerToken: string) => Promise<void>;
  close: () => void;
}

export async function createWebRtcSender(
  set: FlashcardSet,
  onStatus: (status: 'waiting' | 'connected' | 'sent' | 'error') => void
): Promise<WebRtcSenderSession> {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  const channel = pc.createDataChannel('nauca-p2p');
  channel.onopen = () => {
    onStatus('connected');
    const json = JSON.stringify(set);
    // Send in 16KB chunks over RTCDataChannel
    const chunkSize = 16000;
    for (let i = 0; i < json.length; i += chunkSize) {
      channel.send(json.slice(i, i + chunkSize));
    }
    channel.send('__NAUCA_EOF__');
    onStatus('sent');
  };

  channel.onerror = () => onStatus('error');

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc);

  const localSdp = JSON.stringify(pc.localDescription);
  const offerToken = `NRTC_O|${toBase64Url(localSdp)}`;

  return {
    offerToken,
    acceptAnswer: async (rawAnswer: string) => {
      const token = rawAnswer.startsWith('NRTC_A|') ? rawAnswer.slice('NRTC_A|'.length) : rawAnswer;
      const desc = JSON.parse(fromBase64Url(token)) as RTCSessionDescriptionInit;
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
  const token = rawOffer.startsWith('NRTC_O|') ? rawOffer.slice('NRTC_O|'.length) : rawOffer;
  const offerDesc = JSON.parse(fromBase64Url(token)) as RTCSessionDescriptionInit;

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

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

  const answerToken = `NRTC_A|${toBase64Url(JSON.stringify(pc.localDescription))}`;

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
