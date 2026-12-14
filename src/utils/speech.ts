/**
 * Offline two-tone hospital chime using Web Audio API (no external MP3/WAV required).
 */
export function playReadyChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(587.33, 0, 0.22); // D5
    playTone(880.0, 0.18, 0.35); // A5

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore audio context restrictions if user hasn't interacted yet
  }
}

/**
 * Announces a lab number in Arabic via browser speechSynthesis, preceded by a gentle chime.
 * Never speaks patient names — lab number ONLY for waiting-room privacy.
 */
export function announceLabNumberArabic(labNumber: number): boolean {
  playReadyChime();

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const text = `نتيجة رقم ${labNumber} جاهزة، يرجى التوجه للاستلام`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ar-SA';
    utterance.rate = 0.92;
    utterance.pitch = 1.0;

    const voices = synth.getVoices();
    const arabicVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('ar')) ?? null;
    if (arabicVoice) {
      utterance.voice = arabicVoice;
      utterance.lang = arabicVoice.lang;
    }

    // Slight delay so the chime finishes before voice starts
    window.setTimeout(() => {
      synth.speak(utterance);
    }, 360);

    return true;
  } catch {
    return false;
  }
}
