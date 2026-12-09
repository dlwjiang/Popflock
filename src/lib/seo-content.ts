import {
  FREE_AI_CALLS_PER_FLOCK,
  FREE_MAX_TTL_HOURS,
  PRO_MAX_TTL_HOURS,
} from "./plans";
import { MAX_ATTACHMENTS_PER_POST } from "./types";

export interface LocalizedText {
  en: string;
  zh: string;
}

export interface FaqItem {
  id: string;
  q: LocalizedText;
  a: LocalizedText;
}

export type ComparisonColumnId =
  | "popflock"
  | "whatsapp"
  | "slack"
  | "discord"
  | "slido";

export interface ComparisonColumn {
  id: ComparisonColumnId;
  label: LocalizedText;
  highlight?: boolean;
}

export interface ComparisonRow {
  id: string;
  feature: LocalizedText;
  values: Record<ComparisonColumnId, LocalizedText>;
}

const PRO_MAX_DAYS = Math.round(PRO_MAX_TTL_HOURS / 24);

/**
 * Concise answer-first definition (58 words in EN) mirrored across `/`,
 * JSON-LD (`Organization` / `WebApplication`), `/llms.txt`, and `/llms-full.txt`.
 */
export const POPFLOCK_DEFINITION_HEADING: LocalizedText = {
  en: "What is Popflock?",
  zh: "什么是 Popflock？",
};

export const POPFLOCK_DEFINITION: LocalizedText = {
  en: `Popflock is an instant, no-signup web app for pop-up group rooms joined via a spoken two-word code or QR code. Built for ephemeral auto-expiring sessions or permanent rooms, it combines live polls, screenshot sharing (up to ${MAX_ATTACHMENTS_PER_POST} per post), smart URL chips, sub-flock links, Blind Mode reveal, Redline edit history, host-published AI Recaps, and an Agent/Bot HTTP API.`,
  zh: `Popflock 是一款免注册的即时快闪群网页应用，报出两个英文单词或投屏扫码即可进房。它同时支持到期自动锁定的临时群与永久房间，内置实时投票、截屏分享（每帖最多 ${MAX_ATTACHMENTS_PER_POST} 张）、智能链接卡片与子群追踪、盲写模式一键揭晓、红线编辑留痕、群主置顶 AI 摘要，以及零 OAuth 的 AI Agent/Bot HTTP 接口。`,
};

/**
 * Canonical list of real shipped Popflock features shared by JSON-LD `featureList`
 * and `/llms.txt` / `/llms-full.txt`.
 */
export const POPFLOCK_FEATURE_LIST: readonly string[] = [
  "Instant no-signup browser rooms joined by a spoken two-word code, a 12-word secret phrase, or Big-Screen QR code",
  "Ephemeral auto-locking rooms (1h to 30 days) or Permanent rooms that stay open indefinitely",
  "Live threaded discussions with color-coded pseudonyms and customizable avatars",
  "Inline 2–4 choice live polls with real-time percentage bars and switchable votes",
  `Screenshot and image sharing (up to ${MAX_ATTACHMENTS_PER_POST} images per post)`,
  "Smart URL preview chips and cross-room sub-flock link tracking (flock:<slug>)",
  "Blind Mode to collect unbiased responses privately before a synchronized host reveal",
  "Transparent Redline edit history showing struck-through original wording alongside revisions",
  "Host-only AI Recaps (organize, summary, action items, handoff) published cleanly at the top of the room",
  "Optional room PIN protection, host moderation, read-only archive export, and secret host backup links",
  "Zero-OAuth AI Agent and Bot HTTP API with Markdown, JSON, SSE live streaming, and /llms.txt discovery",
  "Full bilingual English and Simplified Chinese interface",
] as const;

export const COMPARISON_COLUMNS: readonly ComparisonColumn[] = [
  { id: "popflock", label: { en: "Popflock", zh: "Popflock" }, highlight: true },
  { id: "whatsapp", label: { en: "WhatsApp Groups", zh: "WhatsApp 群组" } },
  { id: "slack", label: { en: "Slack Channels", zh: "Slack 频道" } },
  { id: "discord", label: { en: "Discord Servers", zh: "Discord 服务器" } },
  { id: "slido", label: { en: "Slido / Padlet", zh: "Slido / Padlet" } },
] as const;

