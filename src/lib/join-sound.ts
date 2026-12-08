/**
 * Procedural Web Audio acoustic engine for Popflock & Flock Mode.
 *
 * Acoustic design — shared D Major Pentatonic harmony (D, E, F#, A, B):
 *  - Every live room event lives in one consonant pentatonic key so overlapping
 *    crowd bursts blend into a calm kalimba/wind-chime texture instead of clashing.
 *  - Subtle stereo spread (`StereoPannerNode`) + ±1.3% micro-detune prevent mono
 *    fatigue during bursts.
 *  - Rolling 3-second density auto-softening smoothly attenuates gain and warms
 *    the lowpass filter under heavy live traffic ("Storm" feels like soft rain).
 *
 * Autoplay safety:
 *  - Never schedules oscillators while `AudioContext.state !== "running"`, preventing
 *    queued sounds from piling up and blasting simultaneously on a later click.
 *  - Installs lightweight passive gesture listeners to unlock audio on first interaction.
 */

export const PENTATONIC_SEMITONE_STEPS = [0, 2, 4, 7, 9, 12] as const;

export const D_MAJOR_PENTATONIC_HZ = {
  D4: 293.66,
  E4: 329.63,
  Fs4: 369.99,
  A4: 440.0,
  B4: 493.88,
  D5: 587.33,
  E5: 659.25,
  Fs5: 739.99,
  A5: 880.0,
  B5: 987.77,
  D6: 1174.66,
} as const;

export const MIN_JOIN_SOUND_INTERVAL_MS = 55;
export const MIN_FLOCK_SOUND_INTERVAL_MS = 320;
export const MIN_REVIVE_SOUND_INTERVAL_MS = 2000;
export const MIN_HERO_SOUND_INTERVAL_MS = 2800;
export const MIN_WHOOSH_SOUND_INTERVAL_MS = 1800;
export const DENSITY_WINDOW_MS = 3000;
export const MAX_RESUME_FRESHNESS_MS = 350;
export const MAX_STEREO_PAN = 0.38;

export type FlockSoundVariant =
  | "join"
  | "ping"
  | "like"
  | "comment"
  | "poll"
  | "post"
  | "revive"
  | "hero"
  | "whoosh";

export interface PlayJoinSoundOptions {
  /** Zero-based index when multiple events fire in the same sync batch. */
  burstIndex?: number;
  /** Subtle brighter timbre for AI agent participants. */
  isAgent?: boolean;
  /** Bypass rapid-fire rate limiting (e.g., when previewing on explicit click). */
  preview?: boolean;
  /** Acoustic profile for the global room event. */
  variant?: FlockSoundVariant;
  /** Optional stereo pan hint in [-1, 1]; softly clamped to [-0.38, 0.38]. */
  pan?: number;
}

export interface SoundNoteSpec {
  offsetSec: number;
  freqHz: number;
  attackSec?: number;
  decaySec: number;
  peakGain: number;
  overtoneGain: number;
  overtoneDecaySec: number;
  /** Optional waveform override (defaults to sine). */
  waveform?: OscillatorType;
}

export interface JoinSoundSpec {
  burstIndex: number;
  semitones: number;
  pitchMult: number;
  lowpassHz: number;
  /** Optional sweeping filter destination (e.g., opening filter on ember revival). */
  lowpassEndHz?: number;
  lowpassRampSec?: number;
  pop: {
    startHz: number;
    endHz: number;
    rampSec: number;
    decaySec: number;
    peakGain: number;
  };
  notes: readonly SoundNoteSpec[];
  /** Optional filtered-noise air brush (used for subtle FLIP rank glides). */
  noiseBrush?: {
    durationSec: number;
    startHz: number;
    endHz: number;
    q: number;
    peakGain: number;
  };
}

export interface DensitySoftening {
  recentCount: number;
  gainScale: number;
  cutoffScale: number;
}

/**
 * Computes smooth gain and lowpass softening factors from rolling 3-second event density.
 * Calm rooms stay at 1.0x; busy/storm bursts gently soften to ~0.58x gain and ~0.66x cutoff.
 */
export function computeDensitySoftening(recentCount: number): DensitySoftening {
  const safeCount = Math.max(0, Number.isFinite(recentCount) ? recentCount : 0);
  const excess = Math.max(0, safeCount - 3);
  const gainScale = Math.max(0.58, 1 / (1 + excess * 0.085));
  const cutoffScale = Math.max(0.66, 1 / (1 + excess * 0.055));
  return {
    recentCount: safeCount,
    gainScale,
    cutoffScale,
  };
}

