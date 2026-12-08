import { encodePollOption } from "./polls";
import {
  MAX_SLOT_VOTERS,
  type AuthorColorId,
  type PublicSlotView,
  type PublicVoter,
} from "./types";

export interface DemoPersona {
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId: string;
  isAgent: boolean;
}

export const DEMO_ME: DemoPersona = {
  authorId: "demo-you",
  displayName: "You",
  colorId: "cobalt",
  avatarId: "otter",
  isAgent: false,
};

export const DEMO_PERSONAS: readonly DemoPersona[] = [
  { authorId: "p-maya", displayName: "Maya Lin", colorId: "terracotta", avatarId: "fox", isAgent: false },
  { authorId: "p-devon", displayName: "Devon Park", colorId: "cobalt", avatarId: "bear", isAgent: false },
  { authorId: "p-sara", displayName: "Sara Chen", colorId: "emerald", avatarId: "cat", isAgent: false },
  { authorId: "p-leo", displayName: "Leo Vance", colorId: "amber", avatarId: "dog", isAgent: false },
  { authorId: "p-priya", displayName: "Priya Rao", colorId: "plum", avatarId: "owl", isAgent: false },
  { authorId: "p-kenji", displayName: "Kenji Sato", colorId: "teal", avatarId: "frog", isAgent: false },
  { authorId: "p-elena", displayName: "Elena Cruz", colorId: "crimson", avatarId: "bunny", isAgent: false },
  { authorId: "p-marcus", displayName: "Marcus Cole", colorId: "indigo", avatarId: "wolf", isAgent: false },
  { authorId: "p-nora", displayName: "Nora Bell", colorId: "olive", avatarId: "koala", isAgent: false },
  { authorId: "p-tomas", displayName: "Tomas Novak", colorId: "magenta", avatarId: "panda", isAgent: false },
  { authorId: "p-hana", displayName: "Hana Kim", colorId: "ochre", avatarId: "penguin", isAgent: false },
  { authorId: "p-bot-scout", displayName: "signal-bot", colorId: "teal", avatarId: "bot-spark", isAgent: true },
  { authorId: "p-bot-atlas", displayName: "atlas-ai", colorId: "indigo", avatarId: "bot-orbit", isAgent: true },
];

const DEMO_REPLY_LINES = [
  "Completely agree — keeping rank changes on a 3.5s cadence makes scanning 10x calmer.",
  "Just tested this on mobile too, the dual-layer ripple feels way cleaner than neon glows.",
  "Wait, what happens if 40 people heart the same card at once? Let's test Storm mode!",
  "Love how the #1 Hero card needs an 18% margin to flip so you never lose your place reading.",
  "The Live Activity rail coalescing burst likes into a single row saves so much noise.",
  "Hot take: polls shouldn't trigger floating hearts — subtle water ripples feel much more natural.",
  "That older thread just jumped back up from Earlier after two replies. Revival math works!",
  "Curious how auto-pace behaves when we switch between calm Q&A and rapid keynote reactions.",
  "Can we ship this before Friday's town hall? We're expecting ~150 people live.",
  "The marimba + bubble pop audio throttling keeps bursts pleasant instead of chaotic.",
  "Bookmarking /flockMath — super rare to see a ranking model explained transparently.",
  "Notice how typing in the drawer doesn't lag the stage grid even during a storm.",
];

const DEMO_NEW_POST_LINES = [
  "Live check-in from the workshop: what's the #1 friction point in your team's live Q&A right now?",
  "Just noticed how older high-like threads stay warm much longer thanks to logarithmic staying power.",
  "Quick design debate: should the Hero card show 3 inline replies or stay strictly at 2?",
  "Drop your favorite keyboard shortcut or workflow trick for running a 200-person live room.",
  "Testing a fresh thread drop during heavy traffic — watch where it slots in relative to #1 Hero!",
  "Anyone else listening with live sounds on? The pentatonic pitch climb on bursts is weirdly satisfying.",
  "Idea: let hosts bookmark standout threads into the AI recap right from the Flock drawer.",
  "Comparing Flock Mode vs standard chronological feed during high-velocity brainstorms — night and day.",
];

interface SeedThreadSpec {
  id: string;
  authorIdx: number;
  ageMin: number;
  content: string;
  likes: number;
  lastLikeMinAgo: number;
  pollOptions?: Array<{ label: string; votes: number }>;
  replies?: Array<{ authorIdx: number; ageMin: number; content: string; likes?: number }>;
}

