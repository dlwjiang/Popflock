export interface BilingualText {
  en: string;
  zh: string;
}

export interface StorageInventoryRow {
  key: string;
  mechanism: BilingualText;
  category: "necessary" | "analytics";
  purpose: BilingualText;
  retention: BilingualText;
}

export interface LegalBasisRow {
  activity: BilingualText;
  basis: BilingualText;
  details: BilingualText;
}

export interface SubprocessorRow {
  name: string;
  role: BilingualText;
  dataShared: BilingualText;
  location: BilingualText;
}

export interface LegalSection {
  id: string;
  title: BilingualText;
  paragraphs: BilingualText[];
  bullets?: BilingualText[];
}

export const PRIVACY_STORAGE_INVENTORY: readonly StorageInventoryRow[] = [
  {
    key: "sb-*",
    mechanism: { en: "HTTP Cookie (optional)", zh: "HTTP Cookie（可选）" },
    category: "necessary",
    purpose: {
      en: "Supabase Auth session tokens — set only if you voluntarily sign in with Google or GitHub.",
      zh: "Supabase Auth 登录会话令牌——仅在你主动使用 Google 或 GitHub 登录时写入。",
    },
    retention: {
      en: "Until sign-out or session expiration",
      zh: "退出登录或会话过期前",
    },
  },
  {
    key: "geocache:cred:<slug>",
    mechanism: { en: "Browser localStorage", zh: "浏览器 localStorage" },
    category: "necessary",
    purpose: {
      en: "Stores your per-room author token, host token (if host), and entered PIN so you can edit your posts and rejoin a flock without an account.",
      zh: "保存你在单个房间中的发言凭证、主持人凭证（若为主持人）及已输入的房间口令，让你无需注册即可编辑自己的发言或重新进入房间。",
    },
    retention: {
      en: "Until you clear browser data",
      zh: "直至你手动清除浏览器数据",
    },
  },
  {
    key: "geocache:preferred-name, geocache:preferred-avatar, geocache:theme, geocache:locale, geocache:join-sound, popflock:recent-emojis:v1",
    mechanism: { en: "Browser localStorage", zh: "浏览器 localStorage" },
    category: "necessary",
    purpose: {
      en: "Remembers your display name, avatar choice, light/dark theme, language (EN/ZH), sound toggle, and recent emoji picker selections.",
      zh: "记住你的昵称、头像、明暗主题、语言（中/英）、提示音开关以及最近使用的表情。",
    },
    retention: {
      en: "Until you clear browser data",
      zh: "直至你手动清除浏览器数据",
    },
  },
  {
    key: "popflock:intro-played",
    mechanism: { en: "Browser sessionStorage", zh: "浏览器 sessionStorage" },
    category: "necessary",
    purpose: {
      en: "Prevents replaying the landing hero animation repeatedly within the same tab.",
      zh: "防止同一标签页内重复播放首页开场动画。",
    },
    retention: {
      en: "Cleared automatically when the tab closes",
      zh: "关闭标签页时自动清除",
    },
  },
  {
    key: "popflock:consent:v1",
    mechanism: { en: "Browser localStorage", zh: "浏览器 localStorage" },
    category: "necessary",
    purpose: {
      en: "Records your GDPR analytics consent decision and timestamp so we respect your choice.",
      zh: "记录你的 GDPR 统计同意状态与时间，以便遵循你的隐私选择。",
    },
    retention: {
      en: "Until you change preferences or clear storage",
      zh: "直至你更改偏好或清除存储",
    },
  },
  {
    key: "Vercel Analytics",
    mechanism: { en: "Consent-gated script", zh: "需同意后加载的统计脚本" },
    category: "analytics",
    purpose: {
      en: "Privacy-friendly aggregate pageview and performance metrics. Never loads unless you click Accept Analytics, and automatically stays off when Global Privacy Control (GPC) or Do Not Track is enabled.",
      zh: "隐私友好的聚合访问量与性能指标。仅在你点击「允许统计」后加载；若检测到浏览器开启 GPC 或 DNT 信号，将自动保持关闭。",
    },
    retention: {
      en: "Aggregated metrics; no cross-site ad cookies",
      zh: "仅聚合统计，无跨站广告 Cookie",
    },
  },
];