function resolveBurstStep(burstIndex?: number): {
  burstIndex: number;
  semitones: number;
  pitchMult: number;
} {
  const rawIdx = Number.isFinite(burstIndex) ? Math.floor(burstIndex ?? 0) : 0;
  const clamped = Math.min(Math.max(0, rawIdx), PENTATONIC_SEMITONE_STEPS.length - 1);
  const semitones = PENTATONIC_SEMITONE_STEPS[clamped];
  const pitchMult = Math.pow(2, semitones / 12);
  return { burstIndex: clamped, semitones, pitchMult };
}

export function computeJoinSoundSpec(
  opts: Pick<PlayJoinSoundOptions, "burstIndex" | "isAgent" | "variant"> = {}
): JoinSoundSpec {
  const isAgent = Boolean(opts.isAgent);

  if (opts.variant === "like") {
    // Airy upward waterdrop/bubble pop in D Major Pentatonic (F#5 -> B5, 4:3 perfect fourth)
    const { burstIndex, semitones, pitchMult } = resolveBurstStep(opts.burstIndex);
    const gainScale = 1 / (1 + burstIndex * 0.12);
    return {
      burstIndex,
      semitones,
      pitchMult,
      lowpassHz: 3700,
      pop: {
        startHz: 370 * pitchMult,
        endHz: 880 * pitchMult,
        rampSec: 0.036,
        decaySec: 0.054,
        peakGain: 0.072 * gainScale,
      },
      notes: [
        {
          offsetSec: 0.014,
          freqHz: D_MAJOR_PENTATONIC_HZ.Fs5 * pitchMult,
          decaySec: 0.12,
          peakGain: 0.046 * gainScale,
          overtoneGain: 0.011 * gainScale,
          overtoneDecaySec: 0.06,
        },
        {
          offsetSec: 0.052,
          freqHz: D_MAJOR_PENTATONIC_HZ.B5 * pitchMult,
          decaySec: 0.16,
          peakGain: 0.041 * gainScale,
          overtoneGain: 0.01 * gainScale,
          overtoneDecaySec: 0.07,
        },
      ],
    };
  }

  if (opts.variant === "comment") {
    // Warm acoustic wood-marimba double tap (A4 -> E5 human, B4 -> F#5 AI bot; both 3:2 fifths)
    const { burstIndex, semitones, pitchMult } = resolveBurstStep(opts.burstIndex);
    const gainScale = 1 / (1 + burstIndex * 0.1);
    const note1Hz = (isAgent ? D_MAJOR_PENTATONIC_HZ.B4 : D_MAJOR_PENTATONIC_HZ.A4) * pitchMult;
    const note2Hz = (isAgent ? D_MAJOR_PENTATONIC_HZ.Fs5 : D_MAJOR_PENTATONIC_HZ.E5) * pitchMult;
    return {
      burstIndex,
      semitones,
      pitchMult,
      lowpassHz: isAgent ? 3400 : 2550,
      pop: {
        startHz: 220 * pitchMult,
        endHz: 440 * pitchMult,
        rampSec: 0.018,
        decaySec: 0.032,
        peakGain: 0.062 * gainScale,
      },
      notes: [
        {
          offsetSec: 0.008,
          freqHz: note1Hz,
          decaySec: 0.16,
          peakGain: 0.07 * gainScale,
          overtoneGain: 0.014 * gainScale,
          overtoneDecaySec: 0.08,
        },
        {
          offsetSec: 0.072,
          freqHz: note2Hz,
          decaySec: 0.23,
          peakGain: 0.078 * gainScale,
          overtoneGain: (isAgent ? 0.02 : 0.013) * gainScale,
          overtoneDecaySec: 0.11,
        },
      ],
    };
  }

  if (opts.variant === "poll") {
    // Tactile dry wooden detent / pebble click (short D5 body + crisp A5 knock, zero bell tail)
    const { burstIndex, semitones, pitchMult } = resolveBurstStep(opts.burstIndex);
    const gainScale = 1 / (1 + burstIndex * 0.12);
    return {
      burstIndex,
      semitones,
      pitchMult,
      lowpassHz: 2400,
      pop: {
        startHz: 740 * pitchMult,
        endHz: 293.66 * pitchMult,
        rampSec: 0.014,
        decaySec: 0.026,
        peakGain: 0.078 * gainScale,
      },
      notes: [
        {
          offsetSec: 0.003,
          freqHz: D_MAJOR_PENTATONIC_HZ.D5 * pitchMult,
          attackSec: 0.002,
          decaySec: 0.056,
          peakGain: 0.064 * gainScale,
          overtoneGain: 0.018 * gainScale,
          overtoneDecaySec: 0.028,
          waveform: "triangle",
        },
        {
          offsetSec: 0.022,
          freqHz: D_MAJOR_PENTATONIC_HZ.A5 * pitchMult,
          attackSec: 0.002,
          decaySec: 0.036,
          peakGain: 0.028 * gainScale,
          overtoneGain: 0.006 * gainScale,
          overtoneDecaySec: 0.018,
        },
      ],
    };
  }

  if (opts.variant === "post") {
    // Soft felt card landing thump (168 -> 92 Hz) + muted D5/A4 settling tap
    const { burstIndex, semitones, pitchMult } = resolveBurstStep(opts.burstIndex);
    const gainScale = 1 / (1 + burstIndex * 0.1);
    return {
      burstIndex,
      semitones,
      pitchMult,
      lowpassHz: 1950,
      pop: {
        startHz: 168,
        endHz: 92,
        rampSec: 0.042,
        decaySec: 0.088,
        peakGain: 0.095 * gainScale,
      },
      notes: [
        {
          offsetSec: 0.018,
          freqHz: D_MAJOR_PENTATONIC_HZ.A4 * pitchMult,
          attackSec: 0.006,
          decaySec: 0.13,
          peakGain: 0.044 * gainScale,
          overtoneGain: 0.008 * gainScale,
          overtoneDecaySec: 0.05,
        },
        {
          offsetSec: 0.05,
          freqHz: D_MAJOR_PENTATONIC_HZ.D5 * pitchMult,
          attackSec: 0.006,
          decaySec: 0.18,
          peakGain: 0.058 * gainScale,
          overtoneGain: 0.011 * gainScale,
          overtoneDecaySec: 0.07,
        },
      ],
    };
  }

  if (opts.variant === "revive") {
    // Warm 3-note ascending D major pentatonic swell (D4 -> A4 -> D5) with opening lowpass filter
    return {
      burstIndex: 0,
      semitones: 0,
      pitchMult: 1,
      lowpassHz: 950,
      lowpassEndHz: 3200,
      lowpassRampSec: 0.28,
      pop: {
        startHz: 220,
        endHz: 440,
        rampSec: 0.04,
        decaySec: 0.055,
        peakGain: 0.025,
      },
      notes: [
        {
          offsetSec: 0.0,
          freqHz: D_MAJOR_PENTATONIC_HZ.D4,
          attackSec: 0.016,
          decaySec: 0.28,
          peakGain: 0.052,
          overtoneGain: 0.01,
          overtoneDecaySec: 0.14,
        },
        {
          offsetSec: 0.068,
          freqHz: D_MAJOR_PENTATONIC_HZ.A4,
          attackSec: 0.016,
          decaySec: 0.31,
          peakGain: 0.058,
          overtoneGain: 0.012,
          overtoneDecaySec: 0.16,
        },
        {
          offsetSec: 0.14,
          freqHz: D_MAJOR_PENTATONIC_HZ.D5,
          attackSec: 0.018,
          decaySec: 0.38,
          peakGain: 0.064,
          overtoneGain: 0.016,
          overtoneDecaySec: 0.2,
        },
      ],
    };
  }

  if (opts.variant === "hero") {
    // Slow-attack resonant singing-bowl open fifth bloom (D4 + A4 + soft D5 shimmer)
    return {
      burstIndex: 0,
      semitones: 0,
      pitchMult: 1,
      lowpassHz: 2400,
      pop: {
        startHz: 146.83,
        endHz: 293.66,
        rampSec: 0.05,
        decaySec: 0.09,
        peakGain: 0.022,
      },
      notes: [
        {
          offsetSec: 0.0,
          freqHz: D_MAJOR_PENTATONIC_HZ.D4,
          attackSec: 0.032,
          decaySec: 0.48,
          peakGain: 0.064,
          overtoneGain: 0.012,
          overtoneDecaySec: 0.24,
        },
        {
          offsetSec: 0.012,
          freqHz: D_MAJOR_PENTATONIC_HZ.A4,
          attackSec: 0.036,
          decaySec: 0.5,
          peakGain: 0.056,
          overtoneGain: 0.012,
          overtoneDecaySec: 0.25,
        },
        {
          offsetSec: 0.045,
          freqHz: D_MAJOR_PENTATONIC_HZ.D5,
          attackSec: 0.04,
          decaySec: 0.46,
          peakGain: 0.034,
          overtoneGain: 0.01,
          overtoneDecaySec: 0.2,
        },
      ],
    };
  }

  if (opts.variant === "whoosh") {
    // Barely-audible brushed-air silk whisper for large FLIP rank glides
    return {
      burstIndex: 0,
      semitones: 0,
      pitchMult: 1,
      lowpassHz: 1800,
      pop: {
        startHz: 280,
        endHz: 460,
        rampSec: 0.06,
        decaySec: 0.085,
        peakGain: 0.008,
      },
      notes: [],
      noiseBrush: {
        durationSec: 0.125,
        startHz: 380,
        endHz: 940,
        q: 1.5,
        peakGain: 0.024,
      },
    };
  }

  if (opts.variant === "ping") {
    // Soft personal chime aligned to D Major Pentatonic (F#5 -> A5 human, A5 -> D6 bot)
    const note1Hz = isAgent ? D_MAJOR_PENTATONIC_HZ.A5 : D_MAJOR_PENTATONIC_HZ.Fs5;
    const note2Hz = isAgent ? D_MAJOR_PENTATONIC_HZ.D6 : D_MAJOR_PENTATONIC_HZ.A5;
    return {
      burstIndex: 0,
      semitones: 0,
      pitchMult: 1,
      lowpassHz: isAgent ? 4100 : 3200,
      pop: {
        startHz: 320,
        endHz: 480,
        rampSec: 0.022,
        decaySec: 0.032,
        peakGain: 0.035,
      },
      notes: [
        {
          offsetSec: 0.01,
          freqHz: note1Hz,
          decaySec: 0.24,
          peakGain: 0.082,
          overtoneGain: 0.016,
          overtoneDecaySec: 0.11,
        },
        {
          offsetSec: 0.105,
          freqHz: note2Hz,
          decaySec: 0.34,
          peakGain: 0.09,
          overtoneGain: isAgent ? 0.024 : 0.016,
          overtoneDecaySec: 0.16,
        },
      ],
    };
  }

  // Default: "join" — warm D5 -> A5 (human) or E5 -> B5 (agent), both pure 3:2 fifths
  const { burstIndex, semitones, pitchMult } = resolveBurstStep(opts.burstIndex);
  const burstGainScale = 1 / (1 + burstIndex * 0.08);

  const note1Hz = (isAgent ? D_MAJOR_PENTATONIC_HZ.E5 : D_MAJOR_PENTATONIC_HZ.D5) * pitchMult;
  const note2Hz = (isAgent ? D_MAJOR_PENTATONIC_HZ.B5 : D_MAJOR_PENTATONIC_HZ.A5) * pitchMult;

  return {
    burstIndex,
    semitones,
    pitchMult,
    lowpassHz: isAgent ? 4400 : 3400,
    pop: {
      startHz: 240 * pitchMult,
      endHz: 620 * pitchMult,
      rampSec: 0.032,
      decaySec: 0.048,
      peakGain: 0.14 * burstGainScale,
    },
    notes: [
      {
        offsetSec: 0.022,
        freqHz: note1Hz,
        decaySec: 0.21,
        peakGain: 0.11 * burstGainScale,
        overtoneGain: 0.022 * burstGainScale,
        overtoneDecaySec: 0.1,
      },
      {
        offsetSec: 0.095,
        freqHz: note2Hz,
        decaySec: 0.3,
        peakGain: 0.125 * burstGainScale,
        overtoneGain: (isAgent ? 0.034 : 0.024) * burstGainScale,
        overtoneDecaySec: 0.15,
      },
    ],
  };
}

