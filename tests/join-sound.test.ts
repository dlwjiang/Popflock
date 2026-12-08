import { describe, expect, it } from "vitest";
import {
  computeDensitySoftening,
  computeJoinSoundSpec,
  createJoinSoundEngine,
  D_MAJOR_PENTATONIC_HZ,
  MAX_RESUME_FRESHNESS_MS,
  MAX_STEREO_PAN,
  MIN_FLOCK_SOUND_INTERVAL_MS,
  MIN_HERO_SOUND_INTERVAL_MS,
  MIN_JOIN_SOUND_INTERVAL_MS,
  MIN_REVIVE_SOUND_INTERVAL_MS,
  PENTATONIC_SEMITONE_STEPS,
  type MinimalAudioBufferSourceNode,
  type MinimalAudioContext,
  type MinimalAudioParam,
  type MinimalFilterNode,
  type MinimalGainNode,
  type MinimalOscillatorNode,
} from "@/lib/join-sound";

function makeParam(): MinimalAudioParam & { calls: Array<[string, number, number]> } {
  const calls: Array<[string, number, number]> = [];
  return {
    calls,
    setValueAtTime(v, t) {
      calls.push(["set", v, t]);
    },
    linearRampToValueAtTime(v, t) {
      calls.push(["lin", v, t]);
    },
    exponentialRampToValueAtTime(v, t) {
      calls.push(["exp", v, t]);
    },
  };
}

function makeMockAudioContext(opts: {
  initialState?: AudioContextState;
  resumeToState?: AudioContextState;
  resumeRejects?: boolean;
  onResume?: () => void;
} = {}) {
  let state: AudioContextState = opts.initialState ?? "running";
  const oscillators: Array<{ startAt: number | undefined; stopAt: number | undefined }> = [];
  const filters: Array<{ type: BiquadFilterType }> = [];
  let resumeCalls = 0;

  const destination = { connect: () => {} };

  const ctx: MinimalAudioContext = {
    get state() {
      return state;
    },
    currentTime: 10,
    destination,
    async resume() {
      resumeCalls++;
      opts.onResume?.();
      if (opts.resumeRejects) throw new Error("blocked");
      if (opts.resumeToState) state = opts.resumeToState;
    },
    createGain(): MinimalGainNode {
      return {
        gain: makeParam(),
        connect: () => {},
      };
    },
    createBiquadFilter(): MinimalFilterNode {
      const node: MinimalFilterNode = {
        type: "lowpass",
        frequency: makeParam(),
        Q: makeParam(),
        connect: () => {},
      };
      filters.push(node);
      return node;
    },
    createOscillator(): MinimalOscillatorNode {
      const record: { startAt: number | undefined; stopAt: number | undefined } = {
        startAt: undefined,
        stopAt: undefined,
      };
      oscillators.push(record);
      return {
        type: "sine",
        frequency: makeParam(),
        connect: () => {},
        start(when?: number) {
          record.startAt = when;
        },
        stop(when?: number) {
          record.stopAt = when;
        },
      };
    },
  };

  return {
    ctx,
    oscillators,
    filters,
    get resumeCalls() {
      return resumeCalls;
    },
  };
}

