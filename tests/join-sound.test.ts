import { describe, expect, it } from "vitest";
import {
  computeJoinSoundSpec,
  createJoinSoundEngine,
  MAX_RESUME_FRESHNESS_MS,
  MIN_JOIN_SOUND_INTERVAL_MS,
  PENTATONIC_SEMITONE_STEPS,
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
    let clock = 1000;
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
});