/** Minimal Web Audio interface subset used by the synthesizer (enables pure unit tests). */
export interface MinimalAudioParam {
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
}

export interface MinimalAudioNode {
  connect(destination: MinimalAudioNode): unknown;
  disconnect?(): void;
}

export interface MinimalGainNode extends MinimalAudioNode {
  gain: MinimalAudioParam;
}

export interface MinimalFilterNode extends MinimalAudioNode {
  type: BiquadFilterType;
  frequency: MinimalAudioParam;
  Q: MinimalAudioParam;
}

export interface MinimalOscillatorNode extends MinimalAudioNode {
  type: OscillatorType;
  frequency: MinimalAudioParam;
  onended?: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface MinimalStereoPannerNode extends MinimalAudioNode {
  pan: MinimalAudioParam;
}

export interface MinimalAudioBuffer {
  getChannelData(channel: number): Float32Array;
}

export interface MinimalAudioBufferSourceNode extends MinimalAudioNode {
  buffer: MinimalAudioBuffer | null;
  onended?: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface MinimalAudioContext {
  readonly state: AudioContextState;
  readonly currentTime: number;
  readonly sampleRate?: number;
  readonly destination: MinimalAudioNode;
  resume(): Promise<void>;
  createGain(): MinimalGainNode;
  createBiquadFilter(): MinimalFilterNode;
  createOscillator(): MinimalOscillatorNode;
  createStereoPanner?: () => MinimalStereoPannerNode;
  createBuffer?: (
    numberOfChannels: number,
    length: number,
    sampleRate: number
  ) => MinimalAudioBuffer;
  createBufferSource?: () => MinimalAudioBufferSourceNode;
}

export interface ScheduleSoundModifiers {
  gainScale?: number;
  cutoffScale?: number;
  pan?: number;
  /** Subtle organic pitch multiplier (e.g., 0.987 .. 1.013). Defaults to 1. */
  detuneMult?: number;
}

const noiseBufferCache = new WeakMap<MinimalAudioContext, Map<string, MinimalAudioBuffer>>();

function getCachedPinkNoiseBuffer(
  ctx: MinimalAudioContext,
  durationSec: number
): MinimalAudioBuffer | null {
  if (typeof ctx.createBuffer !== "function") return null;
  const sr = ctx.sampleRate ?? 44100;
  const len = Math.max(128, Math.floor(sr * durationSec));
  const key = `${sr}:${len}`;

  let byKey = noiseBufferCache.get(ctx);
  if (!byKey) {
    byKey = new Map();
    noiseBufferCache.set(ctx, byKey);
  }
  const cached = byKey.get(key);
  if (cached) return cached;

  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  // Soft pink-ish filtered noise via 1-pole smoothing
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    prev = prev * 0.65 + white * 0.35;
    data[i] = prev;
  }
  byKey.set(key, buf);
  return buf;
}

export function scheduleJoinSoundOnContext(
  ctx: MinimalAudioContext,
  spec: JoinSoundSpec,
  modifiers: ScheduleSoundModifiers = {}
): void {
  const t0 = ctx.currentTime + 0.005;
  const gainScale = modifiers.gainScale ?? 1;
  const cutoffScale = modifiers.cutoffScale ?? 1;
  const detuneMult = modifiers.detuneMult ?? 1;

  const nodesToDisconnect: MinimalAudioNode[] = [];
  let lastSource: { onended?: (() => void) | null } | null = null;
  let lastStopTime = -Infinity;

  const trackSource = (source: { onended?: (() => void) | null }, stopTime: number) => {
    if (stopTime >= lastStopTime) {
      lastStopTime = stopTime;
      lastSource = source;
    }
  };

  const filter = ctx.createBiquadFilter();
  nodesToDisconnect.push(filter);
  filter.type = "lowpass";
  const startCutoff = Math.max(400, spec.lowpassHz * cutoffScale);
  filter.frequency.setValueAtTime(startCutoff, t0);
  if (spec.lowpassEndHz && spec.lowpassRampSec) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(400, spec.lowpassEndHz * cutoffScale),
      t0 + spec.lowpassRampSec
    );
  }
  filter.Q.setValueAtTime(0.7, t0);

  if (typeof ctx.createStereoPanner === "function" && typeof modifiers.pan === "number") {
    const panner = ctx.createStereoPanner();
    nodesToDisconnect.push(panner);
    const clampedPan = Math.max(-MAX_STEREO_PAN, Math.min(MAX_STEREO_PAN, modifiers.pan));
    panner.pan.setValueAtTime(clampedPan, t0);
    filter.connect(panner);
    panner.connect(ctx.destination);
  } else {
    filter.connect(ctx.destination);
  }

  // 1. Optional filtered noise brush (rank glide whisper) using cached PCM buffer
  if (
    spec.noiseBrush &&
    typeof ctx.createBuffer === "function" &&
    typeof ctx.createBufferSource === "function"
  ) {
    const buf = getCachedPinkNoiseBuffer(ctx, spec.noiseBrush.durationSec);
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(spec.noiseBrush.startHz, t0);
      bp.frequency.exponentialRampToValueAtTime(
        spec.noiseBrush.endHz,
        t0 + spec.noiseBrush.durationSec
      );
      bp.Q.setValueAtTime(spec.noiseBrush.q, t0);

      const nGain = ctx.createGain();
      const peak = Math.max(0.0002, spec.noiseBrush.peakGain * gainScale);
      nGain.gain.setValueAtTime(0.0001, t0);
      nGain.gain.linearRampToValueAtTime(peak, t0 + spec.noiseBrush.durationSec * 0.35);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.noiseBrush.durationSec);

      nodesToDisconnect.push(src, bp, nGain);
      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(filter);
      const stopAt = t0 + spec.noiseBrush.durationSec + 0.01;
      src.start(t0);
      src.stop(stopAt);
      trackSource(src, stopAt);
    }
  }

  // 2. Tactile bubble-pop / felt-thump transient
  if (spec.pop.peakGain > 0) {
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    nodesToDisconnect.push(popOsc, popGain);
    popOsc.type = "sine";
    popOsc.frequency.setValueAtTime(spec.pop.startHz * detuneMult, t0);
    popOsc.frequency.exponentialRampToValueAtTime(
      Math.max(30, spec.pop.endHz * detuneMult),
      t0 + spec.pop.rampSec
    );

    popGain.gain.setValueAtTime(0.0001, t0);
    popGain.gain.linearRampToValueAtTime(
      Math.max(0.0002, spec.pop.peakGain * gainScale),
      t0 + 0.004
    );
    popGain.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.pop.decaySec);

    popOsc.connect(popGain);
    popGain.connect(filter);
    const stopAt = t0 + spec.pop.decaySec + 0.01;
    popOsc.start(t0);
    popOsc.stop(stopAt);
    trackSource(popOsc, stopAt);
  }

  // 3. Warm harmonic notes with soft 2nd harmonic body
  for (const note of spec.notes) {
    const start = t0 + note.offsetSec;
    const attack = note.attackSec ?? 0.006;
    const freq = note.freqHz * detuneMult;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    nodesToDisconnect.push(osc, gain);
    osc.type = note.waveform ?? "sine";
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, note.peakGain * gainScale),
      start + attack
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.decaySec);

    osc.connect(gain);
    gain.connect(filter);
    const stopAt = start + note.decaySec + 0.015;
    osc.start(start);
    osc.stop(stopAt);
    trackSource(osc, stopAt);

    // Subtle 2nd harmonic gives woody marimba/bell warmth without harshness
    if (note.overtoneGain > 0) {
      const overtone = ctx.createOscillator();
      const overtoneGain = ctx.createGain();
      nodesToDisconnect.push(overtone, overtoneGain);
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(freq * 2, start);

      overtoneGain.gain.setValueAtTime(0.0001, start);
      overtoneGain.gain.linearRampToValueAtTime(
        Math.max(0.0002, note.overtoneGain * gainScale),
        start + Math.min(attack, 0.01)
      );
      overtoneGain.gain.exponentialRampToValueAtTime(
        0.0001,
        start + note.overtoneDecaySec
      );

      overtone.connect(overtoneGain);
      overtoneGain.connect(filter);
      const otStopAt = start + note.overtoneDecaySec + 0.015;
      overtone.start(start);
      overtone.stop(otStopAt);
      trackSource(overtone, otStopAt);
    }
  }

  // Self-dispose the voice subgraph when the final source finishes so long-running
  // 24h sessions never retain disconnected filters/panners/gains in the Web Audio graph.
  if (lastSource) {
    (lastSource as { onended?: (() => void) | null }).onended = () => {
      for (const node of nodesToDisconnect) {
        try {
          node.disconnect?.();
        } catch {
          // ignore already-disconnected nodes
        }
      }
    };
  }
}