export const COMPARISON_ROWS: readonly ComparisonRow[] = [
  {
    id: "no-signup",
    feature: {
      en: "No signup / no phone #",
      zh: "免注册 / 无需手机号",
    },
    values: {
      popflock: {
        en: "Yes — instant browser join",
        zh: "支持 — 浏览器秒进",
      },
      whatsapp: {
        en: "No — phone # & app required",
        zh: "不支持 — 须手机号与 App",
      },
      slack: {
        en: "No — workspace invite & account",
        zh: "不支持 — 须工作区邀请与账号",
      },
      discord: {
        en: "No — account required",
        zh: "不支持 — 须注册账号",
      },
      slido: {
        en: "Guest join; host account required",
        zh: "观众可免登；主持人须账号",
      },
    },
  },
  {
    id: "spoken-code-qr",
    feature: {
      en: "Spoken two-word code + QR join",
      zh: "双词口播地址 + 大屏扫码",
    },
    values: {
      popflock: {
        en: "Yes — phonetic two-word code + Big-Screen QR",
        zh: "支持 — 易读双词地址 + 大屏二维码",
      },
      whatsapp: {
        en: "Invite link / QR only (no spoken code)",
        zh: "仅邀请链接 / 二维码（无口播码）",
      },
      slack: {
        en: "Email or workspace invite link only",
        zh: "仅邮箱或工作区邀请链接",
      },
      discord: {
        en: "Random invite string only",
        zh: "仅随机邀请码",
      },
      slido: {
        en: "Numeric code or URL + QR",
        zh: "数字码或链接 + 二维码",
      },
    },
  },
  {
    id: "lifespan",
    feature: {
      en: "Ephemeral auto-expiring OR permanent rooms",
      zh: "到期自动锁定或永久房间",
    },
    values: {
      popflock: {
        en: `Both — 1h–${PRO_MAX_DAYS}d auto-lock archive or Permanent`,
        zh: `两者皆可 — 1小时至${PRO_MAX_DAYS}天自动锁定或永久开放`,
      },
      whatsapp: {
        en: "Permanent groups only",
        zh: "仅永久群组",
      },
      slack: {
        en: "Permanent channels (manual archive)",
        zh: "永久频道（需手动归档）",
      },
      discord: {
        en: "Permanent servers (manual delete)",
        zh: "永久服务器（需手动删除）",
      },
      slido: {
        en: "Event-bound or manual archive",
        zh: "按活动周期或手动归档",
      },
    },
  },
  {
    id: "rich-media",
    feature: {
      en: "Polls + screenshots + smart URL chips",
      zh: "投票 + 截屏发图 + 智能链接卡片",
    },
    values: {
      popflock: {
        en: `All built in (2–4 polls, ${MAX_ATTACHMENTS_PER_POST} images/post, URL chips & sub-flocks)`,
        zh: `全部内置（2–4项投票、每帖${MAX_ATTACHMENTS_PER_POST}图、链接卡与子群）`,
      },
      whatsapp: {
        en: "Polls, images & link previews",
        zh: "支持投票、发图与链接预览",
      },
      slack: {
        en: "Apps for polls; files & link unfurls",
        zh: "投票需插件；支持文件与链接预览",
      },
      discord: {
        en: "Polls, images & link embeds",
        zh: "支持投票、发图与链接卡片",
      },
      slido: {
        en: "Polls (Slido) or boards (Padlet); not threaded chat",
        zh: "侧重投票或白板，非实时盖楼群聊",
      },
    },
  },
  {
    id: "blind-redline",
    feature: {
      en: "Blind Mode → Reveal & Redline edit history",
      zh: "盲写揭晓与红线编辑留痕",
    },
    values: {
      popflock: {
        en: "Yes — Blind Mode reveal + struck-through diffs",
        zh: "支持 — 盲写一键揭晓 + 原文删除线留痕",
      },
      whatsapp: {
        en: "No (simple edited label)",
        zh: "不支持（仅显示已编辑）",
      },
      slack: {
        en: "No (simple edited label)",
        zh: "不支持（仅显示已编辑）",
      },
      discord: {
        en: "No (simple edited label)",
        zh: "不支持（仅显示已编辑）",
      },
      slido: {
        en: "No",
        zh: "不支持",
      },
    },
  },
  {
    id: "ai-recaps",
    feature: {
      en: "Host-published AI Recaps",
      zh: "群主置顶 AI 摘要",
    },
    values: {
      popflock: {
        en: `Yes — pinned at top (${FREE_AI_CALLS_PER_FLOCK} free/room; unlimited on Pro)`,
        zh: `支持 — 群主置顶发布（每群免费${FREE_AI_CALLS_PER_FLOCK}次；Pro不限）`,
      },
      whatsapp: {
        en: "No room-pinned AI recaps",
        zh: "无群内置顶 AI 摘要",
      },
      slack: {
        en: "Paid AI add-on only",
        zh: "仅付费 AI 附加包",
      },
      discord: {
        en: "Third-party bots only",
        zh: "需接入第三方 Bot",
      },
      slido: {
        en: "Limited Q&A summaries on paid plans",
        zh: "仅付费版提供有限问答摘要",
      },
    },
  },
  {
    id: "agent-api",
    feature: {
      en: "Built-in AI Agent / Bot API",
      zh: "内置 AI Agent / Bot 接口",
    },
    values: {
      popflock: {
        en: "Yes — zero-OAuth REST, Markdown, JSON, SSE & /llms.txt",
        zh: "支持 — 零 OAuth REST、Markdown、JSON、SSE 与 /llms.txt",
      },
      whatsapp: {
        en: "Business API approval required",
        zh: "需申请商业 API 审核",
      },
      slack: {
        en: "OAuth app setup & admin approval",
        zh: "需配置 OAuth 应用并经管理员审批",
      },
      discord: {
        en: "Bot portal, OAuth & Gateway setup",
        zh: "需开发者后台配置与权限审批",
      },
      slido: {
        en: "No open live agent posting API",
        zh: "无开放式 Agent 实时发帖接口",
      },
    },
  },
] as const;

