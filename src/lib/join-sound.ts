/**
 * Procedural Web Audio "pop-in" chime played when participants join a Popflock room.
 *
 * Acoustic design:
 *  1. Soft upward bubble-pop transient (organic tactile "popped in" feel)
 *  2. Warm two-note ascending marimba/bell interval routed through a gentle lowpass
 *     filter (D5 -> A5 for humans, E5 -> C6 with subtle crystalline overtone for AI agents)
 *  3. Pentatonic pitch progression when multiple participants join in a burst
 *
 * Autoplay safety:
 *  - Never schedules oscillators while `AudioContext.state !== "running"`, preventing
 *    queued sounds from piling up and blasting simultaneously on a later click.
 *  - Installs lightweight passive gesture listeners to unlock audio on first interaction.
 */

export const PENTATONIC_SEMITONE_STEPS = [0, 2, 4, 7, 9, 12] as const;
export const MIN_JOIN_SOUND_INTERVAL_MS = 55;
export const MAX_RESUME_FRESHNESS_MS = 350;

export interface PlayJoinSoundOptions {
  /** Zero-based index when multiple participants join in the same sync batch. */
  burstIndex?: number;
  /** Subtle brighter timbre for AI agent participants. */
  isAgent?: boolean;
  /** Bypass rapid-fire rate limiting (e.g., when previewing on explicit unmute click). */
  preview?: boolean;
  /** Acoustic profile: room join pop-in, personal ping, or Flock like/comment pulse. */
  variant?: "join" | "ping" | "like" | "comment";
}

export interface JoinSoundSpec {
  burstIndex: number;
  semitones: number;
  pitchMult: number;
  lowpassHz: number;
  pop: {
    startHz: number;
    endHz: number;
    rampSec: number;
    decaySec: number;
    peakGain: number;
  };
  notes: readonly [
    {
      offsetSec: number;
      freqHz: number;
      decaySec: number;
      peakGain: number;
      overtoneGain: number;
      overtoneDecaySec: number;
    },
    {
      offsetSec: number;
      freqHz: number;
      decaySec: number;
      peakGain: number;
      overtoneGain: number;
      overtoneDecaySec: number;
    },
  ];
}