export interface JoinSoundEngine {
  unlock(): Promise<boolean>;
  play(opts?: PlayJoinSoundOptions): Promise<boolean>;
  playTones(freqsHz: readonly number[], opts?: { durationSec?: number; gain?: number }): Promise<boolean>;
}

const VARIANT_COOLDOWN_MS: Partial<Record<FlockSoundVariant, number>> = {
  like: MIN_FLOCK_SOUND_INTERVAL_MS,
  comment: MIN_FLOCK_SOUND_INTERVAL_MS,
  poll: MIN_FLOCK_SOUND_INTERVAL_MS,
  post: MIN_FLOCK_SOUND_INTERVAL_MS,
  revive: MIN_REVIVE_SOUND_INTERVAL_MS,
  hero: MIN_HERO_SOUND_INTERVAL_MS,
  whoosh: MIN_WHOOSH_SOUND_INTERVAL_MS,
};

const SPATIAL_SPREAD_SEQUENCE = [-0.26, 0.22, -0.1, 0.3, -0.32, 0.12] as const;

export function createJoinSoundEngine(deps: {
  createContext: () => MinimalAudioContext | null;
  now?: () => number;
  random?: () => number;
}): JoinSoundEngine {
  const now = deps.now ?? (() => Date.now());
  const random = deps.random ?? (() => Math.random());
  let ctx: MinimalAudioContext | null = null;
  let pendingResume: Promise<boolean> | null = null;
  let resumeBlocked = false;
  let lastPlayedAt = -Infinity;
  const lastVariantAt: Partial<Record<FlockSoundVariant, number>> = {};
  let recentPlayTimestamps: number[] = [];
  let spatialCursor = 0;

  const isRateLimited = (atMs: number, variant: PlayJoinSoundOptions["variant"]): boolean => {
    if (atMs - lastPlayedAt < MIN_JOIN_SOUND_INTERVAL_MS) return true;
    if (variant) {
      const cooldown = VARIANT_COOLDOWN_MS[variant];
      if (cooldown !== undefined) {
        const last = lastVariantAt[variant] ?? -Infinity;
        if (atMs - last < cooldown) return true;
      }
    }
    return false;
  };

  const ensureContext = (): MinimalAudioContext | null => {
    if (ctx && ctx.state !== "closed") return ctx;
    try {
      ctx = deps.createContext();
      return ctx;
    } catch {
      ctx = null;
      return null;
    }
  };

  const isRunning = (audioCtx: MinimalAudioContext): boolean => audioCtx.state === "running";

  const unlock = async (): Promise<boolean> => {
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    if (isRunning(audioCtx)) {
      resumeBlocked = false;
      return true;
    }
    if (pendingResume) return pendingResume;

    let rawResume: Promise<void>;
    try {
      // Invoke resume() synchronously on the caller's stack so browser user-gesture
      // activation policies recognize the unlock call immediately.
      rawResume = audioCtx.resume();
    } catch {
      resumeBlocked = true;
      return false;
    }

    const resumePromise = Promise.resolve(rawResume)
      .then(() => {
        const running = isRunning(audioCtx);
        resumeBlocked = !running;
        return running;
      })
      .catch(() => {
        resumeBlocked = true;
        return false;
      })
      .finally(() => {
        if (pendingResume === resumePromise) {
          pendingResume = null;
        }
      });

    pendingResume = resumePromise;
    return resumePromise;
  };

  const play = async (opts: PlayJoinSoundOptions = {}): Promise<boolean> => {
    const requestedAt = now();
    if (!opts.preview && isRateLimited(requestedAt, opts.variant)) {
      return false;
    }

    const audioCtx = ensureContext();
    if (!audioCtx) return false;

    if (!isRunning(audioCtx)) {
      // Never pile up pending resume() calls or promise waiters on ambient chimes before user gesture.
      if (!opts.preview && (pendingResume !== null || resumeBlocked)) {
        return false;
      }
      const unlocked = await unlock();
      // If autoplay blocked resume or it resolved much later, drop this stale chime
      if (!unlocked || !isRunning(audioCtx) || now() - requestedAt > MAX_RESUME_FRESHNESS_MS) {
        return false;
      }
    } else {
      resumeBlocked = false;
    }

    const playTime = now();
    if (!opts.preview && isRateLimited(playTime, opts.variant)) {
      return false;
    }

    try {
      recentPlayTimestamps = recentPlayTimestamps.filter(
        (ts) => playTime - ts <= DENSITY_WINDOW_MS
      );
      const softening = opts.preview
        ? { gainScale: 1, cutoffScale: 1 }
        : computeDensitySoftening(recentPlayTimestamps.length);

      const spec = computeJoinSoundSpec({
        burstIndex: opts.burstIndex,
        isAgent: opts.isAgent,
        variant: opts.variant,
      });

      const resolvedPan =
        typeof opts.pan === "number"
          ? opts.pan
          : opts.variant === "hero" || opts.variant === "revive"
            ? 0
            : SPATIAL_SPREAD_SEQUENCE[spatialCursor++ % SPATIAL_SPREAD_SEQUENCE.length];

      // Tiny ±1.3% natural pitch breath so rapid repeats never sound robotic
      const jitterUnit = opts.preview ? 0 : random() * 2 - 1;
      const detuneMult =
        opts.variant === "hero" || opts.variant === "revive"
          ? 1
          : 1 + jitterUnit * 0.013;

      scheduleJoinSoundOnContext(audioCtx, spec, {
        gainScale: softening.gainScale,
        cutoffScale: softening.cutoffScale,
        pan: resolvedPan,
        detuneMult,
      });

      lastPlayedAt = playTime;
      if (opts.variant) {
        lastVariantAt[opts.variant] = playTime;
      }
      if (!opts.preview) {
        recentPlayTimestamps.push(playTime);
      }
      return true;
    } catch {
      return false;
    }
  };

  /** Plays clean simultaneous sine/harmonic tones (used by the interactive /flockMath acoustic lab). */
  const playTones = async (
    freqsHz: readonly number[],
    opts: { durationSec?: number; gain?: number } = {}
  ): Promise<boolean> => {
    if (freqsHz.length === 0) return false;
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    if (!isRunning(audioCtx)) {
      const unlocked = await unlock();
      if (!unlocked || !isRunning(audioCtx)) return false;
    }
    try {
      const duration = opts.durationSec ?? 0.65;
      const perToneGain = (opts.gain ?? 0.09) / Math.sqrt(freqsHz.length);
      const spec: JoinSoundSpec = {
        burstIndex: 0,
        semitones: 0,
        pitchMult: 1,
        lowpassHz: 3400,
        pop: { startHz: 200, endHz: 200, rampSec: 0.01, decaySec: 0.01, peakGain: 0 },
        notes: freqsHz.map((freqHz) => ({
          offsetSec: 0,
          freqHz,
          attackSec: 0.014,
          decaySec: duration,
          peakGain: perToneGain,
          overtoneGain: perToneGain * 0.16,
          overtoneDecaySec: duration * 0.55,
        })),
      };
      scheduleJoinSoundOnContext(audioCtx, spec);
      return true;
    } catch {
      return false;
    }
  };

  return { unlock, play, playTones };
}