const SEED_SPECS: readonly SeedThreadSpec[] = [
  {
    id: "demo-t1",
    authorIdx: 0,
    ageMin: 18,
    content:
      "Welcome to the Flock Mode live sandbox! Hit Play below to simulate real-time crowd pressure — watch dual-timescale heat, 18% Hero inertia, calm 3.5s re-ranking, and Live Activity coalescing work together.",
    likes: 16,
    lastLikeMinAgo: 0.4,
    replies: [
      {
        authorIdx: 1,
        ageMin: 9,
        content: "Try switching speed to Storm 8x and clicking +Revive to see an Earlier post surge back onto the stage.",
        likes: 3,
      },
      {
        authorIdx: 11,
        ageMin: 4,
        content: "Auto-pace is currently calibrating τ_fast from the median gap of the last 28 room events.",
        likes: 2,
      },
      {
        authorIdx: 2,
        ageMin: 1.2,
        content: "You can also click any card to open the drawer, like posts, vote in polls, or post your own reply.",
      },
    ],
  },
  {
    id: "demo-t2",
    authorIdx: 3,
    ageMin: 11,
    content: "Which Flock Mode cue gives you the best peripheral awareness during a busy live session?",
    likes: 7,
    lastLikeMinAgo: 1.1,
    pollOptions: [
      { label: "Dual-layer water ripple on new replies", votes: 14 },
      { label: "Floating hearts on root likes", votes: 11 },
      { label: "Coalesced Live Activity rail on the right", votes: 9 },
      { label: "Subtle acoustic marimba & pop chimes", votes: 6 },
    ],
    replies: [
      {
        authorIdx: 4,
        ageMin: 3.5,
        content: "Water ripple + coalesced rail is the sweet spot — zero visual fatigue.",
      },
    ],
  },
  {
    id: "demo-t3",
    authorIdx: 5,
    ageMin: 6,
    content:
      "Stress-testing the 16-card Active Stage cap right now. Overflow threads settle cleanly into Earlier so the stage never turns into an endless wall.",
    likes: 8,
    lastLikeMinAgo: 0.8,
    replies: [
      {
        authorIdx: 6,
        ageMin: 2.4,
        content: "And Earlier paginates at 24 rows with a one-click Show all button.",
        likes: 1,
      },
      {
        authorIdx: 7,
        ageMin: 1.5,
        content: "Scroll down during a Storm burst too — FLIP now uses document coordinates so cards never teleport.",
      },
    ],
  },
  {
    id: "demo-t4",
    authorIdx: 2,
    ageMin: 14,
    content:
      "Notice the difference between liking a post vs. liking a reply inside the drawer: root likes bubble hearts on the card's Like button, while reply likes send a gentle ripple.",
    likes: 6,
    lastLikeMinAgo: 2.1,
    replies: [
      {
        authorIdx: 8,
        ageMin: 5,
        content: "Super glad the card Like count and drawer Like count now match 1-to-1 too.",
        likes: 2,
      },
    ],
  },
  {
    id: "demo-t5",
    authorIdx: 12,
    ageMin: 8,
    content:
      "Summary of the anti-spam math: each participant's n-th action in a thread scales by 1/√n, and multi-voice breadth B = 1 + 0.22·ln(1 + uniqueAuthors) rewards genuine flocking over solo monologues.",
    likes: 5,
    lastLikeMinAgo: 2.6,
    replies: [
      {
        authorIdx: 9,
        ageMin: 3,
        content: "Check /flockMath for the live slider simulator comparing solo spam vs community replies.",
      },
    ],
  },
  {
    id: "demo-t6",
    authorIdx: 6,
    ageMin: 16,
    content: "What room size should we optimize the default Flock pace for next?",
    likes: 4,
    lastLikeMinAgo: 4.5,
    pollOptions: [
      { label: "Small workshops (10–30 people)", votes: 8 },
      { label: "All-hands & meetups (50–200)", votes: 15 },
      { label: "Multi-day async communities", votes: 7 },
    ],
  },
  {
    id: "demo-t7",
    authorIdx: 7,
    ageMin: 21,
    content: "Typing indicators now nudge heat gently (capped at +1.2) without faking 'active just now' timestamps if someone closes their tab mid-sentence.",
    likes: 4,
    lastLikeMinAgo: 5.2,
  },
  {
    id: "demo-t8",
    authorIdx: 10,
    ageMin: 13,
    content: "Sound design tip: turn on the volume button in the top-right header before hitting Storm 8x — Flock chimes stay rate-limited so it never turns into noise.",
    likes: 3,
    lastLikeMinAgo: 3.1,
  },
  {
    id: "demo-t9",
    authorIdx: 4,
    ageMin: 24,
    content: "Anyone testing dark mode? The hairline ripples and subtle card depth look crisp on both themes.",
    likes: 3,
    lastLikeMinAgo: 7.4,
  },
  {
    id: "demo-t10",
    authorIdx: 8,
    ageMin: 29,
    content: "Quick shoutout to deterministic adjacent-promotion hysteresis — zero comparator cycles regardless of input order.",
    likes: 3,
    lastLikeMinAgo: 9.0,
  },
  {
    id: "demo-t11",
    authorIdx: 9,
    ageMin: 32,
    content: "Pro tip: hit the +Like Burst button in the dock to see 8 simultaneous likes coalesce into a single Live Activity row.",
    likes: 2,
    lastLikeMinAgo: 11.5,
  },
  {
    id: "demo-t12",
    authorIdx: 1,
    ageMin: 36,
    content: "How fast does a quiet unengaged post settle into Earlier? In Normal pace (τ_fast = 18m), usually within ~25–30 minutes.",
    likes: 2,
    lastLikeMinAgo: 15.0,
  },
  // Older / Settled Earlier (Ember) threads ready to be revived!
  {
    id: "demo-e1",
    authorIdx: 0,
    ageMin: 95,
    content: "Earlier brainstorm: should Flock rooms support a read-only spectator embed for livestreams and conference screens?",
    likes: 2,
    lastLikeMinAgo: 80,
  },
  {
    id: "demo-e2",
    authorIdx: 5,
    ageMin: 110,
    content: "Archive note from the morning kickoff: collecting everyone's top questions for the afternoon Q&A panel.",
    likes: 1,
    lastLikeMinAgo: 95,
  },
  {
    id: "demo-e3",
    authorIdx: 3,
    ageMin: 125,
    content: "Earlier idea: keyboard shortcuts (J/K to focus cards, L to like, R to open reply drawer).",
    likes: 1,
    lastLikeMinAgo: 108,
  },
  {
    id: "demo-e4",
    authorIdx: 6,
    ageMin: 140,
    content: "Settled thread: comparing Hawkes-style event decay vs Reddit Hot vs Hacker News gravity.",
    likes: 2,
    lastLikeMinAgo: 120,
  },
  {
    id: "demo-e5",
    authorIdx: 10,
    ageMin: 155,
    content: "Morning coffee poll winner was iced oat cortado — keeping this settled down in Earlier unless someone revives the debate!",
    likes: 1,
    lastLikeMinAgo: 138,
  },
  {
    id: "demo-e6",
    authorIdx: 2,
    ageMin: 170,
    content: "Earlier design exploration: colorless surface distortion vs hairline acoustic wave rings.",
    likes: 1,
    lastLikeMinAgo: 150,
  },
];