export const GDPR_LEGAL_BASES: readonly LegalBasisRow[] = [
  {
    activity: {
      en: "Providing flocks, posts, polls, uploads, real-time sync, and optional OAuth accounts",
      zh: "提供快闪群、发帖、投票、图片上传、实时同步及可选账号登录",
    },
    basis: {
      en: "Performance of a contract — GDPR Art. 6(1)(b)",
      zh: "履行合同所必需 —— GDPR 第 6(1)(b) 条",
    },
    details: {
      en: "Necessary to deliver the Popflock rooms, credentials, and Pro features you request.",
      zh: "为实现你请求的快闪群创建、参与及 Pro 功能所必需。",
    },
  },
  {
    activity: {
      en: "Popflock Pro billing, invoicing, and subscription management via Stripe",
      zh: "通过 Stripe 处理 Popflock Pro 订阅扣款、发票与账单管理",
    },
    basis: {
      en: "Contract & Legal obligation — GDPR Art. 6(1)(b) & (c)",
      zh: "履行合同及法定义务 —— GDPR 第 6(1)(b)、(c) 条",
    },
    details: {
      en: "Processing payments and retaining statutory tax/accounting records.",
      zh: "处理付款并依法保留税务与财务凭证。",
    },
  },
  {
    activity: {
      en: "Security, abuse prevention, and transient in-memory IP rate limiting",
      zh: "安全防护、防滥用及内存级临时 IP 限流",
    },
    basis: {
      en: "Legitimate interests — GDPR Art. 6(1)(f)",
      zh: "合法权益 —— GDPR 第 6(1)(f) 条",
    },
    details: {
      en: "Short-lived in-memory counters protect PIN verification, room creation, and API endpoints from brute force and spam without persisting IP logs to the database.",
      zh: "仅在服务器内存中短暂计数，用于防止口令爆破与接口滥用，不会将 IP 持久化存入数据库。",
    },
  },
  {
    activity: {
      en: "Optional aggregate product analytics (Vercel Analytics)",
      zh: "可选聚合产品统计（Vercel Analytics）",
    },
    basis: {
      en: "Consent — GDPR Art. 6(1)(a)",
      zh: "明确同意 —— GDPR 第 6(1)(a) 条",
    },
    details: {
      en: "Disabled by default until you opt in; withdrawable at any time in Privacy Settings.",
      zh: "默认关闭，仅在你主动开启后运行，且可随时在「隐私与数据设置」中撤回。",
    },
  },
];

export const SUBPROCESSORS: readonly SubprocessorRow[] = [
  {
    name: "Supabase",
    role: {
      en: "Database, optional OAuth authentication, Realtime Broadcast/Presence, and private media storage (flock-media)",
      zh: "数据库、可选 OAuth 登录认证、Realtime 实时通信与私密媒体存储（flock-media）",
    },
    dataShared: {
      en: "Flock rooms, posts, votes, uploaded images, optional account profiles, hashed tokens/PINs",
      zh: "快闪群内容、发言、投票、上传图片、可选账号资料、哈希凭证/口令",
    },
    location: {
      en: "United States / Cloud regions (SCCs)",
      zh: "美国 / 云区域（标准合同条款 SCCs）",
    },
  },
  {
    name: "Vercel",
    role: {
      en: "Application hosting, edge network delivery, and opt-in aggregate analytics",
      zh: "应用托管、边缘网络分发及（需同意的）聚合访问统计",
    },
    dataShared: {
      en: "HTTP request metadata for serving pages; aggregate pageview data only if analytics consent is granted",
      zh: "响应请求所需的网络元数据；仅在同意统计后收集聚合访问数据",
    },
    location: {
      en: "Global edge / United States (SCCs / DPF)",
      zh: "全球边缘节点 / 美国（SCCs / DPF）",
    },
  },
  {
    name: "Stripe",
    role: {
      en: "Subscription payments, invoices, tax compliance, and customer Billing Portal (Pro plan only)",
      zh: "订阅支付、账单发票、税务合规与自助账单门户（仅限 Pro 用户）",
    },
    dataShared: {
      en: "User ID, email, payment method details (handled directly by Stripe), subscription status",
      zh: "用户 ID、邮箱、支付方式（由 Stripe 直接采集）、订阅状态",
    },
    location: {
      en: "United States / EEA (SCCs / DPF)",
      zh: "美国 / 欧洲经济区（SCCs / DPF）",
    },
  },
  {
    name: "OpenAI",
    role: {
      en: "On-demand AI Recaps when a host explicitly runs AI synthesis on a flock",
      zh: "仅当主持人主动触发 AI 摘要时提供实时总结服务",
    },
    dataShared: {
      en: "Visible text posts, display names, and room prompt of the specific flock being summarized (never sent unless AI Recap is invoked)",
      zh: "该快闪群内的可见文本发言、昵称与主题（仅在主动调用 AI 摘要时发送）",
    },
    location: {
      en: "United States (API data processing terms / SCCs)",
      zh: "美国（API 数据处理条款 / SCCs）",
    },
  },
  {
    name: "Google / GitHub",
    role: {
      en: "Optional third-party sign-in providers (OAuth)",
      zh: "可选第三方登录提供方（OAuth）",
    },
    dataShared: {
      en: "Authentication handshake; receives basic profile name, email, and avatar URL only if you choose to sign in",
      zh: "仅在你主动选择登录时进行认证，获取基础昵称、邮箱与头像链接",
    },
    location: {
      en: "United States / Global (SCCs / DPF)",
      zh: "美国 / 全球（SCCs / DPF）",
    },
  },
];