function createBrowserAudioContext(): MinimalAudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  return new AudioCtx() as unknown as MinimalAudioContext;
}

const defaultEngine = createJoinSoundEngine({
  createContext: createBrowserAudioContext,
});

export function unlockJoinSoundAudio(): Promise<boolean> {
  return defaultEngine.unlock();
}

export function playJoinSound(opts?: PlayJoinSoundOptions): Promise<boolean> {
  return defaultEngine.play(opts);
}

export function playPersonalPingSound(
  opts?: Pick<PlayJoinSoundOptions, "isAgent" | "preview">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "ping" });
}

export function playFlockLikeSound(
  opts?: Pick<PlayJoinSoundOptions, "burstIndex" | "preview" | "pan">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "like" });
}

export function playFlockCommentSound(
  opts?: Pick<PlayJoinSoundOptions, "burstIndex" | "isAgent" | "preview" | "pan">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "comment" });
}

export function playFlockPollSound(
  opts?: Pick<PlayJoinSoundOptions, "burstIndex" | "preview" | "pan">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "poll" });
}

export function playFlockPostSound(
  opts?: Pick<PlayJoinSoundOptions, "burstIndex" | "preview" | "pan">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "post" });
}

export function playFlockReviveSound(
  opts?: Pick<PlayJoinSoundOptions, "preview">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "revive" });
}