export function computeJoinSoundSpec(
  opts: Pick<PlayJoinSoundOptions, "burstIndex" | "isAgent" | "variant"> = {}
): JoinSoundSpec {
  const isAgent = Boolean(opts.isAgent);

  if (opts.variant === "like") {
    // Airy upward waterdrop/bubble pop for bubbling hearts — gentle, short, pentatonic-stepped
    const rawIdx = Number.isFinite(opts.burstIndex) ? Math.floor(opts.burstIndex ?? 0) : 0;
    const burstIndex = Math.min(Math.max(0, rawIdx), PENTATONIC_SEMITONE_STEPS.length - 1);
    const semitones = PENTATONIC_SEMITONE_STEPS[burstIndex];
    const pitchMult = Math.pow(2, semitones / 12);
    const gainScale = 1 / (1 + burstIndex * 0.12);
    return {
      burstIndex,
      semitones,
      pitchMult,
      lowpassHz: 3800,
      pop: {
        startHz: 340 * pitchMult,
        endHz: 860 * pitchMult,
        rampSec: 0.036,
        decaySec: 0.055,
        peakGain: 0.075 * gainScale,
      },
      notes: [
        {
          offsetSec: 0.014,
          freqHz: 698.46 * pitchMult, // F5 soft bubble shimmer
          decaySec: 0.12,
          peakGain: 0.048 * gainScale,
          overtoneGain: 0.012 * gainScale,
          overtoneDecaySec: 0.06,
        },
        {
          offsetSec: 0.052,
          freqHz: 1046.5 * pitchMult, // C6 light sparkle
          decaySec: 0.16,
          peakGain: 0.042 * gainScale,
          overtoneGain: 0.01 * gainScale,
          overtoneDecaySec: 0.07,
        },
      ],
    };
  }

  if (opts.variant === "comment") {
    // Warm acoustic wood-marimba double tap for incoming comments/replies
    const rawIdx = Number.isFinite(opts.burstIndex) ? Math.floor(opts.burstIndex ?? 0) : 0;
    const burstIndex = Math.min(Math.max(0, rawIdx), PENTATONIC_SEMITONE_STEPS.length - 1);
    const semitones = PENTATONIC_SEMITONE_STEPS[burstIndex];
    const pitchMult = Math.pow(2, semitones / 12);
    const gainScale = 1 / (1 + burstIndex * 0.1);
    const note1Hz = (isAgent ? 523.25 : 440.0) * pitchMult; // C5 (bot) or A4 (human)
    const note2Hz = (isAgent ? 783.99 : 659.25) * pitchMult; // G5 (bot) or E5 (human)
    return {
      burstIndex,
      semitones,
      pitchMult,
      lowpassHz: isAgent ? 3600 : 2600,
      pop: {
        startHz: 210 * pitchMult,
        endHz: 420 * pitchMult,
        rampSec: 0.018,
        decaySec: 0.032,
        peakGain: 0.065 * gainScale,
      },
      notes: [
        {
          offsetSec: 0.008,
          freqHz: note1Hz,
          decaySec: 0.17,
          peakGain: 0.072 * gainScale,
          overtoneGain: 0.014 * gainScale,
          overtoneDecaySec: 0.08,
        },
        {
          offsetSec: 0.072,
          freqHz: note2Hz,
          decaySec: 0.24,
          peakGain: 0.082 * gainScale,
          overtoneGain: (isAgent ? 0.022 : 0.014) * gainScale,
          overtoneDecaySec: 0.11,
        },
      ],
    };
  }

  if (opts.variant === "ping") {
    // Softer, distinct personal chime (G5 -> B5 warm bell, subtle D6 shimmer for bot replies)
    // with minimal pop transient so replies/@mentions are unmistakably gentler than room joins.
    const note1Hz = isAgent ? 880.0 : 783.99; // A5 (bot reply) or G5 (human reply/mention)
    const note2Hz = isAgent ? 1174.66 : 987.77; // D6 (bot reply) or B5 (human reply/mention)
    return {
      burstIndex: 0,
      semitones: 0,
      pitchMult: 1,
      lowpassHz: isAgent ? 4200 : 3200,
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
          peakGain: 0.085,
          overtoneGain: 0.016,
          overtoneDecaySec: 0.11,
        },
        {
          offsetSec: 0.105,
          freqHz: note2Hz,
          decaySec: 0.34,
          peakGain: 0.095,
          overtoneGain: isAgent ? 0.026 : 0.018,
          overtoneDecaySec: 0.16,
        },
      ],
    };
  }

  const rawIndex = Number.isFinite(opts.burstIndex) ? Math.floor(opts.burstIndex ?? 0) : 0;
  const burstIndex = Math.min(Math.max(0, rawIndex), PENTATONIC_SEMITONE_STEPS.length - 1);
  const semitones = PENTATONIC_SEMITONE_STEPS[burstIndex];
  const pitchMult = Math.pow(2, semitones / 12);
  const burstGainScale = 1 / (1 + burstIndex * 0.08);

  const note1Hz = (isAgent ? 659.25 : 587.33) * pitchMult; // E5 (agent) or D5 (human)
  const note2Hz = (isAgent ? 1046.5 : 880.0) * pitchMult; // C6 (agent) or A5 (human)

  return {
    burstIndex,
    semitones,
    pitchMult,
    lowpassHz: isAgent ? 4600 : 3400,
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
  start(when?: number): void;
  stop(when?: number): void;
}

export interface MinimalAudioContext {
  readonly state: AudioContextState;
  readonly currentTime: number;
  readonly destination: MinimalAudioNode;
  resume(): Promise<void>;
  createGain(): MinimalGainNode;
  createBiquadFilter(): MinimalFilterNode;
  createOscillator(): MinimalOscillatorNode;
}

