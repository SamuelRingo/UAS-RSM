/**
 * AEGIS-AR synth audio (Blueprint v2.2 §3.10).
 *
 * "Create and resume the AudioContext inside the first user gesture (the
 * same tap that starts the camera)." — main.js already does that; this
 * module is handed that EXISTING context, it never creates its own.
 *
 * "Route all voices through a master gain and a compressor to avoid
 * clipping. Cap concurrent voices (for example 8) so rapid fire does not
 * saturate the CPU." — both done below: one shared master chain, and a
 * fixed-size active-voice list that steals the OLDEST voice when full
 * rather than refusing the newest sound (silently dropping a brand-new hit
 * feels worse than cutting short a decaying one).
 */

const MAX_CONCURRENT_VOICES = 8; // §3.10 "for example 8"

export function createSynth(audioCtx) {
  const masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.6;

  const compressor = audioCtx.createDynamicsCompressor();
  compressor.threshold.value = -24;
  compressor.knee.value = 24;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.15;

  masterGain.connect(compressor);
  compressor.connect(audioCtx.destination);

  const activeVoices = []; // { osc, gain, stopAt } — oldest first

  function stealOldestVoiceIfFull() {
    if (activeVoices.length < MAX_CONCURRENT_VOICES) return;
    const oldest = activeVoices.shift();
    try {
      oldest.gain.gain.cancelScheduledValues(audioCtx.currentTime);
      oldest.gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      oldest.osc.stop(audioCtx.currentTime);
    } catch { /* already stopped — fine */ }
  }

  /** One simple decaying-envelope oscillator voice. The building block for every SFX below. */
  function playTone({ freq, type = 'sine', duration = 0.15, gain = 0.5, freqEnd = null }) {
    if (audioCtx.state !== 'running') return; // §3.10: suspended during pause — don't queue silently
    stealOldestVoiceIfFull();

    const osc = audioCtx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (freqEnd !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), audioCtx.currentTime + duration);

    const voiceGain = audioCtx.createGain();
    voiceGain.gain.setValueAtTime(gain, audioCtx.currentTime);
    voiceGain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

    osc.connect(voiceGain);
    voiceGain.connect(masterGain);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);

    const voice = { osc, gain: voiceGain, stopAt: audioCtx.currentTime + duration };
    activeVoices.push(voice);
    osc.onended = () => {
      const idx = activeVoices.indexOf(voice);
      if (idx !== -1) activeVoices.splice(idx, 1);
    };
  }

  // ---------- per-event SFX, keyed to simulation.js's real event shapes ----------
  // Distinct timbre per turret so the sound itself is a 4th redundant-encoding channel
  // alongside §8's silhouette/color/text-label trio (not required by §8, but free to add).
  function playFire(kind) {
    if (kind === 'pulse') playTone({ freq: 880, type: 'square', duration: 0.06, gain: 0.25 });
    else if (kind === 'cannon') playTone({ freq: 140, freqEnd: 60, type: 'sawtooth', duration: 0.25, gain: 0.5 });
    else if (kind === 'cryo') playTone({ freq: 520, freqEnd: 300, type: 'triangle', duration: 0.3, gain: 0.3 });
  }
  function playHit() { playTone({ freq: 1400, type: 'square', duration: 0.04, gain: 0.15 }); }
  function playKill() { playTone({ freq: 660, freqEnd: 220, type: 'sine', duration: 0.12, gain: 0.3 }); }
  function playBreach() { playTone({ freq: 160, type: 'sawtooth', duration: 0.4, gain: 0.5 }); }
  function playSwapStart() { playTone({ freq: 440, freqEnd: 660, type: 'sine', duration: 0.1, gain: 0.2 }); }
  function playVictory() {
    [523, 659, 784].forEach((f, i) => setTimeout(() => playTone({ freq: f, type: 'sine', duration: 0.25, gain: 0.35 }), i * 110));
  }
  function playDefeat() { playTone({ freq: 220, freqEnd: 80, type: 'sawtooth', duration: 0.6, gain: 0.4 }); }

  function dispose() {
    for (const v of activeVoices) { try { v.osc.stop(); } catch { /* ignore */ } }
    activeVoices.length = 0;
    masterGain.disconnect();
    compressor.disconnect();
  }

  return { playFire, playHit, playKill, playBreach, playSwapStart, playVictory, playDefeat, dispose };
}