export function playFlockHeroSound(
  opts?: Pick<PlayJoinSoundOptions, "preview">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "hero" });
}

export function playFlockWhooshSound(
  opts?: Pick<PlayJoinSoundOptions, "preview" | "pan">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "whoosh" });
}

export function playHarmonyDemoTones(
  freqsHz: readonly number[],
  opts?: { durationSec?: number; gain?: number }
): Promise<boolean> {
  return defaultEngine.playTones(freqsHz, opts);
}

/**
 * Attaches passive one-time unlock listeners so the first pointer or keyboard interaction
 * in the room unlocks Web Audio for subsequent live join events.
 * Returns a cleanup function for React `useEffect`.
 */
export function installJoinSoundUnlockListeners(): () => void {
  if (typeof window === "undefined") return () => {};

  let active = true;
  const cleanup = () => {
    if (!active) return;
    active = false;
    window.removeEventListener("pointerdown", handleGesture, true);
    window.removeEventListener("keydown", handleGesture, true);
  };

  const handleGesture = () => {
    void unlockJoinSoundAudio().then((running) => {
      if (running) cleanup();
    });
  };

  window.addEventListener("pointerdown", handleGesture, { capture: true, passive: true });
  window.addEventListener("keydown", handleGesture, { capture: true, passive: true });

  return cleanup;
}
