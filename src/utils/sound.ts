let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, startOffset: number, duration: number, type: OscillatorType = 'sine', volume = 0.12) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playCorrectSound() {
  try {
    playTone(523.25, 0, 0.12, 'triangle', 0.12); // C5
    playTone(659.25, 0.08, 0.18, 'triangle', 0.14); // E5
  } catch {
    // Ignore audio errors
  }
}

export function playIncorrectSound() {
  try {
    playTone(260, 0, 0.14, 'sawtooth', 0.08);
    playTone(210, 0.1, 0.2, 'sawtooth', 0.08);
  } catch {
    // Ignore audio errors
  }
}

export function playRoundCompleteSound() {
  try {
    playTone(523.25, 0, 0.12, 'triangle', 0.11);
    playTone(659.25, 0.1, 0.12, 'triangle', 0.11);
    playTone(783.99, 0.2, 0.26, 'triangle', 0.14);
  } catch {
    // Ignore audio errors
  }
}
