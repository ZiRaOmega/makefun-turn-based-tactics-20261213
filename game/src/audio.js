// Procedural WebAudio tactical sound synthesizer (no external files, unlocked on first user gesture).

export function createSoundEngine() {
  let ctx = null;
  let muted = false;

  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      ctx = new AudioCtx();
    } catch {
      ctx = null;
    }
  }

  function tone(freqStart, freqEnd, duration, type = 'triangle', gainPeak = 0.12, delay = 0) {
    if (muted || !ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore audio errors in headless environments.
    }
  }

  function noiseBurst(duration, cutoff = 1200, gainPeak = 0.1, delay = 0) {
    if (muted || !ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const sampleCount = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(cutoff, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(gainPeak, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
    } catch {
      // Ignore audio errors in headless environments.
    }
  }

  return {
    unlock,
    isMuted: () => muted,
    toggleMute() {
      muted = !muted;
      return muted;
    },
    playSelect() {
      tone(520, 680, 0.07, 'sine', 0.07);
    },
    playStep() {
      tone(190, 120, 0.08, 'triangle', 0.08);
    },
    playHit() {
      tone(280, 95, 0.14, 'sawtooth', 0.13);
      noiseBurst(0.11, 1600, 0.09);
    },
    playMiss() {
      // Metallic stone ricochet ping for deflected shots.
      tone(1180, 740, 0.14, 'triangle', 0.1);
      tone(620, 320, 0.16, 'sine', 0.07, 0.05);
    },
    playShove() {
      tone(140, 52, 0.2, 'sawtooth', 0.16);
      noiseBurst(0.16, 480, 0.13, 0.04);
    },
    playFire() {
      noiseBurst(0.32, 650, 0.14);
      tone(240, 90, 0.28, 'sawtooth', 0.09, 0.02);
    },
    playArc() {
      tone(980, 260, 0.16, 'square', 0.09);
      tone(1420, 420, 0.14, 'sawtooth', 0.08, 0.06);
    },
    playSupport() {
      tone(440, 554, 0.15, 'triangle', 0.09);
      tone(554, 659, 0.2, 'triangle', 0.09, 0.09);
    },
    playVictory() {
      const notes = [392, 493.88, 587.33, 783.99];
      notes.forEach((n, i) => tone(n, n * 1.01, 0.26, 'triangle', 0.1, i * 0.11));
    },
    playDefeat() {
      const notes = [330, 293.66, 246.94, 196];
      notes.forEach((n, i) => tone(n, n * 0.98, 0.28, 'sawtooth', 0.08, i * 0.12));
    },
  };
}