describe("join sound synthesis & autoplay safety", () => {
  it("computes ascending pentatonic pitches across burst joins and clamps out-of-range indices", () => {
    const first = computeJoinSoundSpec({ burstIndex: 0 });
    const third = computeJoinSoundSpec({ burstIndex: 2 });
    const last = computeJoinSoundSpec({ burstIndex: 99 });
    const neg = computeJoinSoundSpec({ burstIndex: -5 });

    expect(neg.burstIndex).toBe(0);
    expect(neg.semitones).toBe(0);
    expect(first.notes[1].freqHz).toBeGreaterThan(first.notes[0].freqHz);
    expect(third.semitones).toBe(PENTATONIC_SEMITONE_STEPS[2]);
    expect(third.notes[0].freqHz).toBeGreaterThan(first.notes[0].freqHz);
    expect(last.burstIndex).toBe(PENTATONIC_SEMITONE_STEPS.length - 1);
    expect(last.semitones).toBe(12);
    expect(last.pitchMult).toBeCloseTo(2, 6);
    // Gentle gain attenuation on bursts prevents clipping
    expect(last.pop.peakGain).toBeLessThan(first.pop.peakGain);
  });

  it("uses a subtly brighter crystalline timbre for AI agents than humans", () => {
    const human = computeJoinSoundSpec({ isAgent: false });
    const agent = computeJoinSoundSpec({ isAgent: true });

    expect(agent.lowpassHz).toBeGreaterThan(human.lowpassHz);
    expect(agent.notes[0].freqHz).toBeGreaterThan(human.notes[0].freqHz);
    expect(agent.notes[1].freqHz).toBeGreaterThan(human.notes[1].freqHz);
    expect(agent.notes[1].overtoneGain).toBeGreaterThan(human.notes[1].overtoneGain);
  });

  it("schedules pop + two harmonic notes with finite start/stop times on a running context", async () => {
    const mock = makeMockAudioContext({ initialState: "running" });
    const clock = 1000;
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => clock,
    });

    const played = await engine.play({ burstIndex: 0, isAgent: false });
    expect(played).toBe(true);
    // 1 pop + 2 notes * (fundamental + 2nd harmonic) = 5 oscillators
    expect(mock.oscillators).toHaveLength(5);
    expect(mock.filters).toHaveLength(1);
    for (const osc of mock.oscillators) {
      expect(osc.startAt).toBeTypeOf("number");
      expect(osc.stopAt).toBeTypeOf("number");
      expect(osc.stopAt!).toBeGreaterThan(osc.startAt!);
    }
  });

  it("never queues stale oscillators when autoplay keeps AudioContext suspended", async () => {
    const mock = makeMockAudioContext({
      initialState: "suspended",
      resumeToState: "suspended",
    });
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => 5000,
    });

    const played = await engine.play();
    expect(played).toBe(false);
    expect(mock.resumeCalls).toBe(1);
    expect(mock.oscillators).toHaveLength(0);
  });

  it("drops stale chimes if AudioContext resume resolves after freshness window", async () => {
    let clock = 1000;
    const mock = makeMockAudioContext({
      initialState: "suspended",
      resumeToState: "running",
      onResume: () => {
        clock += MAX_RESUME_FRESHNESS_MS + 50;
      },
    });
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => clock,
    });

    const played = await engine.play();
    expect(played).toBe(false);
    expect(mock.oscillators).toHaveLength(0);
  });

  it("rate-limits rapid-fire triggers unless preview is requested", async () => {
    const mock = makeMockAudioContext({ initialState: "running" });
    let clock = 2000;
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => clock,
    });

    expect(await engine.play()).toBe(true);
    clock += MIN_JOIN_SOUND_INTERVAL_MS - 10;
    expect(await engine.play()).toBe(false);
    expect(await engine.play({ preview: true })).toBe(true);

    clock += MIN_JOIN_SOUND_INTERVAL_MS + 5;
    expect(await engine.play()).toBe(true);
  });

  it("produces a softer, higher personal ping chime distinct from the room join chime", async () => {
    const joinSpec = computeJoinSoundSpec({ variant: "join" });
    const pingSpec = computeJoinSoundSpec({ variant: "ping" });
    const botPingSpec = computeJoinSoundSpec({ variant: "ping", isAgent: true });

    expect(pingSpec.pop.peakGain).toBeLessThan(joinSpec.pop.peakGain);
    expect(pingSpec.notes[0].freqHz).not.toBeCloseTo(joinSpec.notes[0].freqHz, 1);
    expect(botPingSpec.notes[0].freqHz).toBeGreaterThan(pingSpec.notes[0].freqHz);

    const mock = makeMockAudioContext({ initialState: "running" });
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => 5000,
    });
    expect(await engine.play({ variant: "ping" })).toBe(true);
    expect(mock.oscillators.length).toBeGreaterThanOrEqual(2);
  });

  it("synthesizes distinct airy bubble-pop like and acoustic marimba comment specs for Flock Mode", async () => {
    const likeSpec = computeJoinSoundSpec({ variant: "like", burstIndex: 1 });
    const commentSpec = computeJoinSoundSpec({ variant: "comment" });
    const botCommentSpec = computeJoinSoundSpec({ variant: "comment", isAgent: true });

    expect(likeSpec.pop.endHz).toBeGreaterThan(likeSpec.pop.startHz * 2);
    expect(likeSpec.notes[1].freqHz).toBeGreaterThan(likeSpec.notes[0].freqHz);
    expect(botCommentSpec.notes[0].freqHz).toBeGreaterThan(commentSpec.notes[0].freqHz);

    const mock = makeMockAudioContext({ initialState: "running" });
    let clock = 8000;
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => clock,
    });
    expect(await engine.play({ variant: "like" })).toBe(true);
    clock += MIN_JOIN_SOUND_INTERVAL_MS + 10;
    expect(await engine.play({ variant: "comment", isAgent: true })).toBe(true);
    expect(mock.oscillators.length).toBeGreaterThanOrEqual(4);
  });

  it("throttles rapid repeated Flock like/comment bursts using MIN_FLOCK_SOUND_INTERVAL_MS", async () => {
    const mock = makeMockAudioContext({ initialState: "running" });
    let clock = 12_000;
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => clock,
    });

    expect(await engine.play({ variant: "like" })).toBe(true);
    clock += MIN_JOIN_SOUND_INTERVAL_MS + 20;
    // Still inside 320ms Flock cooldown for repeated likes
    expect(await engine.play({ variant: "like" })).toBe(false);
    // Once MIN_FLOCK_SOUND_INTERVAL_MS elapses, next like chime plays cleanly
    clock += MIN_FLOCK_SOUND_INTERVAL_MS;
    expect(await engine.play({ variant: "like" })).toBe(true);
  });

  it("synthesizes poll, post, revive, hero, and whoosh variants all harmonized in D Major Pentatonic", async () => {
    const likeSpec = computeJoinSoundSpec({ variant: "like" });
    const pollSpec = computeJoinSoundSpec({ variant: "poll" });
    const postSpec = computeJoinSoundSpec({ variant: "post" });
    const reviveSpec = computeJoinSoundSpec({ variant: "revive" });
    const heroSpec = computeJoinSoundSpec({ variant: "hero" });
    const whooshSpec = computeJoinSoundSpec({ variant: "whoosh" });

    // All tonal Flock sounds stay inside D Major Pentatonic (F#5->B5 for like, D5->A5 for poll, D4->A4->D5 for revive/hero)
    expect(likeSpec.notes[0].freqHz).toBeCloseTo(D_MAJOR_PENTATONIC_HZ.Fs5, 2);
    expect(likeSpec.notes[1].freqHz).toBeCloseTo(D_MAJOR_PENTATONIC_HZ.B5, 2);
    expect(pollSpec.notes[0].freqHz).toBeCloseTo(D_MAJOR_PENTATONIC_HZ.D5, 2);
    expect(pollSpec.notes[0].decaySec).toBeLessThan(0.08); // dry tactile wood click
    expect(postSpec.pop.endHz).toBeLessThan(postSpec.pop.startHz); // downward felt thump
    expect(reviveSpec.notes).toHaveLength(3);
    expect(reviveSpec.lowpassEndHz).toBeGreaterThan(reviveSpec.lowpassHz);
    expect(heroSpec.notes).toHaveLength(3);
    expect(heroSpec.notes[0].attackSec).toBeGreaterThanOrEqual(0.03); // slow singing-bowl attack
    expect(whooshSpec.noiseBrush).toBeDefined();

    // Verify long cooldowns on rare transitions (revive & hero)
    const mock = makeMockAudioContext({ initialState: "running" });
    let clock = 20_000;
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => clock,
    });
    expect(await engine.play({ variant: "revive" })).toBe(true);
    clock += MIN_REVIVE_SOUND_INTERVAL_MS - 100;
    expect(await engine.play({ variant: "revive" })).toBe(false);
    clock += 150;
    expect(await engine.play({ variant: "revive" })).toBe(true);

    clock += MIN_JOIN_SOUND_INTERVAL_MS + 10;
    expect(await engine.play({ variant: "hero" })).toBe(true);
    clock += MIN_HERO_SOUND_INTERVAL_MS - 100;
    expect(await engine.play({ variant: "hero" })).toBe(false);
    clock += 150;
    expect(await engine.play({ variant: "hero" })).toBe(true);
  });

  it("softens gain and lowpass cutoff smoothly as rolling 3-second density rises", () => {
    const calm = computeDensitySoftening(1);
    const moderate = computeDensitySoftening(6);
    const storm = computeDensitySoftening(16);

    expect(calm.gainScale).toBe(1);
    expect(calm.cutoffScale).toBe(1);
    expect(moderate.gainScale).toBeLessThan(1);
    expect(moderate.cutoffScale).toBeLessThan(1);
    expect(storm.gainScale).toBeGreaterThanOrEqual(0.58);
    expect(storm.gainScale).toBeLessThan(moderate.gainScale);
    expect(storm.cutoffScale).toBeGreaterThanOrEqual(0.66);
    expect(storm.cutoffScale).toBeLessThan(moderate.cutoffScale);
  });

  it("routes through StereoPannerNode clamped to MAX_STEREO_PAN when available", async () => {
    const mock = makeMockAudioContext({ initialState: "running" });
    const panParams: Array<Array<[string, number, number]>> = [];
    mock.ctx.createStereoPanner = () => {
      const p = makeParam();
      panParams.push(p.calls);
      return { pan: p, connect: () => {} };
    };
    const engine = createJoinSoundEngine({
      createContext: () => mock.ctx,
      now: () => 50_000,
    });
    expect(await engine.play({ variant: "poll", pan: 0.95 })).toBe(true);
    expect(panParams).toHaveLength(1);
    expect(panParams[0][0][1]).toBeCloseTo(MAX_STEREO_PAN, 4);
  });

  it("drops ambient chimes without piling up resume() calls while AudioContext is suspended", async () => {
    let resolveResume!: () => void;
    let state: AudioContextState = "suspended";
    let resumeCalls = 0;
    const base = makeMockAudioContext({ initialState: "suspended" });
    const ctx: MinimalAudioContext = {
      ...base.ctx,
      get state() {
        return state;
      },
      resume() {
        resumeCalls += 1;
        return new Promise<void>((resolve) => {
          resolveResume = () => {
            state = "running";
            resolve();
          };
        });
      },
    };

    const engine = createJoinSoundEngine({
      createContext: () => ctx,
      now: () => 10_000,
    });

    // Fire 1,000 ambient chime requests while resume() is pending — only 1 resume() may be issued
    const pendingPlays = Array.from({ length: 1_000 }, () => engine.play({ variant: "like" }));
    expect(resumeCalls).toBe(1);

    resolveResume();
    await Promise.all(pendingPlays);
    expect(resumeCalls).toBe(1);
  });

  it("caches pink noise buffers across whooshes and disconnects audio nodes on ended", async () => {
    let bufferAllocations = 0;
    let disconnectCount = 0;
    const sources: Array<{ onended?: (() => void) | null }> = [];
    const base = makeMockAudioContext({ initialState: "running" });

    const ctx: MinimalAudioContext = {
      ...base.ctx,
      sampleRate: 44100,
      createGain() {
        return {
          gain: makeParam(),
          connect: () => {},
          disconnect: () => {
            disconnectCount += 1;
          },
        };
      },
      createBiquadFilter() {
        return {
          type: "lowpass",
          frequency: makeParam(),
          Q: makeParam(),
          connect: () => {},
          disconnect: () => {
            disconnectCount += 1;
          },
        };
      },
      createOscillator() {
        const osc: MinimalOscillatorNode = {
          type: "sine",
          frequency: makeParam(),
          connect: () => {},
          disconnect: () => {
            disconnectCount += 1;
          },
          start: () => {},
          stop: () => {},
        };
        sources.push(osc);
        return osc;
      },
      createBuffer(_ch, len) {
        bufferAllocations += 1;
        const arr = new Float32Array(len);
        return { getChannelData: () => arr };
      },
      createBufferSource() {
        const src: MinimalAudioBufferSourceNode = {
          buffer: null,
          connect: () => {},
          disconnect: () => {
            disconnectCount += 1;
          },
          start: () => {},
          stop: () => {},
        };
        sources.push(src);
        return src;
      },
    };

    let clock = 10_000;
    const engine = createJoinSoundEngine({
      createContext: () => ctx,
      now: () => clock,
    });

    expect(await engine.play({ variant: "whoosh" })).toBe(true);
    clock += 5_000;
    expect(await engine.play({ variant: "whoosh" })).toBe(true);
    // Second whoosh reused the cached pink-noise AudioBuffer
    expect(bufferAllocations).toBe(1);

    // Firing onended on the tracked source disposes the voice's nodes
    for (const s of sources) s.onended?.();
    expect(disconnectCount).toBeGreaterThan(0);
  });
});