function makeVoters(
  count: number,
  nowMs: number,
  createdMs: number,
  lastVoteMs: number,
  seedOffset: number
): { voters: PublicVoter[]; recentVoteAts: string[] } {
  const voters: PublicVoter[] = [];
  const recentVoteAts: string[] = [];
  const total = Math.max(0, count);
  for (let i = 0; i < Math.min(total, 20); i++) {
    const frac = total <= 1 ? 1 : i / Math.max(1, Math.min(total, 20) - 1);
    const ts = Math.min(nowMs, Math.round(lastVoteMs - frac * Math.max(60_000, lastVoteMs - createdMs) * 0.75));
    const iso = new Date(ts).toISOString();
    recentVoteAts.push(iso);
    if (i < MAX_SLOT_VOTERS) {
      const persona = DEMO_PERSONAS[(seedOffset + i) % DEMO_PERSONAS.length];
      voters.push({
        authorId: persona.authorId,
        displayName: persona.displayName,
        colorId: persona.colorId,
        avatarId: persona.avatarId,
        isAgent: persona.isAgent,
        votedAt: iso,
      });
    }
  }
  return { voters, recentVoteAts };
}

export function createInitialDemoSlots(nowMs: number): PublicSlotView[] {
  const slots: PublicSlotView[] = [];

  SEED_SPECS.forEach((spec, idx) => {
    const author = DEMO_PERSONAS[spec.authorIdx % DEMO_PERSONAS.length];
    const createdMs = nowMs - spec.ageMin * 60_000;
    const createdIso = new Date(createdMs).toISOString();
    const lastLikeMs = nowMs - spec.lastLikeMinAgo * 60_000;
    const { voters, recentVoteAts } = makeVoters(
      spec.likes,
      nowMs,
      createdMs,
      lastLikeMs,
      idx * 3 + 1
    );

    slots.push({
      id: spec.id,
      authorId: author.authorId,
      displayName: author.displayName,
      colorId: author.colorId,
      avatarId: author.avatarId,
      content: spec.content,
      originalContent: null,
      parentId: null,
      editedAt: null,
      isPublished: true,
      contentLength: spec.content.length,
      isMasked: false,
      isMine: false,
      isHost: idx === 0,
      isAgent: author.isAgent,
      isHidden: false,
      voteCount: spec.likes,
      votedByMe: false,
      voters,
      recentVoteAts,
      createdAt: createdIso,
      updatedAt: createdIso,
    });

    if (spec.pollOptions) {
      spec.pollOptions.forEach((opt, optIdx) => {
        const optContent = encodePollOption(opt.label);
        const optCreatedMs = createdMs + (optIdx + 1) * 1000;
        const optIso = new Date(optCreatedMs).toISOString();
        const optVotes = makeVoters(
          opt.votes,
          nowMs,
          optCreatedMs,
          nowMs - (1.5 + optIdx * 0.8) * 60_000,
          idx * 5 + optIdx * 2
        );
        slots.push({
          id: `${spec.id}:opt:${optIdx}`,
          authorId: author.authorId,
          displayName: author.displayName,
          colorId: author.colorId,
          avatarId: author.avatarId,
          content: optContent,
          originalContent: null,
          parentId: spec.id,
          editedAt: null,
          isPublished: true,
          contentLength: optContent.length,
          isMasked: false,
          isMine: false,
          isHost: idx === 0,
          isAgent: author.isAgent,
          isHidden: false,
          voteCount: opt.votes,
          votedByMe: false,
          voters: optVotes.voters,
          recentVoteAts: optVotes.recentVoteAts,
          createdAt: optIso,
          updatedAt: optIso,
        });
      });
    }

    if (spec.replies) {
      spec.replies.forEach((rep, repIdx) => {
        const repAuthor = DEMO_PERSONAS[rep.authorIdx % DEMO_PERSONAS.length];
        const repMs = nowMs - rep.ageMin * 60_000;
        const repIso = new Date(repMs).toISOString();
        const repLikes = rep.likes ?? 0;
        const repVotes = makeVoters(repLikes, nowMs, repMs, repMs + 30_000, idx + repIdx + 4);
        slots.push({
          id: `${spec.id}:rep:${repIdx}`,
          authorId: repAuthor.authorId,
          displayName: repAuthor.displayName,
          colorId: repAuthor.colorId,
          avatarId: repAuthor.avatarId,
          content: rep.content,
          originalContent: null,
          parentId: spec.id,
          editedAt: null,
          isPublished: true,
          contentLength: rep.content.length,
          isMasked: false,
          isMine: false,
          isHost: false,
          isAgent: repAuthor.isAgent,
          isHidden: false,
          voteCount: repLikes,
          votedByMe: false,
          voters: repVotes.voters,
          recentVoteAts: repVotes.recentVoteAts,
          createdAt: repIso,
          updatedAt: repIso,
        });
      });
    }
  });

  return slots;
}

export function pickRandomPersona(excludeAuthorId?: string): DemoPersona {
  const pool = excludeAuthorId
    ? DEMO_PERSONAS.filter((p) => p.authorId !== excludeAuthorId)
    : DEMO_PERSONAS;
  return pool[Math.floor(Math.random() * pool.length)] ?? DEMO_PERSONAS[0];
}

export function pickDemoReplyContent(seq: number): string {
  return DEMO_REPLY_LINES[seq % DEMO_REPLY_LINES.length];
}

export function pickDemoNewPostContent(seq: number): string {
  return DEMO_NEW_POST_LINES[seq % DEMO_NEW_POST_LINES.length];
}