export const LANDING_FAQS: readonly FaqItem[] = [
  {
    id: "no-signup-join",
    q: {
      en: "Can people join a Popflock room without an account or app?",
      zh: "无需注册账号或下载 App 就能加入 Popflock 快闪群吗？",
    },
    a: {
      en: "Yes. Popflock runs in any modern desktop or mobile browser with zero signup, no app install, and no phone number required. Anyone enters the spoken two-word code or scans the QR code, gets a color-coded pseudonym they can rename anytime, and immediately starts posting, replying, or voting.",
      zh: "可以。Popflock 直接在手机或电脑浏览器中运行，无需注册、无需下载 App、也无需手机号。输入双词地址或扫码进房后，系统会自动分配专属颜色和可随时修改的昵称，立即发帖、盖楼或投票。",
    },
  },
  {
    id: "two-word-codes-qr",
    q: {
      en: "How do two-word room codes and Big-Screen QR codes work?",
      zh: "双词房间地址和大屏二维码是如何运作的？",
    },
    a: {
      en: "Every new flock receives a curated, phonetic-safe two-word address such as amber-otter drawn from over 60,000 combinations chosen to be easy to say aloud across a room — or hosts can toggle on a 12-word secret phrase (mini BIP-32 style) for an unguessable room address. Hosts can read the words out loud, share the link, or open Big-Screen QR mode, with an optional 4–16 character PIN when a room needs access control.",
      zh: "每个新建的快闪群默认从超过 60,000 个易读、无谐音混淆的组合中自动分配双词地址（例如 amber-otter），方便现场直接口播；也可以在高级选项中开启 12 词私密短语（迷你 BIP-32 风格）生成难以猜测的房间地址。主持人可口头念出词语、发送链接或投屏大屏二维码，并按需设置 4–16 位访问口令。",
    },
  },
  {
    id: "ephemeral-vs-permanent",
    q: {
      en: "Are Popflock rooms ephemeral or permanent?",
      zh: "Popflock 的房间是临时自动过期还是永久保存的？",
    },
    a: {
      en: `Popflock supports both. Free flocks auto-lock into a clean read-only archive after 1 hour up to ${FREE_MAX_TTL_HOURS} hours so nothing is deleted when an event ends. Popflock Pro unlocks multi-day rooms up to ${PRO_MAX_DAYS} days, Permanent rooms that stay open indefinitely, and anytime unlocking of expired flocks.`,
      zh: `两种都支持。免费快闪群可在 1 小时至 ${FREE_MAX_TTL_HOURS} 小时后自动锁定为只读档案，散场不丢记录。Popflock Pro 支持最长 ${PRO_MAX_DAYS} 天的多日群、永不自动锁定的永久房间，以及随时重新解锁已到期的快闪群。`,
    },
  },
  {
    id: "screenshots-urls-subflocks",
    q: {
      en: "Can participants share screenshots, links, deep thread URLs, or run Blind Mode?",
      zh: "群里支持发截图、智能链接、深层子讨论链接和盲写模式吗？",
    },
    a: {
      en: `Yes. Every post supports up to ${MAX_ATTACHMENTS_PER_POST} screenshots or images (WebP, PNG, JPEG, or GIF), inline 2–4 choice live polls, smart URL preview chips, and shareable deep-thread sub-URLs (/<slug>/t/<id>) that reset reply nesting depth. Hosts can toggle Blind Mode to mask answers until everyone submits, and Redline edit history keeps original wording visibly struck through on every edit.`,
      zh: `全部支持。每条帖子最多可附带 ${MAX_ATTACHMENTS_PER_POST} 张截图或图片（WebP/PNG/JPEG/GIF），支持内嵌 2–4 项实时投票、智能 URL 预览卡片，以及可随时重置盖楼层级的独立子讨论链接（/<slug>/t/<id>）。主持人还可开启盲写模式在统一揭晓前隐藏内容，所有二次编辑均自动保留删除线红线留痕。`,
    },
  },
  {
    id: "compare-whatsapp-slack-slido",
    q: {
      en: "How does Popflock compare to WhatsApp, Slack, Discord, or Slido?",
      zh: "与 WhatsApp、Slack、Discord 或 Slido 相比，Popflock 有何不同？",
    },
    a: {
      en: "Unlike WhatsApp, Slack, or Discord, Popflock skips phone numbers, workspace invites, and permanent server clutter—making it effortless for conferences, workshops, classrooms, and hackathons. Unlike Slido or Padlet, Popflock unites live polls with full threaded chat, screenshot sharing, Redline edit history, host-published AI Recaps, and a zero-OAuth AI Agent API.",
      zh: "相比 WhatsApp、Slack 和 Discord，Popflock 无需手机号、工作区邀请或建永久群的负担，专为活动现场、工作坊、课堂与黑客松打造。相比 Slido 或 Padlet，Popflock 将实时投票、盖楼讨论、截图分享、红线留痕、群主 AI 摘要和零门槛 Agent API 融为一体。",
    },
  },
  {
    id: "ai-recaps-privacy",
    q: {
      en: "How do AI Recaps and room privacy work?",
      zh: "AI 摘要和房间隐私保护是如何设计的？",
    },
    a: {
      en: `Only the flock host can generate AI Recaps—synthesizing the room into an organized outline, executive summary, action items, or handoff brief published cleanly at the top of the flock. Rooms are non-indexed by search engines, support optional PIN protection, and can be locked read-only or permanently deleted by the host anytime.`,
      zh: "AI 摘要仅限群主触发生成，可将全群讨论一键提炼为结构化整理、核心摘要、行动项或交接简报，并置顶展示供所有人阅读。所有房间默认禁止搜索引擎收录，支持口令保护，主持人可随时锁定为只读或彻底删除。",
    },
  },
  {
    id: "ai-agents-api",
    q: {
      en: "Can AI agents and bots participate in a Popflock room?",
      zh: "AI Agent 和 Bot 可以直接接入 Popflock 房间参与讨论吗？",
    },
    a: {
      en: "Yes. Popflock exposes a zero-OAuth HTTP API with /llms.txt discovery so Claude, Codex, or custom scripts can read any flock as Markdown (/<slug>.md), JSON (/<slug>.json), or Server-Sent Events, and post, reply, upload images, edit, or vote via plain curl. Identity is token-based (X-Author-Token), not IP-based, so multiple subagents from the same machine each get separate identities and bot avatars.",
      zh: "可以。Popflock 提供零 OAuth 的 HTTP 接口与 /llms.txt 发现文档，Claude、Codex 或任意脚本都能通过 /<slug>.md、/<slug>.json 或 SSE 读取讨论，并用 curl 直接发帖、回复、传图、编辑和投票。身份完全基于 X-Author-Token 而非 IP，同一台机器上的多个子 Agent 可各自拥有独立昵称、颜色与 Bot 头像。",
    },
  },
  {
    id: "bilingual-pricing",
    q: {
      en: "Does Popflock support English and Chinese, and what is included for free?",
      zh: "Popflock 支持中英文吗？免费版包含哪些功能？",
    },
    a: {
      en: `Yes. Popflock has a native bilingual English and Simplified Chinese interface. The Free plan is free forever and includes unlimited participants, posts, polls, screenshots, Agent API access, up to ${FREE_MAX_TTL_HOURS}-hour room lifespans, and ${FREE_AI_CALLS_PER_FLOCK} free AI Recaps per flock; Popflock Pro adds multi-day rooms up to ${PRO_MAX_DAYS} days, Permanent rooms, and unlimited AI Recaps.`,
      zh: `支持。Popflock 内置完整的英文与简体中文双语界面。免费版永久免费，包含不限参与人数、发帖、投票、发图与 Agent API 接口，支持最长 ${FREE_MAX_TTL_HOURS} 小时有效期及每群 ${FREE_AI_CALLS_PER_FLOCK} 次免费 AI 摘要；Popflock Pro 则解锁最长 ${PRO_MAX_DAYS} 天多日群、永久房间与不限次数 AI 摘要。`,
    },
  },
] as const;

