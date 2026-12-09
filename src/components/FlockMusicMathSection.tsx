"use client";

import React, { useId, useMemo, useState } from "react";
import { Music, Sparkles, Volume2 } from "lucide-react";
import { useChartWidth } from "./FlockMathCharts";
import {
  buildAreaUnderPath,
  buildMonotoneSplinePath,
  buildPolylinePath,
  computeTooltipAnchor,
  createLinearScale,
  type Point2D,
} from "@/lib/chart-geometry";
import {
  MathDisplay,
  MFn,
  MFrac,
  MGroup,
  MOp,
  MPow,
  MTerm,
  MVar,
} from "./MathTypeset";
import {
  computeDensitySoftening,
  D_MAJOR_PENTATONIC_HZ,
  playFlockCommentSound,
  playFlockHeroSound,
  playFlockLikeSound,
  playFlockPollSound,
  playFlockPostSound,
  playFlockReviveSound,
  playFlockWhooshSound,
  playHarmonyDemoTones,
  unlockJoinSoundAudio,
} from "@/lib/join-sound";

interface ScaleBar {
  label: string;
  hz: number;
  semitones: number;
  ratioLabel: string;
  color: string;
}

const PENTATONIC_BARS: readonly ScaleBar[] = [
  {
    label: "D5",
    hz: D_MAJOR_PENTATONIC_HZ.D5,
    semitones: 0,
    ratioLabel: "1 : 1",
    color: "#B37024",
  },
  {
    label: "E5",
    hz: D_MAJOR_PENTATONIC_HZ.E5,
    semitones: 2,
    ratioLabel: "9 : 8",
    color: "#B8563E",
  },
  {
    label: "F♯5",
    hz: D_MAJOR_PENTATONIC_HZ.Fs5,
    semitones: 4,
    ratioLabel: "5 : 4",
    color: "#A44E63",
  },
  {
    label: "A5",
    hz: D_MAJOR_PENTATONIC_HZ.A5,
    semitones: 7,
    ratioLabel: "3 : 2",
    color: "#6F588C",
  },
  {
    label: "B5",
    hz: D_MAJOR_PENTATONIC_HZ.B5,
    semitones: 9,
    ratioLabel: "5 : 3",
    color: "#347391",
  },
  {
    label: "D6",
    hz: D_MAJOR_PENTATONIC_HZ.D6,
    semitones: 12,
    ratioLabel: "2 : 1",
    color: "#2A7D66",
  },
];

type IntervalKey = "fifth" | "fourth" | "octave" | "clash";

interface IntervalSpec {
  key: IntervalKey;
  titleEn: string;
  titleZh: string;
  notesLabel: string;
  ratioLabel: string;
  ratioNum: number;
  freq1: number;
  freq2: number;
  consonant: boolean;
  descEn: string;
  descZh: string;
}

const INTERVALS: readonly IntervalSpec[] = [
  {
    key: "fifth",
    titleEn: "Perfect Fifth",
    titleZh: "纯五度",
    notesLabel: "D5 + A5",
    ratioLabel: "3 : 2",
    ratioNum: 1.5,
    freq1: D_MAJOR_PENTATONIC_HZ.D5,
    freq2: D_MAJOR_PENTATONIC_HZ.A5,
    consonant: true,
    descEn:
      "Every 2 waves of D5 line up cleanly with 3 waves of A5 — smooth, open, and super calm. Used for replies, joins, and Hero crowns.",
    descZh:
      "D5 每振动 2 次，A5 刚好振动 3 次，波峰整齐对齐，听起来开阔平稳。用于回复、加入与焦点加冕。",
  },
  {
    key: "fourth",
    titleEn: "Perfect Fourth",
    titleZh: "纯四度",
    notesLabel: "F♯5 + B5",
    ratioLabel: "4 : 3",
    ratioNum: 4 / 3,
    freq1: D_MAJOR_PENTATONIC_HZ.Fs5,
    freq2: D_MAJOR_PENTATONIC_HZ.B5,
    consonant: true,
    descEn:
      "4 waves against 3 waves lock into a bright, airy sparkle — used for bubbling Like waterdrops so they float lightly above replies.",
    descZh:
      "4 次与 3 次波形清亮咬合，像水滴跃起一样通透轻盈——点赞泡泡正是使用纯四度。",
  },
  {
    key: "octave",
    titleEn: "Octave",
    titleZh: "纯八度",
    notesLabel: "D5 + D6",
    ratioLabel: "2 : 1",
    ratioNum: 2,
    freq1: D_MAJOR_PENTATONIC_HZ.D5,
    freq2: D_MAJOR_PENTATONIC_HZ.D6,
    consonant: true,
    descEn:
      "Exact 2× doubling! Every crest matches perfectly, giving revivals and hero blooms their warm vertical lift.",
    descZh:
      "频率精准翻倍（2:1）！每个波峰完美重合，给老帖复活与焦点绽放带来温暖的上扬感。",
  },
  {
    key: "clash",
    titleEn: "Minor 2nd (Avoided!)",
    titleZh: "小二度（刻意避开）",
    notesLabel: "D5 + D♯5",
    ratioLabel: "16 : 15",
    ratioNum: 16 / 15,
    freq1: D_MAJOR_PENTATONIC_HZ.D5,
    freq2: 622.25,
    consonant: false,
    descEn:
      "15 vs. 16 waves drift slightly out of step, creating loud-quiet 'beating' wobbles that sound tense. Pentatonic removes these trap notes!",
    descZh:
      "15 与 16 的频率太接近而不断错位，产生刺耳的“拍频”抖动。五声音阶天然剔除了这些半音陷阱！",
  },
];