export const PRIVACY_SECTIONS: readonly LegalSection[] = [
  {
    id: "overview",
    title: {
      en: "1. Who we are & scope",
      zh: "1. 数据控制者与适用范围",
    },
    paragraphs: [
      {
        en: "Popflock is operated by Theory A (David Jiang) (\"Popflock\", \"we\", \"us\"). This Privacy Policy explains what personal data we collect, why we process it, how long we keep it, and how you can exercise your rights under the EU/UK General Data Protection Regulation (GDPR), the Swiss FADP, the California Consumer Privacy Act (CCPA/CPRA), and other applicable privacy laws.",
        zh: "Popflock 由 Theory A（David Jiang，以下称「Popflock」或「我们」）运营。本隐私政策说明我们收集哪些个人数据、处理目的与法律依据、保留期限，以及你如何依据欧盟/英国《通用数据保护条例》（GDPR）、瑞士 FADP、加州消费者隐私法案（CCPA/CPRA）等适用法律行使你的权利。",
      },
      {
        en: "Popflock is built for privacy-light, ephemeral collaboration: you can create and participate in two-word flocks without creating an account, and we never run third-party advertising networks or sell your personal data.",
        zh: "Popflock 秉持「轻量、克制、少收集」的设计原则：你无需注册即可创建和加入双词快闪群；我们绝不接入第三方广告追踪，也绝不出售你的个人数据。",
      },
    ],
  },
  {
    id: "data-collected",
    title: {
      en: "2. Data we collect",
      zh: "2. 我们收集的数据",
    },
    paragraphs: [
      {
        en: "We collect only the minimum information required to operate Popflock:",
        zh: "我们仅收集运行 Popflock 所必需的最少信息：",
      },
    ],
    bullets: [
      {
        en: "Flock content you choose to share: room prompts, posts, replies, poll options, votes, reactions, display names, chosen avatar icons, and image attachments you upload. Uploaded images are stored in a private bucket and served only through authenticated or PIN-verified room routes.",
        zh: "你主动发布的房间内容：房间主题、发言、回复、投票选项、投票/点赞记录、昵称、头像以及上传的图片附件。图片保存在私密存储桶中，仅通过权限或口令校验后的接口提供访问。",
      },
      {
        en: "Cryptographic room credentials: random author tokens, host tokens, and optional room PINs are stored on our servers strictly as one-way cryptographic hashes (never plaintext).",
        zh: "加密房间凭证：系统生成的发言凭证、主持人凭证以及可选房间口令在服务器端均仅保存不可逆哈希值（绝不明文入库）。",
      },
      {
        en: "Optional account data (only if you sign in): when you sign in via Google or GitHub OAuth through Supabase Auth, we receive your user ID, email address, display name, and provider avatar URL, and store your preferred profile name/avatar and hosted flock links.",
        zh: "可选账号信息（仅登录用户）：当你通过 Google 或 GitHub OAuth 登录时，我们会通过 Supabase Auth 获取用户 ID、邮箱、昵称与头像链接，并在个人资料中保存你的自定义昵称、头像与认领的快闪群。",
      },
      {
        en: "Billing data (Pro subscribers only): Stripe processes your payment card details directly. Popflock stores only your plan tier, Stripe customer/subscription IDs, subscription status, and current billing period end date.",
        zh: "账单信息（仅 Pro 订阅用户）：银行卡等支付敏感信息由 Stripe 直接处理。Popflock 仅记录订阅方案、Stripe 客户/订阅 ID、订阅状态与当前周期截止时间。",
      },
      {
        en: "Transient technical & security data: standard server request headers and short-lived in-memory IP rate-limit counters used solely to defend against abuse and PIN brute-forcing. Room identity is token-based, never IP-based.",
        zh: "临时技术与安全数据：用于响应请求的标准网络头以及仅存在于内存中的短期 IP 限流计数（用于防刷与防口令爆破）。房间内身份完全基于凭证，不依赖 IP 地址。",
      },
    ],
  },
  {
    id: "ai-recaps",
    title: {
      en: "3. AI Recaps & automated processing",
      zh: "3. AI 摘要与自动化处理",
    },
    paragraphs: [
      {
        en: "AI Recaps are strictly opt-in per room and run only when a host (or authorized participant) explicitly clicks an AI Recap action. When triggered with cloud AI enabled, the visible room prompt, non-hidden text posts, and display names in that flock are sent to OpenAI's API to produce the requested summary, themes, action items, or handoff notes. We do not use your flock content to train our own AI models, and OpenAI API inputs are not used to train OpenAI models under OpenAI's API data usage policy.",
        zh: "AI 摘要功能默认不自动运行，仅当主持人（或获授权成员）主动点击生成时才触发。开启云端 AI 时，系统仅将该房间当前的主题、未隐藏文本发言与昵称发送至 OpenAI API 以生成摘要、归类、待办或交接文档。我们不会使用你的内容训练自有模型，依据 OpenAI API 数据政策，API 请求数据亦不会用于训练 OpenAI 模型。",
      },
      {
        en: "We do not perform automated decision-making or profiling that produces legal or similarly significant effects (GDPR Art. 22).",
        zh: "我们不进行任何产生法律效力或类似重大影响的自动化决策或用户画像（GDPR 第 22 条）。",
      },
    ],
  },
  {
    id: "retention",
    title: {
      en: "4. Data retention & deletion",
      zh: "4. 数据保留期限与删除",
    },
    paragraphs: [
      {
        en: "We retain personal data only for as long as needed for the purpose it was collected:",
        zh: "我们仅在实现处理目的所必需的期限内保留个人数据：",
      },
    ],
    bullets: [
      {
        en: "Flocks & uploaded media: free flocks stay active up to 24 hours and then lock read-only; Pro flocks can run up to 7 days or be marked permanent. Hosts can permanently delete a flock (along with all its posts, votes, and media files) at any time from the Room Menu.",
        zh: "快闪群与上传媒体：免费群最长活跃 24 小时后自动转为只读；Pro 群可设为最长 7 天或永久开放。主持人可随时在「房间菜单」中永久删除整个快闪群及其全部发言、投票与图片文件。",
      },
      {
        en: "Accounts & profiles: retained until you delete your account via Privacy & Data Settings or email request. Deleting your account immediately cancels any active Pro subscription, removes your profile and authentication record, and erases/anonymizes your linked posts and attachments (and optionally deletes your hosted flocks) according to your selections.",
        zh: "账号与个人资料：保留至你通过「隐私与数据设置」自助删除或邮件申请删除为止。删除账号时，系统将立即取消活跃的 Pro 订阅、删除个人资料与登录账号，并按你的勾选清除/匿名化关联发言及图片（以及可选删除你主持的快闪群）。",
      },
      {
        en: "Billing records: Stripe retains transaction and invoice records as required by applicable tax, accounting, and anti-fraud laws.",
        zh: "账单凭证：Stripe 将依照适用税务、财务及反欺诈法规保留交易与发票记录。",
      },
      {
        en: "Rate-limit counters: kept strictly in volatile server memory and expire automatically within minutes.",
        zh: "限流计数：仅保存在易失内存中，数分钟内自动过期清除。",
      },
    ],
  },
  {
    id: "transfers",
    title: {
      en: "5. International data transfers",
      zh: "5. 跨境数据传输",
    },
    paragraphs: [
      {
        en: "Popflock is hosted on global cloud infrastructure (including the United States). If you access Popflock from the European Economic Area (EEA), the United Kingdom, or Switzerland, your data may be transferred outside your jurisdiction. Where required, we rely on appropriate safeguards under GDPR Chapter V, including the European Commission's Standard Contractual Clauses (SCCs), the UK International Data Transfer Addendum, and subprocessors certified under the EU-US Data Privacy Framework (DPF).",
        zh: "Popflock 部署于全球云基础设施（包含美国）。如果你位于欧洲经济区（EEA）、英国或瑞士，你的数据可能会传输至你所在司法辖区之外。在法律要求的情况下，我们依据 GDPR 第五章采取适当保障措施，包括欧盟标准合同条款（SCCs）、英国国际数据传输附录，以及通过欧盟-美国数据隐私框架（DPF）认证的子处理者。",
      },
    ],
  },
  {
    id: "your-rights",
    title: {
      en: "6. Your privacy rights (GDPR, UK GDPR & CCPA)",
      zh: "6. 你的隐私权利（GDPR、UK GDPR 与 CCPA）",
    },
    paragraphs: [
      {
        en: "Depending on where you live, you have the following rights — and we make them available to all users regardless of location:",
        zh: "依据你所在地区的法律，你享有以下权利（我们向全球所有用户统一开放这些能力）：",
      },
    ],
    bullets: [
      {
        en: "Right of Access & Data Portability (GDPR Arts. 15 & 20): signed-in users can download a machine-readable JSON copy of their profile, hosted flocks, posts, and votes directly from Privacy & Data Settings. Guests can export their local browser summary.",
        zh: "访问权与数据可携权（GDPR 第 15、20 条）：登录用户可在「隐私与数据设置」中一键下载个人资料、主持的快闪群、发言与投票的 JSON 副本；游客可导出本机浏览器记录摘要。",
      },
      {
        en: "Right to Erasure (GDPR Art. 17): delete individual posts you authored, delete flocks you host, clear all browser localStorage, or permanently delete your entire account in one click from Privacy & Data Settings.",
        zh: "删除权/被遗忘权（GDPR 第 17 条）：你可随时删除自己发布的单条内容、删除自己主持的快闪群、清空本机存储，或在「隐私与数据设置」中一键永久注销账号。",
      },
      {
        en: "Right to Rectification (GDPR Art. 16): update your display name, avatar, or posts at any time directly inside the app.",
        zh: "更正权（GDPR 第 16 条）：你可随时在应用内修改昵称、头像或编辑自己的发言。",
      },
      {
        en: "Right to Withdraw Consent & Object (GDPR Arts. 7 & 21): toggle optional analytics off at any time in Privacy & Data Settings. We also automatically honor browser Global Privacy Control (GPC) and Do Not Track signals.",
        zh: "撤回同意与反对权（GDPR 第 7、21 条）：可随时在「隐私与数据设置」关闭统计开关；我们也自动响应浏览器的 GPC 与 DNT 隐私信号。",
      },
      {
        en: "Right to Restriction & Supervisory Complaint (GDPR Arts. 18 & 77): you may request restriction of processing by emailing us, and EEA/UK/Swiss residents have the right to lodge a complaint with their local data protection supervisory authority.",
        zh: "限制处理权与申诉权（GDPR 第 18、77 条）：你可通过邮件申请限制数据处理；EEA/英国/瑞士居民有权向当地数据保护监管机构投诉。",
      },
      {
        en: "California residents (CCPA/CPRA): we do not \"sell\" or \"share\" personal information for cross-context behavioral advertising, and we do not discriminate against users who exercise privacy rights.",
        zh: "加州居民（CCPA/CPRA）：我们不「出售」也不为跨站定向广告「共享」个人信息，绝不因你行使隐私权而区别对待。",
      },
    ],
  },
  {
    id: "children-and-security",
    title: {
      en: "7. Security, children's privacy & updates",
      zh: "7. 数据安全、未成年人保护与政策更新",
    },
    paragraphs: [
      {
        en: "Security: All traffic uses HTTPS/TLS encryption. Room credentials and PINs are hashed before storage, uploaded images are validated by magic bytes and stored in a private bucket, and database tables enforce strict access controls.",
        zh: "数据安全：全站采用 HTTPS/TLS 加密传输；房间凭证与口令经哈希后存储；上传图片经文件头魔数校验并存于私密存储桶；数据库表实施严格访问控制。",
      },
      {
        en: "Children: Popflock is not directed to children under 13 (or under 16 where required in the EEA without verifiable parental consent). If you believe a child has submitted personal data without appropriate consent, please contact us so we can promptly remove it.",
        zh: "未成年人保护：Popflock 不面向 13 岁以下儿童（在欧洲经济区若无监护人同意则为 16 岁以下）。如你发现未成年人在未经同意的情况下提交了个人数据，请联系我们及时删除。",
      },
      {
        en: "Changes: We may update this Privacy Policy as Popflock evolves. Material changes will update the effective date at the top of this page and, where required by law, prompt renewed consent.",
        zh: "政策变更：随着产品演进我们可能更新本政策。重大变更将更新页面顶部的生效日期，并在法律要求时重新征求你的同意。",
      },
    ],
  },
];