/**
 * Single source of truth for `/pricing` FAQs — mirrored verbatim in
 * `PricingClient.tsx`, `buildPricingJsonLd`, and `/llms-full.txt`.
 */
export const PRICING_FAQS: readonly FaqItem[] = [
  {
    id: "account-required",
    q: {
      en: "Do I need an account to create or host a flock?",
      zh: "开群或担任主持人必须注册账号吗？",
    },
    a: {
      en: "No. You can start and host flocks completely anonymously. To avoid losing host controls when clearing browser data or switching devices, you can either copy your secret host backup link or sign in anytime to permanently claim the flock.",
      zh: "不需要。你可以完全匿名开群并管理。为了避免清除浏览器缓存或更换设备后丢失主持人权限，你可以随时复制私密备份链接，或登录账号一键永久绑定。",
    },
  },
  {
    id: "ai-recap-limit",
    q: {
      en: `How does the ${FREE_AI_CALLS_PER_FLOCK}-call per-flock AI Recap limit work?`,
      zh: `每群 ${FREE_AI_CALLS_PER_FLOCK} 次免费 AI 摘要是如何计算的？`,
    },
    a: {
      en: `Every free flock starts with ${FREE_AI_CALLS_PER_FLOCK} live AI Recap calls shared by participants in that room. If the AI provider errors or falls back to a local outline, the call is automatically refunded. If either the flock host or the caller is on Pro, recaps are unlimited.`,
      zh: `每个免费快闪群自带 ${FREE_AI_CALLS_PER_FLOCK} 次实时 AI 摘要额度。如果模型调用失败或降级为本地提纲，额度会自动退回。只要群主或当前点击者是 Pro 会员，即可不限次数使用。`,
    },
  },
  {
    id: "lock-countdown",
    q: {
      en: "What happens when a flock hits its lock countdown?",
      zh: "快闪群倒计时结束后会发生什么？",
    },
    a: {
      en: `Nothing is deleted. The room automatically locks into a clean read-only archive so everyone can still read, export Markdown, or view pinned recaps. Pro hosts can extend lifespans up to ${PRO_MAX_DAYS} days or unlock expired flocks anytime.`,
      zh: `内容不会被删除。快闪群会自动转为只读档案，所有人仍可查阅、导出 Markdown 或查看置顶摘要。Pro 群主可随时续期最长 ${PRO_MAX_DAYS} 天，或重新解锁已到期的快闪群。`,
    },
  },
  {
    id: "cancel-pro",
    q: {
      en: "Can I cancel Popflock Pro anytime?",
      zh: "可以随时取消 Popflock Pro 吗？",
    },
    a: {
      en: "Yes. Open the Stripe Billing Portal anytime from your account menu or this page. Your Pro access continues through the end of your current billing period.",
      zh: "可以。随时在右上角账号菜单或本页打开 Stripe 账单门户即可取消，当前计费周期内仍可继续使用全部 Pro 权益。",
    },
  },
] as const;