export function FlockMusicMathSection({ isZh }: { isZh: boolean }) {
  const uid = useId().replace(/:/g, "");
  const { ref: waveContainerRef, width: waveWidth } = useChartWidth(680);
  const { ref: stormContainerRef, width: stormWidth } = useChartWidth(440);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [intervalKey, setIntervalKey] = useState<IntervalKey>("fifth");
  const [stormCount, setStormCount] = useState<number>(6);

  const selectedInterval =
    INTERVALS.find((item) => item.key === intervalKey) ?? INTERVALS[0];

  const handlePlayScaleBar = (bar: ScaleBar) => {
    setActiveNote(bar.label);
    void unlockJoinSoundAudio().then(() =>
      playHarmonyDemoTones([bar.hz], { durationSec: 0.55, gain: 0.1 })
    );
    window.setTimeout(() => {
      setActiveNote((prev) => (prev === bar.label ? null : prev));
    }, 360);
  };

  const handlePlayInterval = (spec: IntervalSpec) => {
    setIntervalKey(spec.key);
    void unlockJoinSoundAudio().then(() =>
      playHarmonyDemoTones([spec.freq1, spec.freq2], { durationSec: 0.9, gain: 0.11 })
    );
  };

  const handlePlayEvent = (id: string, fn: () => Promise<boolean>) => {
    setActiveEventId(id);
    void unlockJoinSoundAudio().then(() => fn());
    window.setTimeout(() => {
      setActiveEventId((prev) => (prev === id ? null : prev));
    }, 420);
  };

  const handlePlayCrowdFlurry = () => {
    setActiveEventId("flurry");
    void unlockJoinSoundAudio().then(() => {
      void playFlockPostSound({ preview: true, pan: -0.28 });
      window.setTimeout(() => void playFlockLikeSound({ preview: true, burstIndex: 0, pan: 0.22 }), 140);
      window.setTimeout(() => void playFlockPollSound({ preview: true, burstIndex: 1, pan: -0.14 }), 270);
      window.setTimeout(() => void playFlockCommentSound({ preview: true, burstIndex: 2, pan: 0.3 }), 410);
      window.setTimeout(() => void playFlockLikeSound({ preview: true, burstIndex: 3, pan: -0.2 }), 540);
      window.setTimeout(() => void playFlockReviveSound({ preview: true }), 690);
    });
    window.setTimeout(() => {
      setActiveEventId((prev) => (prev === "flurry" ? null : prev));
    }, 1150);
  };

  // Pixel-accurate SVG geometry for Wave Interference Lab (top separate + bottom superposition)
  const waveTopH = 104;
  const waveBotH = 122;
  const wavePadX = 14;

  const waveGeometry = useMemo(() => {
    const plotW = Math.max(80, waveWidth - wavePadX * 2);
    const midTop = waveTopH / 2;
    const midBot = waveBotH / 2;
    const ampTop = 34;
    const ampSum = 22;
    const samples = 320;
    const baseCycles = selectedInterval.consonant ? 4 : 15;
    const ratio = selectedInterval.ratioNum;

    const pts1: Point2D[] = [];
    const pts2: Point2D[] = [];
    const ptsSum: Point2D[] = [];
    const envTop: Point2D[] = [];
    const envBot: Point2D[] = [];

    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const x = wavePadX + u * plotW;
      const phase1 = u * baseCycles * Math.PI * 2;
      const phase2 = u * baseCycles * ratio * Math.PI * 2;
      pts1.push({ x, y: midTop - Math.sin(phase1) * ampTop });
      pts2.push({ x, y: midTop - Math.sin(phase2) * ampTop });
      ptsSum.push({ x, y: midBot - (Math.sin(phase1) + Math.sin(phase2)) * ampSum });

      if (!selectedInterval.consonant) {
        // Exact acoustic beating amplitude envelope: 2 * |cos(pi * (f2 - f1) * t)|
        const beat = Math.abs(Math.cos(0.5 * (phase2 - phase1))) * 2 * ampSum;
        envTop.push({ x, y: midBot - beat });
        envBot.push({ x, y: midBot + beat });
      }
    }

    // Harmonic phase-lock x positions where both waves return to 0 together
    const lockStepCycles =
      selectedInterval.key === "octave"
        ? 1
        : selectedInterval.key === "fifth"
          ? 2
          : selectedInterval.key === "fourth"
            ? 3
            : null;
    const lockXs: number[] = [];
    if (lockStepCycles !== null) {
      for (let c = 0; c <= baseCycles; c += lockStepCycles) {
        lockXs.push(wavePadX + (c / baseCycles) * plotW);
      }
    }

    const sumLine = buildPolylinePath(ptsSum);
    return {
      path1: buildPolylinePath(pts1),
      path2: buildPolylinePath(pts2),
      pathSum: sumLine,
      areaSum: buildAreaUnderPath(sumLine, wavePadX, wavePadX + plotW, midBot),
      envTopPath: envTop.length > 0 ? buildPolylinePath(envTop) : "",
      envBotPath: envBot.length > 0 ? buildPolylinePath(envBot) : "",
      lockXs,
      plotLeft: wavePadX,
      plotRight: wavePadX + plotW,
      midTop,
      midBot,
    };
  }, [selectedInterval, waveWidth]);

  // Pixel-accurate SVG geometry for Storm Auto-Softening (n = 0..16 events in 3s)
  const stormH = 188;
  const stormPad = { top: 20, right: 18, bottom: 28, left: 42 };
  const stormChart = useMemo(() => {
    const maxN = 16;
    const plotLeft = stormPad.left;
    const plotRight = Math.max(plotLeft + 40, stormWidth - stormPad.right);
    const plotTop = stormPad.top;
    const plotBottom = stormH - stormPad.bottom;

    const xScale = createLinearScale([0, maxN], [plotLeft, plotRight]);
    const yScale = createLinearScale([0.52, 1.04], [plotBottom, plotTop]);

    const gainPts: Point2D[] = [];
    const cutoffPts: Point2D[] = [];

    for (let n = 0; n <= maxN; n++) {
      const s = computeDensitySoftening(n);
      const x = xScale.map(n);
      gainPts.push({ x, y: yScale.map(s.gainScale) });
      cutoffPts.push({ x, y: yScale.map(s.cutoffScale) });
    }

    const gainLine = buildMonotoneSplinePath(gainPts);
    const cutoffLine = buildMonotoneSplinePath(cutoffPts);
    const current = computeDensitySoftening(stormCount);
    const curX = xScale.map(stormCount);

    return {
      xScale,
      yScale,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      gainPath: gainLine,
      gainArea: buildAreaUnderPath(gainLine, plotLeft, plotRight, plotBottom),
      cutoffPath: cutoffLine,
      current,
      curX,
      curYGain: yScale.map(current.gainScale),
      curYCut: yScale.map(current.cutoffScale),
      kneeX: xScale.map(3),
      tooltipPos: computeTooltipAnchor(curX, stormWidth, 146, 12),
      maxN,
    };
  }, [stormCount, stormWidth, stormPad.bottom, stormPad.left, stormPad.right, stormPad.top]);

  const soundboardEvents = [
    {
      id: "like",
      label: isZh ? "点赞泡泡" : "Like Drop",
      notes: "F♯5 → B5",
      badge: "4:3",
      accent: "text-[var(--math-terracotta)]",
      activeClass: "border-[var(--math-terracotta-border)] bg-[var(--math-terracotta-bg)]",
      dot: "bg-[var(--math-terracotta-stroke)]",
      desc: isZh ? "轻盈水滴跃升" : "Airy waterdrop bubble",
      play: () => playFlockLikeSound({ preview: true, burstIndex: 0 }),
    },
    {
      id: "comment",
      label: isZh ? "新评论" : "New Reply",
      notes: "A4 → E5",
      badge: "3:2",
      accent: "text-[var(--math-ochre)]",
      activeClass: "border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)]",
      dot: "bg-[var(--math-ochre-stroke)]",
      desc: isZh ? "温润木琴双击" : "Warm wood-marimba tap",
      play: () => playFlockCommentSound({ preview: true, isAgent: false }),
    },
    {
      id: "bot",
      label: isZh ? "AI 回复" : "Bot Reply",
      notes: "B4 → F♯5",
      badge: "3:2",
      accent: "text-[var(--math-plum)]",
      activeClass: "border-[var(--math-plum-border)] bg-[var(--math-plum-bg)]",
      dot: "bg-[var(--math-plum-stroke)]",
      desc: isZh ? "清亮高泛音木琴" : "Crystalline fifth chime",
      play: () => playFlockCommentSound({ preview: true, isAgent: true }),
    },
    {
      id: "poll",
      label: isZh ? "投票勾选" : "Poll Vote",
      notes: "D5 · A5",
      badge: "55ms",
      accent: "text-[var(--math-sage)]",
      activeClass: "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)]",
      dot: "bg-[var(--math-sage-stroke)]",
      desc: isZh ? "干脆木质咔嗒" : "Crisp wooden detent",
      play: () => playFlockPollSound({ preview: true }),
    },
    {
      id: "post",
      label: isZh ? "新帖落地" : "New Drop",
      notes: "168→92Hz + D5",
      badge: "Felt",
      accent: "text-[var(--math-cerulean)]",
      activeClass: "border-[var(--math-cerulean-border)] bg-[var(--math-cerulean-bg)]",
      dot: "bg-[var(--math-cerulean-stroke)]",
      desc: isZh ? "柔软毛毡落卡声" : "Soft felt card thump",
      play: () => playFlockPostSound({ preview: true }),
    },
    {
      id: "revive",
      label: isZh ? "老帖复活" : "Ember Revival",
      notes: "D4 → A4 → D5",
      badge: "Swell",
      accent: "text-[var(--math-sage)]",
      activeClass: "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)]",
      dot: "bg-[var(--math-sage-stroke)]",
      desc: isZh ? "滤波渐开竖琴琶音" : "Opening-filter harp rise",
      play: () => playFlockReviveSound({ preview: true }),
    },
    {
      id: "hero",
      label: isZh ? "焦点易主" : "Hero Crown",
      notes: "D4 + A4 + D5",
      badge: "Bowl",
      accent: "text-[var(--math-ochre)]",
      activeClass: "border-[var(--math-ochre-border)] bg-[var(--math-ochre-bg)]",
      dot: "bg-[var(--math-ochre-stroke)]",
      desc: isZh ? "慢起音颂钵和弦" : "Singing-bowl open fifth",
      play: () => playFlockHeroSound({ preview: true }),
    },
    {
      id: "whoosh",
      label: isZh ? "卡片滑移" : "Rank Glide",
      notes: "380 → 940Hz",
      badge: "Air",
      accent: "text-[var(--ink-secondary)]",
      activeClass: "border-[var(--border-strong)] bg-[var(--bg-subtle)]",
      dot: "bg-[var(--math-slate)]",
      desc: isZh ? "轻拂空气沙沙声" : "Brushed-air silk whisper",
      play: () => playFlockWhooshSound({ preview: true }),
    },
  ];

  return (
    <section id="crowd-music" className="scroll-mt-24 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono-code inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">
            <Music className="size-3.5 text-[var(--math-sage)]" />
            07 · {isZh ? "群潮声景数学" : "The Music of the Crowd"}
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">
            {isZh
              ? "为什么满屏互动叠加在一起，依然像风铃一样悦耳？"
              : "Why Overlapping Crowd Sounds Blend Like a Wind Chime"}
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-[var(--ink-secondary)]">
            {isZh
              ? "Flock Mode 是一个共享公共舞台。所有实时音效都在浏览器里用 Web Audio 纯数学实时合成，并锁定在同一个 D 大调五声音阶中——点下面任意按钮试试听！"
              : "Flock Mode is a shared live board. Every sound is synthesized mathematically in real time with Web Audio and tuned to one D-Major Pentatonic scale—click anything below to hear the math!"}
          </p>
        </div>

        <button
          type="button"
          onClick={handlePlayCrowdFlurry}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-sm transition active:scale-[0.98] ${
            activeEventId === "flurry"
              ? "bg-[var(--math-sage-stroke)] text-white"
              : "bg-[var(--accent-ink)] text-[var(--accent-contrast)] hover:opacity-90"
          }`}
        >
          <Sparkles
            className={`size-3.5 ${
              activeEventId === "flurry" ? "text-white" : "text-[var(--math-ochre)]"
            }`}
          />
          {isZh ? "试听一段群潮合奏" : "Play Live Crowd Flurry"}
        </button>
      </div>

      {/* 7A. Interactive Flock Soundboard */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[var(--ink-primary)]">
            {isZh ? "全局事件音效台（点击试听）" : "Interactive Flock Soundboard (Click to Hear)"}
          </h3>
          <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
            Key: D Major Pentatonic
          </span>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {soundboardEvents.map((ev) => {
            const isLit = activeEventId === ev.id;
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => handlePlayEvent(ev.id, ev.play)}
                className={`group flex flex-col items-start rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                  isLit
                    ? `${ev.activeClass} -translate-y-0.5`
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:bg-[var(--bg-card)]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--ink-primary)]">
                    <span className={`h-2 w-2 rounded-full ${ev.dot}`} />
                    {ev.label}
                  </span>
                  <span className="font-mono-code rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--ink-muted)]">
                    {ev.badge}
                  </span>
                </div>
                <span className={`font-mono-code mt-1.5 text-[11px] font-semibold ${ev.accent}`}>
                  {ev.notes}
                </span>
                <span className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                  {ev.desc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 7B. 12-TET Pitch Staircase (Playable Kalimba / Xylophone) */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              {isZh ? "1. 音高阶梯：指数乘法造就悦耳音阶" : "1. The Pitch Staircase: Why Multiplying Makes Music"}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              {isZh
                ? "把频率翻倍（×2）会刚好升高一个八度。我们把八度平分成 12 个半音，只挑出最和谐的 5 个台阶 [0, 2, 4, 7, 9, 12]——点下面的彩色琴键听听看！"
                : "Doubling a frequency (×2) climbs one octave. Splitting an octave into 12 equal steps and picking only steps [0, 2, 4, 7, 9, 12] builds the D-Major Pentatonic xylophone—tap any bar!"}
            </p>
          </div>
        </div>

        <MathDisplay size="lg">
          <MTerm color="teal" caption={isZh ? "目标频率" : "note pitch"} soft>
            <MVar>f</MVar>
            <MGroup>
              <MVar>n</MVar>
            </MGroup>
          </MTerm>
          <MOp>=</MOp>
          <MTerm color="amber" caption={isZh ? "基准音 D5 = 587Hz" : "base D5 (587 Hz)"}>
            <MVar sub="0">f</MVar>
          </MTerm>
          <MOp>×</MOp>
          <MTerm color="violet" caption={isZh ? "半音阶跃 n ∈ {0,2,4,7,9,12}" : "pentatonic step n"}>
            <MPow
              base={<span className="font-semibold">2</span>}
              exp={<MFrac num={<MVar>n</MVar>} den={<span>12</span>} compact />}
            />
          </MTerm>
        </MathDisplay>

        {/* Playable Satin-Toned Xylophone Bars */}
        <div className="grid grid-cols-3 gap-2.5 pt-2 sm:grid-cols-6">
          {PENTATONIC_BARS.map((bar, idx) => {
            const heightPct = 52 + idx * 9.5;
            const isPlaying = activeNote === bar.label;
            return (
              <button
                key={bar.label}
                type="button"
                onClick={() => handlePlayScaleBar(bar)}
                className="group flex h-44 flex-col justify-end rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2 text-center transition hover:border-[var(--border-strong)]"
              >
                <div className="mb-1.5 font-mono-code text-[10px] font-semibold text-[var(--ink-muted)]">
                  n = {bar.semitones}
                </div>
                <div
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: bar.color,
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22)",
                  }}
                  className={`flex w-full flex-col items-center justify-between rounded-lg p-2 text-[#faf9f6] shadow-sm transition-transform duration-150 ${
                    isPlaying ? "scale-[1.04] brightness-110" : "group-hover:scale-[1.02]"
                  }`}
                >
                  <span className="font-mono-code rounded-full bg-black/20 px-1.5 py-0.5 text-[9.5px] font-semibold">
                    {bar.ratioLabel}
                  </span>
                  <div>
                    <div className="text-base font-bold leading-none">{bar.label}</div>
                    <div className="font-mono-code mt-1 text-[10px] opacity-90">
                      {Math.round(bar.hz)} Hz
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 7C. Wave Interference Lab: Why Simple Ratios Sound Sweet & Semitones Clash */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              {isZh ? "2. 声波叠加实验室：和谐 vs. 刺耳的秘密" : "2. Wave Lab: Why Simple Ratios Sound Sweet & Half-Steps Clash"}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              {isZh
                ? "声音是空气中的正弦波。两个音同时响起时，声波会直接相加。对比看看纯五度（3:2）与小二度（16:15）的叠加形状！"
                : "Sound is a sine wave in air. When two notes ring together, their waves add up. Compare the clean braid of 3:2 against the bumpy wobble of a 16:15 clash!"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => handlePlayInterval(selectedInterval)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            <Volume2 className="size-3.5 text-[var(--math-plum)]" />
            {isZh ? `试听 ${selectedInterval.notesLabel}` : `Hear ${selectedInterval.notesLabel}`}
          </button>
        </div>

        {/* Interval Switcher Pills */}
        <div className="flex flex-wrap gap-2">
          {INTERVALS.map((spec) => {
            const active = spec.key === selectedInterval.key;
            return (
              <button
                key={spec.key}
                type="button"
                onClick={() => handlePlayInterval(spec)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? spec.consonant
                      ? "border-[var(--math-sage-border)] bg-[var(--math-sage-bg)] text-[var(--math-sage)]"
                      : "border-[var(--math-terracotta-border)] bg-[var(--math-terracotta-bg)] text-[var(--math-terracotta)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span>{isZh ? spec.titleZh : spec.titleEn}</span>
                <span className="font-mono-code text-[10.5px] opacity-80">
                  {spec.ratioLabel}
                </span>
              </button>
            );
          })}
        </div>

        <MathDisplay size="md">
          <MTerm color={selectedInterval.consonant ? "emerald" : "rose"} soft>
            <MVar>y</MVar>
            <MGroup>
              <MVar>t</MVar>
            </MGroup>
          </MTerm>
          <MOp>=</MOp>
          <MTerm color="amber">
            <MFn>sin</MFn>
            <MGroup>
              2π<MVar sub="1">f</MVar>
              <MVar>t</MVar>
            </MGroup>
          </MTerm>
          <MOp>+</MOp>
          <MTerm color="sky">
            <MFn>sin</MFn>
            <MGroup>
              2π<MVar sub="2">f</MVar>
              <MVar>t</MVar>
            </MGroup>
          </MTerm>
          <MOp>·</MOp>
          <MTerm color="violet" soft>
            <MFrac num={<MVar sub="2">f</MVar>} den={<MVar sub="1">f</MVar>} compact />
            <MOp>=</MOp>
            <span>{selectedInterval.ratioLabel}</span>
          </MTerm>
        </MathDisplay>

        {/* Wave Interference Dual-Lane Visual (pixel-accurate SVG with phase-lock & beat envelope) */}
        <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70">
          {/* Top lane: two separate waves */}
          <div className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono-code font-semibold text-[var(--ink-secondary)]">
                {isZh ? "两条独立声波" : "Two separate waves"} ({selectedInterval.notesLabel})
              </span>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-ochre-stroke)]" />
                  f₁ ({Math.round(selectedInterval.freq1)} Hz)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-cerulean-stroke)]" />
                  f₂ ({Math.round(selectedInterval.freq2)} Hz)
                </span>
                {selectedInterval.consonant && (
                  <span className="inline-flex items-center gap-1.5 text-[var(--math-sage)]">
                    <span className="h-2 w-2 rotate-45 bg-[var(--math-sage-stroke)]" />
                    {isZh ? "周期对齐点" : "Phase lock"}
                  </span>
                )}
              </div>
            </div>

            <div
              ref={waveContainerRef}
              className="relative w-full overflow-hidden rounded-lg border border-[var(--border-hairline)]/70 bg-[var(--bg-card)]/70"
              style={{ height: waveTopH }}
            >
              <svg
                width={waveWidth}
                height={waveTopH}
                viewBox={`0 0 ${waveWidth} ${waveTopH}`}
                className="block"
                role="img"
                aria-label="Two separate sine waves"
              >
                <line
                  x1={waveGeometry.plotLeft}
                  x2={waveGeometry.plotRight}
                  y1={waveGeometry.midTop}
                  y2={waveGeometry.midTop}
                  stroke="var(--border-strong)"
                  strokeOpacity={0.35}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                {/* Phase-lock vertical rhythm markers on consonant intervals */}
                {waveGeometry.lockXs.map((lx, idx) => (
                  <g key={idx}>
                    <line
                      x1={lx}
                      x2={lx}
                      y1={10}
                      y2={waveTopH - 10}
                      stroke="var(--math-sage-stroke)"
                      strokeOpacity={0.28}
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                    <rect
                      x={lx - 3}
                      y={waveGeometry.midTop - 3}
                      width={6}
                      height={6}
                      transform={`rotate(45 ${lx} ${waveGeometry.midTop})`}
                      fill="var(--math-sage-stroke)"
                    />
                  </g>
                ))}
                <path
                  d={waveGeometry.path1}
                  fill="none"
                  stroke="var(--math-ochre-stroke)"
                  strokeWidth={2.2}
                  strokeOpacity={0.92}
                  strokeLinecap="round"
                />
                <path
                  d={waveGeometry.path2}
                  fill="none"
                  stroke="var(--math-cerulean-stroke)"
                  strokeWidth={2.2}
                  strokeOpacity={0.92}
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>

          {/* Bottom lane: combined sum wave */}
          <div className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                className={`font-mono-code font-semibold ${
                  selectedInterval.consonant
                    ? "text-[var(--math-sage)]"
                    : "text-[var(--math-terracotta)]"
                }`}
              >
                {selectedInterval.consonant
                  ? isZh
                    ? "叠加波形：整齐重复 → 悦耳和谐"
                    : "Combined wave: clean repeating pattern → consonant!"
                  : isZh
                    ? "叠加波形：虚线包络忽大忽小“拍频” → 刺耳冲突"
                    : "Combined wave: dashed beating envelope swells → harsh clash!"}
              </span>
              <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                y(t) = sin₁ + sin₂
              </span>
            </div>

            <div
              className="relative w-full overflow-hidden rounded-lg border border-[var(--border-hairline)]/70 bg-[var(--bg-card)]/70"
              style={{ height: waveBotH }}
            >
              <svg
                width={waveWidth}
                height={waveBotH}
                viewBox={`0 0 ${waveWidth} ${waveBotH}`}
                className="block"
                role="img"
                aria-label="Combined harmonic wave superposition"
              >
                <defs>
                  <linearGradient id={`${uid}-wave-sum`} x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={
                        selectedInterval.consonant
                          ? "var(--math-sage-stroke)"
                          : "var(--math-terracotta-stroke)"
                      }
                      stopOpacity="0.16"
                    />
                    <stop
                      offset="50%"
                      stopColor={
                        selectedInterval.consonant
                          ? "var(--math-sage-stroke)"
                          : "var(--math-terracotta-stroke)"
                      }
                      stopOpacity="0.02"
                    />
                    <stop
                      offset="100%"
                      stopColor={
                        selectedInterval.consonant
                          ? "var(--math-sage-stroke)"
                          : "var(--math-terracotta-stroke)"
                      }
                      stopOpacity="0.16"
                    />
                  </linearGradient>
                </defs>

                <line
                  x1={waveGeometry.plotLeft}
                  x2={waveGeometry.plotRight}
                  y1={waveGeometry.midBot}
                  y2={waveGeometry.midBot}
                  stroke="var(--border-strong)"
                  strokeOpacity={0.35}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                {waveGeometry.lockXs.map((lx, idx) => (
                  <line
                    key={idx}
                    x1={lx}
                    x2={lx}
                    y1={10}
                    y2={waveBotH - 10}
                    stroke="var(--math-sage-stroke)"
                    strokeOpacity={0.22}
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                ))}
                <path d={waveGeometry.areaSum} fill={`url(#${uid}-wave-sum)`} />
                <path
                  d={waveGeometry.pathSum}
                  fill="none"
                  stroke={
                    selectedInterval.consonant
                      ? "var(--math-sage-stroke)"
                      : "var(--math-terracotta-stroke)"
                  }
                  strokeWidth={2.3}
                  strokeLinecap="round"
                />
                {/* Acoustic beating amplitude envelope on Minor 2nd clash */}
                {!selectedInterval.consonant && waveGeometry.envTopPath && (
                  <>
                    <path
                      d={waveGeometry.envTopPath}
                      fill="none"
                      stroke="var(--math-terracotta-stroke)"
                      strokeOpacity={0.55}
                      strokeDasharray="5 4"
                      strokeWidth={1.6}
                    />
                    <path
                      d={waveGeometry.envBotPath}
                      fill="none"
                      stroke="var(--math-terracotta-stroke)"
                      strokeOpacity={0.55}
                      strokeDasharray="5 4"
                      strokeWidth={1.6}
                    />
                  </>
                )}
              </svg>
            </div>
            <p className="pt-0.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {isZh ? selectedInterval.descZh : selectedInterval.descEn}
            </p>
          </div>
        </div>
      </div>

      {/* 7D. Storm Auto-Softening + Stereo Room Stage */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Storm Auto-Softening */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              {isZh ? "3. 高压自动柔化（暴雨变细雨）" : "3. Storm Auto-Softening (Rain, Not Spam)"}
            </h3>
            <span className="font-mono-code rounded-full border border-[var(--math-plum-border)] bg-[var(--math-plum-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--math-plum)]">
              {stormCount} {isZh ? "次 / 3秒" : "events / 3s"}
            </span>
          </div>

          <MathDisplay size="md" className="py-3">
            <MTerm color="violet" soft>
              <MVar sub="gain">g</MVar>
            </MTerm>
            <MOp>=</MOp>
            <MFn>max</MFn>
            <MGroup tall>
              <span>0.58,</span>
              <MFrac
                num={<span>1</span>}
                den={
                  <span>
                    1 + 0.085 · <MFn>max</MFn>(0, <MVar>N</MVar> − 3)
                  </span>
                }
                compact
              />
            </MGroup>
          </MathDisplay>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11.5px] text-[var(--ink-secondary)]">
              <span>{isZh ? "拖动或在图表上滑动，模拟 3 秒内事件数 N" : "Hover the chart or drag recent events in 3s (N)"}</span>
              <span className="font-mono-code font-semibold text-[var(--ink-primary)]">
                {Math.round(stormChart.current.gainScale * 100)}% vol ·{" "}
                {Math.round(stormChart.current.cutoffScale * 100)}% tone
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={16}
              value={stormCount}
              onChange={(e) => setStormCount(Number(e.target.value))}
              className="w-full accent-[var(--ink-primary)]"
            />
          </label>

          <div className="space-y-2.5">
            <div
              ref={stormContainerRef}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const localX = e.clientX - rect.left;
                const n = Math.round(stormChart.xScale.invert(localX));
                setStormCount(Math.max(0, Math.min(stormChart.maxN, n)));
              }}
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const localX = e.clientX - rect.left;
                const n = Math.round(stormChart.xScale.invert(localX));
                setStormCount(Math.max(0, Math.min(stormChart.maxN, n)));
              }}
              className="relative w-full cursor-crosshair select-none rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 touch-none"
              style={{ height: stormH }}
            >
              <svg
                width={stormWidth}
                height={stormH}
                viewBox={`0 0 ${stormWidth} ${stormH}`}
                className="block"
                role="img"
                aria-label="Density auto-softening curve"
              >
                <defs>
                  <linearGradient id={`${uid}-storm-gain`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--math-plum-stroke)" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="var(--math-plum-stroke)" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Exact Y gridlines (100%, 80%, 60%) */}
                {[1.0, 0.8, 0.6].map((val) => {
                  const y = stormChart.yScale.map(val);
                  return (
                    <g key={val}>
                      <line
                        x1={stormChart.plotLeft}
                        x2={stormChart.plotRight}
                        y1={y}
                        y2={y}
                        stroke="var(--border-hairline)"
                        strokeDasharray="3 3"
                        strokeWidth={1}
                      />
                      <text
                        x={stormChart.plotLeft - 8}
                        y={y}
                        textAnchor="end"
                        dominantBaseline="central"
                        fill="var(--ink-muted)"
                        fontSize="10"
                        fontFamily="var(--font-mono, ui-monospace, monospace)"
                      >
                        {Math.round(val * 100)}%
                      </text>
                    </g>
                  );
                })}

                {/* Onset knee marker at N = 3 */}
                <line
                  x1={stormChart.kneeX}
                  x2={stormChart.kneeX}
                  y1={stormChart.plotTop}
                  y2={stormChart.plotBottom}
                  stroke="var(--border-strong)"
                  strokeOpacity={0.6}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />

                {/* Exact X ticks (0, 3, 8, 12, 16) */}
                {[0, 3, 8, 12, 16].map((nVal) => {
                  const x = stormChart.xScale.map(nVal);
                  return (
                    <g key={nVal}>
                      <line
                        x1={x}
                        x2={x}
                        y1={stormChart.plotBottom}
                        y2={stormChart.plotBottom + 4}
                        stroke="var(--border-strong)"
                        strokeWidth={1}
                      />
                      <text
                        x={x}
                        y={stormChart.plotBottom + 17}
                        textAnchor="middle"
                        fill={nVal === 3 ? "var(--math-plum)" : "var(--ink-muted)"}
                        fontWeight={nVal === 3 ? 700 : 500}
                        fontSize="10"
                        fontFamily="var(--font-mono, ui-monospace, monospace)"
                      >
                        {nVal === 3 ? "N=3" : nVal}
                      </text>
                    </g>
                  );
                })}

                <path d={stormChart.gainArea} fill={`url(#${uid}-storm-gain)`} />
                <path
                  d={stormChart.cutoffPath}
                  fill="none"
                  stroke="var(--math-cerulean-stroke)"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
                <path
                  d={stormChart.gainPath}
                  fill="none"
                  stroke="var(--math-plum-stroke)"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />

                {/* Active crosshair + circular dots */}
                <line
                  x1={stormChart.curX}
                  x2={stormChart.curX}
                  y1={stormChart.plotTop}
                  y2={stormChart.plotBottom}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.22}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <circle
                  cx={stormChart.curX}
                  cy={stormChart.curYCut}
                  r={4}
                  fill="var(--math-cerulean-stroke)"
                  stroke="var(--bg-card)"
                  strokeWidth={2}
                />
                <circle
                  cx={stormChart.curX}
                  cy={stormChart.curYGain}
                  r={4.5}
                  fill="var(--math-plum-stroke)"
                  stroke="var(--bg-card)"
                  strokeWidth={2}
                />
              </svg>

              {/* Floating Glass Tooltip */}
              <div
                style={{ left: stormChart.tooltipPos.left, top: 10, width: 146 }}
                className="pointer-events-none absolute rounded-lg border border-[var(--border-strong)]/75 bg-[var(--bg-card)]/92 px-2.5 py-1.5 font-mono-code text-[10.5px] shadow-sm backdrop-blur-md transition-[left] duration-75"
              >
                <div className="mb-1 border-b border-[var(--border-hairline)] pb-0.5 font-bold text-[var(--ink-primary)]">
                  N = {stormCount} {isZh ? "次/3s" : "ev/3s"}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--ink-muted)]">{isZh ? "音量" : "Volume"}</span>
                  <strong className="text-[var(--math-plum)]">
                    {Math.round(stormChart.current.gainScale * 100)}%
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--ink-muted)]">{isZh ? "暖度" : "Warmth"}</span>
                  <strong className="text-[var(--math-cerulean)]">
                    {Math.round(stormChart.current.cutoffScale * 100)}%
                  </strong>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-semibold">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-[var(--math-plum)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-plum-stroke)]" />
                  {isZh ? "音量增益" : "Volume Gain"}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[var(--math-cerulean)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--math-cerulean-stroke)]" />
                  {isZh ? "低通滤镜暖度" : "Lowpass Warmth"}
                </span>
              </div>
              <span className="font-mono-code text-[10px] font-normal text-[var(--ink-muted)]">
                N = {isZh ? "3秒内事件数" : "events in 3s"}
              </span>
            </div>
          </div>
        </div>

        {/* Stereo Room Spread & Micro-Detune */}
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3.5">
          <div>
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">
              {isZh ? "4. 立体声场与 ±1.3% 自然微音差" : "4. Stereo Room Spread & ±1.3% Organic Detune"}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {isZh
                ? "左侧卡片的声音微微偏向左耳（−0.36），右侧偏向右耳（+0.36），焦点与复活居中。每次触发还会加入 ±1.3% 的微小频率呼吸，让连续互动像落在房间四周的雨滴，绝不机械刺耳。"
                : "Cards on the left gently pan left (−0.36), cards on the right pan right (+0.36), and Hero crowns bloom dead-center. Tiny ±1.3% pitch breath makes rapid crowd bursts feel like raindrops across a room instead of a robotic mono click."}
            </p>
          </div>

          {/* Visual Stereo Stage Diagram */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-4">
            <div className="flex items-center justify-between font-mono-code text-[10px] font-semibold text-[var(--ink-muted)]">
              <span>◀ LEFT (−0.38)</span>
              <span>CENTER (0.0)</span>
              <span>RIGHT (+0.38) ▶</span>
            </div>

            <div className="relative mt-3 grid grid-cols-3 gap-2">
              {[
                {
                  label: isZh ? "左列卡片" : "Left card",
                  pan: -0.32,
                  color:
                    "bg-[var(--math-ochre-bg)] border-[var(--math-ochre-border)] text-[var(--math-ochre)]",
                },
                {
                  label: isZh ? "焦点 / 复活" : "Hero / Center",
                  pan: 0,
                  color:
                    "bg-[var(--math-sage-bg)] border-[var(--math-sage-border)] text-[var(--math-sage)]",
                },
                {
                  label: isZh ? "右列卡片" : "Right card",
                  pan: 0.32,
                  color:
                    "bg-[var(--math-cerulean-bg)] border-[var(--math-cerulean-border)] text-[var(--math-cerulean)]",
                },
              ].map((col) => (
                <button
                  key={col.label}
                  type="button"
                  onClick={() =>
                    void unlockJoinSoundAudio().then(() =>
                      playFlockLikeSound({ preview: true, pan: col.pan })
                    )
                  }
                  className={`flex flex-col items-center rounded-xl border px-2 py-3 text-center transition hover:scale-[1.02] active:scale-[0.98] ${col.color}`}
                >
                  <Volume2 className="size-4" />
                  <span className="mt-1.5 text-[11px] font-bold">{col.label}</span>
                  <span className="font-mono-code mt-0.5 text-[10px] opacity-80">
                    pan {col.pan > 0 ? `+${col.pan}` : col.pan}
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-2.5 text-center text-[11px] text-[var(--ink-muted)]">
              {isZh ? "戴上耳机点击左 / 中 / 右卡片感受声场定位" : "Put on headphones and tap Left / Center / Right to hear the stereo field"}
            </p>
          </div>

          <div className="rounded-xl bg-[var(--bg-subtle)]/70 px-3.5 py-2.5 font-mono-code text-[11px] text-[var(--ink-secondary)]">
            {isZh
              ? "防刷屏冷却：点赞/回复/投票/新帖 ≥ 320ms · 复活 ≥ 2.0s · 焦点加冕 ≥ 2.8s · 滑移 ≥ 1.8s"
              : "Cooldowns: Like/Reply/Poll/Drop ≥ 320ms · Revival ≥ 2.0s · Hero ≥ 2.8s · Glide ≥ 1.8s"}
          </div>
        </div>
      </div>
    </section>
  );
}