export const TERMS_SECTIONS: readonly LegalSection[] = [
  {
    id: "acceptance",
    title: {
      en: "1. Acceptance of terms",
      zh: "1. 条款接受",
    },
    paragraphs: [
      {
        en: "These Terms of Service (\"Terms\") govern your access to and use of Popflock, operated by Theory A (David Jiang) (\"Popflock\", \"we\", \"us\"). By opening a flock, posting content, connecting an AI agent, or signing in to an account, you agree to these Terms and acknowledge our Privacy Policy.",
        zh: "本服务条款（以下称「本条款」）适用于你对由 Theory A（David Jiang）运营的 Popflock 服务的使用。当你创建或加入快闪群、发布内容、接入 AI Agent 或登录账号时，即表示你同意本条款并已阅读我们的隐私政策。",
      },
      {
        en: "You must be at least 13 years old (or the minimum digital consent age in your country, up to 16 in the EEA) to use Popflock. If you use Popflock on behalf of an organization, you represent that you have authority to bind that organization to these Terms.",
        zh: "你必须年满 13 周岁（或达到你所在国家/地区法律规定的数字同意最低年龄，在欧洲经济区最高为 16 周岁）方可使用 Popflock。若你代表组织使用本服务，即表示你有权代表该组织接受本条款。",
      },
    ],
  },
  {
    id: "rooms-and-accounts",
    title: {
      en: "2. Flocks, guest access & accounts",
      zh: "2. 快闪群、游客访问与账号",
    },
    paragraphs: [
      {
        en: "Popflock rooms (\"flocks\") are accessible by their two-word URL slug unless protected by a room PIN. Anyone who possesses the flock URL (and PIN, if enabled) can view the room and participate while it is open. Do not share sensitive secrets, regulated health/financial data, or confidential passwords inside unprotected flocks.",
        zh: "除非设置了房间口令（PIN），否则任何知晓双词房间链接的人均可查看并参与开放中的快闪群。请勿在未受保护的房间内发布高度敏感的机密、医疗/金融受监管数据或密码。",
      },
      {
        en: "Guest participation relies on credentials stored in your browser's localStorage. If you clear browser storage without saving a host backup link or claiming the flock to a signed-in account, host control cannot be recovered. Optional accounts (via Google or GitHub OAuth) let you sync hosted flocks and manage Popflock Pro subscriptions; you are responsible for keeping your login provider account secure.",
        zh: "游客身份依赖浏览器 localStorage 中保存的凭证；如果你在未保存主持人备份链接或未登录认领的情况下清空了浏览器数据，将无法找回主持人权限。可选账号（通过 Google 或 GitHub 登录）可跨设备同步你主持的快闪群并管理 Pro 订阅，请妥善保管你的第三方登录账号安全。",
      },
    ],
  },
  {
    id: "user-content",
    title: {
      en: "3. Your content & license",
      zh: "3. 用户内容与授权",
    },
    paragraphs: [
      {
        en: "You retain full ownership of all text, polls, images, and other materials you submit to Popflock (\"User Content\"). To operate the service, you grant Popflock a limited, non-exclusive, worldwide, royalty-free license to host, store, transmit, display to room participants, and (when explicitly requested via AI Recap) process your User Content solely as needed to provide and secure Popflock.",
        zh: "你对你提交至 Popflock 的全部文本、投票、图片及其他内容（「用户内容」）保留完整所有权。为提供服务，你授予 Popflock 一项有限的、非独占的、全球范围的免版税许可，仅用于托管、存储、传输、向同房间成员展示以及（在你主动触发 AI 摘要时）处理你的用户内容。",
      },
      {
        en: "This license ends when you delete your User Content or account, except for copies retained briefly in technical caches or backups, or where a host retains a flock after you choose not to erase your posts.",
        zh: "当你删除相关内容或注销账号时，该许可即告终止（系统临时缓存/备份中的短暂留存或你选择保留匿名帖子的情形除外）。",
      },
    ],
  },
  {
    id: "acceptable-use",
    title: {
      en: "4. Acceptable use & AI Agent API rules",
      zh: "4. 合理使用规范与 AI Agent 接口规则",
    },
    paragraphs: [
      {
        en: "You agree not to misuse Popflock or help anyone else do so. In particular, you (and any AI agent or script acting on your behalf) must not:",
        zh: "你同意不滥用 Popflock，也不协助他人滥用。你（以及代表你运行的任何 AI Agent 或脚本）不得从事以下行为：",
      },
    ],
    bullets: [
      {
        en: "Post unlawful, defamatory, harassing, hateful, violent, sexually explicit involving minors (CSAM), or copyright-infringing content.",
        zh: "发布违法、诽谤、骚扰、仇恨、暴力、涉及未成年人的色情剥削内容或侵犯他人知识产权的内容。",
      },
      {
        en: "Upload malware, spoofed image payloads, phishing links, or attempt to bypass authentication, PIN checks, or rate limits.",
        zh: "上传恶意软件、伪造图片载荷、钓鱼链接，或试图绕过权限校验、房间口令或接口限流。",
      },
      {
        en: "Scrape private/PIN-protected rooms, enumerate slugs to harvest private conversations, or flood rooms with automated spam.",
        zh: "抓取私密/口令房间、遍历枚举房间链接以窃取他人对话，或使用自动化脚本刷屏发送垃圾信息。",
      },
      {
        en: "Impersonate another person or hide automated posting where agent identification is expected (automated clients using the API should pass appropriate agent flags and respect HTTP 429 rate limits).",
        zh: "冒充他人或恶意规避机器人标识（通过接口接入的自动化客户端应遵守接口规范与 HTTP 429 限流要求）。",
      },
    ],
  },
  {
    id: "ai-features",
    title: {
      en: "5. AI Recaps disclaimer",
      zh: "5. AI 摘要功能说明",
    },
    paragraphs: [
      {
        en: "Popflock offers optional AI Recaps powered by third-party large language models (currently OpenAI) as well as a local outline fallback. AI-generated summaries, groupings, and action items may contain inaccuracies, omissions, or misattributions. Always review AI output against the original room messages before relying on it for business, legal, medical, or financial decisions.",
        zh: "Popflock 提供基于第三方大语言模型（当前为 OpenAI）及本地大纲兜底的可选 AI 摘要功能。AI 生成的总结、归类与待办可能存在误差、遗漏或归因偏差，请务必在做出商业、法律、医疗或财务决策前核对原始讨论内容。",
      },
    ],
  },
  {
    id: "pro-billing",
    title: {
      en: "6. Popflock Pro, billing & cancellation",
      zh: "6. Popflock Pro 订阅、计费与取消",
    },
    paragraphs: [
      {
        en: "Free plan features are provided at no charge with the limits displayed on our Pricing page (such as 24-hour maximum flock lifespans and 3 free AI Recaps per flock). Popflock Pro is an optional recurring subscription billed through Stripe at the price and interval shown at checkout.",
        zh: "免费版按定价页面展示的额度免费提供（如单群最长 24 小时有效期与每群 3 次免费 AI 摘要）。Popflock Pro 为可选的周期性订阅服务，通过 Stripe 按结账页展示的价格与周期计费。",
      },
    ],
    bullets: [
      {
        en: "Auto-renewal & cancellation: Subscriptions renew automatically until canceled. You can cancel or manage payment methods anytime via Stripe's Billing Portal (linked from your Account menu and Pricing page). Cancellation stops future renewals while keeping Pro access active through the end of your current paid period.",
        zh: "自动续费与取消：订阅将自动续期直至你取消。你可随时通过账号菜单或定价页进入 Stripe 账单门户取消订阅或管理支付方式；取消后不再产生后续扣款，当前已付费周期内仍享有 Pro 权益。",
      },
      {
        en: "Account deletion & refunds: Deleting your Popflock account immediately cancels any active Pro subscription so no further charges occur. Fees already paid are generally non-refundable except where required by law. If you are a consumer in the EU/UK, you retain any mandatory statutory cancellation or refund rights under applicable consumer protection laws; if you believe you were charged in error, email us and we will review it fairly.",
        zh: "注销账号与退款：删除 Popflock 账号时系统会立即取消活跃的 Pro 订阅以停止后续扣费。已支付费用通常不予退还，但适用法律另有强制规定的除外。若你为欧盟/英国消费者，你依法享有的强制性消费者撤销或退款权利不受本条款限制；如遇误扣费，请联系我们核查处理。",
      },
      {
        en: "Price changes: We will give reasonable advance notice before any price change takes effect for existing subscribers.",
        zh: "价格调整：若对现有订阅用户调整价格，我们将提前给予合理通知。",
      },
    ],
  },
  {
    id: "availability-and-liability",
    title: {
      en: "7. Availability, disclaimers & limitation of liability",
      zh: "7. 服务可用性、免责声明与责任限制",
    },
    paragraphs: [
      {
        en: "Popflock is designed for lightweight, temporary rooms and is provided \"as is\" and \"as available\" without warranties of uninterrupted uptime or permanent archival. Please export or back up any important discussions you wish to keep long term.",
        zh: "Popflock 面向轻量化临时协作场景，按「现状」与「可用」基础提供，不承诺服务绝对不中断或永久归档。对于需要长期留存的重要讨论，请及时导出或备份。",
      },
      {
        en: "To the maximum extent permitted by applicable law, Popflock and its operator will not be liable for indirect, incidental, special, consequential, or punitive damages, or loss of data, profits, or goodwill. Our aggregate liability for claims arising from the service will not exceed the greater of (a) the amount you paid Popflock in the 12 months preceding the claim, or (b) USD $50.",
        zh: "在适用法律允许的最大范围内，Popflock 及其运营者不对间接、附带、特殊、后果性或惩罚性损害，或数据、利润、商誉损失承担责任。我们对因本服务引发的全部索赔累计承担的总责任不超过以下较高者：(a) 你在索赔前 12 个月内向 Popflock 支付的费用，或 (b) 50 美元。",
      },
      {
        en: "Nothing in these Terms excludes or limits liability where prohibited by law — including liability for death or personal injury caused by negligence, fraud, intentional misconduct, or mandatory statutory rights of consumers in the EU, UK, or other jurisdictions.",
        zh: "本条款中的任何内容均不排除或限制法律禁止排除或限制的责任（包括因过失造成的人身伤亡、欺诈、故意不当行为，以及欧盟、英国及其他司法辖区法律赋予消费者的不可放弃的法定权利）。",
      },
    ],
  },
  {
    id: "termination-and-changes",
    title: {
      en: "8. Moderation, termination & changes to terms",
      zh: "8. 违规处置、终止与条款变更",
    },
    paragraphs: [
      {
        en: "We may remove content, lock or delete rooms, or suspend accounts that violate these Terms, pose a security risk, or are required to be removed by law. You may stop using Popflock or delete your account at any time.",
        zh: "如发现内容或账号违反本条款、存在安全风险或应法律法规要求，我们有权移除内容、锁定/删除房间或暂停账号。你亦可随时停止使用或注销账号。",
      },
      {
        en: "We may revise these Terms from time to time. Updated Terms take effect on the date posted at the top of this page; continuing to use Popflock after updates take effect constitutes acceptance of the revised Terms.",
        zh: "我们可能不时修订本条款。更新后的条款自页面顶部标注的生效日期起生效；你在更新生效后继续使用 Popflock 即视为接受修订后的条款。",
      },
    ],
  },
];