export function scheduleJoinSoundOnContext(
  ctx: MinimalAudioContext,
  spec: JoinSoundSpec
): void {
  const t0 = ctx.currentTime + 0.005;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(spec.lowpassHz, t0);
  filter.Q.setValueAtTime(0.7, t0);
  filter.connect(ctx.destination);

  // 1. Tactile bubble-pop transient
  const popOsc = ctx.createOscillator();
  const popGain = ctx.createGain();
  popOsc.type = "sine";
  popOsc.frequency.setValueAtTime(spec.pop.startHz, t0);
  popOsc.frequency.exponentialRampToValueAtTime(spec.pop.endHz, t0 + spec.pop.rampSec);

  popGain.gain.setValueAtTime(0.0001, t0);
  popGain.gain.linearRampToValueAtTime(spec.pop.peakGain, t0 + 0.004);
  popGain.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.pop.decaySec);

  popOsc.connect(popGain);
  popGain.connect(filter);
  popOsc.start(t0);
  popOsc.stop(t0 + spec.pop.decaySec + 0.01);

  // 2. Warm two-note ascending chime with soft 2nd harmonic body
  for (const note of spec.notes) {
    const start = t0 + note.offsetSec;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(note.freqHz, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(note.peakGain, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.decaySec);

    osc.connect(gain);
    gain.connect(filter);
    osc.start(start);
    osc.stop(start + note.decaySec + 0.015);

    // Subtle 2nd harmonic gives woody marimba/bell warmth without harshness
    const overtone = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    overtone.type = "sine";
    overtone.frequency.setValueAtTime(note.freqHz * 2, start);

    overtoneGain.gain.setValueAtTime(0.0001, start);
    overtoneGain.gain.linearRampToValueAtTime(note.overtoneGain, start + 0.005);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + note.overtoneDecaySec);

    overtone.connect(overtoneGain);
    overtoneGain.connect(filter);
    overtone.start(start);
    overtone.stop(start + note.overtoneDecaySec + 0.015);
  }
}

export interface JoinSoundEngine {
  unlock(): Promise<boolean>;
  play(opts?: PlayJoinSoundOptions): Promise<boolean>;
}

export function createJoinSoundEngine(deps: {
  createContext: () => MinimalAudioContext | null;
  now?: () => number;
}): JoinSoundEngine {
  const now = deps.now ?? (() => Date.now());
  let ctx: MinimalAudioContext | null = null;
  let lastPlayedAt = -Infinity;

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
    if (isRunning(audioCtx)) return true;
    try {
      await audioCtx.resume();
      return isRunning(audioCtx);
    } catch {
      return false;
    }
  };

  const play = async (opts: PlayJoinSoundOptions = {}): Promise<boolean> => {
    const requestedAt = now();
    if (!opts.preview && requestedAt - lastPlayedAt < MIN_JOIN_SOUND_INTERVAL_MS) {
      return false;
    }

    const audioCtx = ensureContext();
    if (!audioCtx) return false;

    if (!isRunning(audioCtx)) {
      try {
        await audioCtx.resume();
      } catch {
        return false;
      }
      // If autoplay blocked resume or it resolved much later, drop this stale chime
      if (!isRunning(audioCtx) || now() - requestedAt > MAX_RESUME_FRESHNESS_MS) {
        return false;
      }
    }

    const playTime = now();
    if (!opts.preview && playTime - lastPlayedAt < MIN_JOIN_SOUND_INTERVAL_MS) {
      return false;
    }

    try {
      const spec = computeJoinSoundSpec({
        burstIndex: opts.burstIndex,
        isAgent: opts.isAgent,
        variant: opts.variant,
      });
      scheduleJoinSoundOnContext(audioCtx, spec);
      lastPlayedAt = playTime;
      return true;
    } catch {
      return false;
    }
  };

  return { unlock, play };
}

function createBrowserAudioContext(): MinimalAudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  return new AudioCtx();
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
  opts?: Pick<PlayJoinSoundOptions, "burstIndex" | "preview">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "like" });
}

export function playFlockCommentSound(
  opts?: Pick<PlayJoinSoundOptions, "burstIndex" | "isAgent" | "preview">
): Promise<boolean> {
  return defaultEngine.play({ ...opts, variant: "comment" });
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
