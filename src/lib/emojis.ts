export interface EmojiItem {
  emoji: string;
  shortcode: string;
  labelEn: string;
  labelZh: string;
  keywords: readonly string[];
}

export type EmojiCategoryId =
  | "faces"
  | "gestures"
  | "work"
  | "vibes"
  | "symbols";

export interface EmojiCategory {
  id: EmojiCategoryId;
  icon: string;
  labelEn: string;
  labelZh: string;
  items: readonly EmojiItem[];
}

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: "faces",
    icon: "😀",
    labelEn: "Smileys",
    labelZh: "表情",
    items: [
      { emoji: "😀", shortcode: "grin", labelEn: "Grinning", labelZh: "笑脸", keywords: ["smile", "happy", "笑", "开心"] },
      { emoji: "😂", shortcode: "joy", labelEn: "Tears of joy", labelZh: "笑哭", keywords: ["laugh", "lol", "haha", "笑哭", "哈哈"] },
      { emoji: "🥹", shortcode: "holding_back_tears", labelEn: "Touched", labelZh: "感动", keywords: ["cute", "cry", "aww", "感动", "委屈"] },
      { emoji: "😍", shortcode: "heart_eyes", labelEn: "Heart eyes", labelZh: "花痴", keywords: ["love", "adore", "喜欢", "爱"] },
      { emoji: "🤩", shortcode: "star_struck", labelEn: "Star-struck", labelZh: "星星眼", keywords: ["wow", "amazing", "惊艳", "崇拜"] },
      { emoji: "🥳", shortcode: "party", labelEn: "Partying", labelZh: "庆祝", keywords: ["celebrate", "birthday", "派对", "庆祝"] },
      { emoji: "😎", shortcode: "sunglasses", labelEn: "Cool", labelZh: "酷", keywords: ["cool", "chill", "帅", "墨镜"] },
      { emoji: "🤔", shortcode: "thinking", labelEn: "Thinking", labelZh: "思考", keywords: ["hmm", "wonder", "想", "思考"] },
      { emoji: "🤯", shortcode: "mind_blown", labelEn: "Mind blown", labelZh: "震撼", keywords: ["boom", "shocked", "炸裂", "震惊"] },
      { emoji: "😅", shortcode: "sweat_smile", labelEn: "Sweat smile", labelZh: "汗颜", keywords: ["phew", "awkward", "尴尬", "流汗"] },
      { emoji: "😉", shortcode: "wink", labelEn: "Wink", labelZh: "眨眼", keywords: ["flirt", "joke", "眨眼"] },
      { emoji: "😌", shortcode: "relieved", labelEn: "Relieved", labelZh: "舒心", keywords: ["calm", "peace", "放松", "安心"] },
      { emoji: "🫠", shortcode: "melting", labelEn: "Melting", labelZh: "融化", keywords: ["melt", "awkward", "融化", "社死"] },
      { emoji: "😮", shortcode: "open_mouth", labelEn: "Surprised", labelZh: "惊讶", keywords: ["omg", "wow", "惊讶", "哇"] },
      { emoji: "😭", shortcode: "sob", labelEn: "Crying", labelZh: "大哭", keywords: ["cry", "sad", "哭", "破防"] },
      { emoji: "😤", shortcode: "triumph", labelEn: "Determined", labelZh: "傲娇", keywords: ["huff", "proud", "生气", "加油"] },
      { emoji: "🫡", shortcode: "salute", labelEn: "Salute", labelZh: "致敬", keywords: ["respect", "roger", "致敬", "收到"] },
      { emoji: "🤓", shortcode: "nerd", labelEn: "Nerd", labelZh: "极客", keywords: ["geek", "smart", "极客", "学霸"] },
      { emoji: "😴", shortcode: "sleeping", labelEn: "Sleeping", labelZh: "困了", keywords: ["zzz", "tired", "睡觉", "困"] },
      { emoji: "💀", shortcode: "skull", labelEn: "Dead laughing", labelZh: "笑死", keywords: ["dead", "lol", "笑死", "骷髅"] },
      { emoji: "👀", shortcode: "eyes", labelEn: "Eyes", labelZh: "围观", keywords: ["look", "watching", "看", "吃瓜", "围观"] },
      { emoji: "🫣", shortcode: "peeking", labelEn: "Peeking", labelZh: "偷看", keywords: ["shy", "peek", "害羞", "偷看"] },
      { emoji: "😇", shortcode: "innocent", labelEn: "Innocent", labelZh: "天使", keywords: ["angel", "halo", "无辜", "天使"] },
      { emoji: "🙃", shortcode: "upside_down", labelEn: "Upside down", labelZh: "微笑反着", keywords: ["sarcasm", "fine", "无语", "微笑"] },
    ],
  },
  {
    id: "gestures",
    icon: "🙌",
    labelEn: "Hands",
    labelZh: "手势",
    items: [
      { emoji: "👍", shortcode: "thumbsup", labelEn: "Thumbs up", labelZh: "赞", keywords: ["+1", "yes", "ok", "good", "赞", "好的"] },
      { emoji: "👎", shortcode: "thumbsdown", labelEn: "Thumbs down", labelZh: "踩", keywords: ["-1", "no", "bad", "踩", "不行"] },
      { emoji: "👏", shortcode: "clap", labelEn: "Clap", labelZh: "鼓掌", keywords: ["bravo", "applause", "鼓掌", "厉害"] },
      { emoji: "🙌", shortcode: "raised_hands", labelEn: "Raising hands", labelZh: "举手欢呼", keywords: ["yay", "hooray", "欢呼", "太棒了"] },
      { emoji: "🙏", shortcode: "pray", labelEn: "Thanks / Please", labelZh: "感谢", keywords: ["thanks", "please", "thankyou", "谢谢", "拜托"] },
      { emoji: "🤝", shortcode: "handshake", labelEn: "Handshake", labelZh: "合作", keywords: ["deal", "agree", "握手", "同意", "成交"] },
      { emoji: "💪", shortcode: "muscle", labelEn: "Strong", labelZh: "加油", keywords: ["flex", "strong", "加油", "给力"] },
      { emoji: "👋", shortcode: "wave", labelEn: "Wave", labelZh: "挥手", keywords: ["hi", "hello", "bye", "你好", "再见"] },
      { emoji: "🫶", shortcode: "heart_hands", labelEn: "Heart hands", labelZh: "比心", keywords: ["love", "care", "比心", "爱你"] },
      { emoji: "✌️", shortcode: "v", labelEn: "Peace", labelZh: "耶", keywords: ["victory", "peace", "耶", "胜利"] },
      { emoji: "🤞", shortcode: "crossed_fingers", labelEn: "Fingers crossed", labelZh: "祈祷好运", keywords: ["luck", "hope", "好运", "祈祷"] },
      { emoji: "🤙", shortcode: "call_me", labelEn: "Call me", labelZh: "666", keywords: ["shaka", "cool", "666", "没问题"] },
      { emoji: "👌", shortcode: "ok_hand", labelEn: "OK", labelZh: "OK", keywords: ["ok", "perfect", "好的", "没问题"] },
      { emoji: "☝️", shortcode: "point_up", labelEn: "Point up", labelZh: "补充一点", keywords: ["idea", "note", "注意", "补充"] },
      { emoji: "👇", shortcode: "point_down", labelEn: "Point down", labelZh: "看下面", keywords: ["below", "thread", "看下面", "楼下"] },
      { emoji: "🫶", shortcode: "appreciate", labelEn: "Appreciate", labelZh: "感谢比心", keywords: ["appreciate", "heart", "感谢"] },
    ].filter((item, idx, arr) => arr.findIndex((x) => x.emoji === item.emoji) === idx),
  },
  {
    id: "work",
    icon: "🚀",
    labelEn: "Ideas & Tech",
    labelZh: "创意科技",
    items: [
      { emoji: "🔥", shortcode: "fire", labelEn: "Fire", labelZh: "火", keywords: ["hot", "lit", "flame", "火", "爆", "牛"] },
      { emoji: "✨", shortcode: "sparkles", labelEn: "Sparkles", labelZh: "闪耀", keywords: ["magic", "shiny", "ai", "闪", "亮点"] },
      { emoji: "🚀", shortcode: "rocket", labelEn: "Rocket", labelZh: "发射", keywords: ["ship", "launch", "fast", "发布", "起飞"] },
      { emoji: "💡", shortcode: "bulb", labelEn: "Idea", labelZh: "灵感", keywords: ["idea", "light", "tip", "想法", "灵感", "灯泡"] },
      { emoji: "⚡", shortcode: "zap", labelEn: "Lightning", labelZh: "闪电", keywords: ["fast", "energy", "quick", "快", "闪电"] },
      { emoji: "🧠", shortcode: "brain", labelEn: "Brain", labelZh: "大脑", keywords: ["smart", "think", "ai", "脑洞", "聪明"] },
      { emoji: "🤖", shortcode: "robot", labelEn: "Robot / Bot", labelZh: "机器人", keywords: ["bot", "agent", "ai", "机器人", "自动"] },
      { emoji: "💻", shortcode: "laptop", labelEn: "Laptop", labelZh: "电脑", keywords: ["code", "dev", "work", "代码", "开发"] },
      { emoji: "🧪", shortcode: "test_tube", labelEn: "Experiment", labelZh: "实验", keywords: ["lab", "beta", "test", "测试", "实验"] },
      { emoji: "🛠️", shortcode: "tools", labelEn: "Tools", labelZh: "工具", keywords: ["build", "fix", "wrench", "修复", "构建"] },
      { emoji: "🐛", shortcode: "bug", labelEn: "Bug", labelZh: "Bug", keywords: ["issue", "debug", "缺陷", "虫子"] },
      { emoji: "📌", shortcode: "pushpin", labelEn: "Pin", labelZh: "置顶", keywords: ["pin", "note", "置顶", "重点"] },
      { emoji: "📈", shortcode: "chart_up", labelEn: "Chart up", labelZh: "上涨", keywords: ["growth", "metrics", "增长", "数据"] },
      { emoji: "📊", shortcode: "bar_chart", labelEn: "Poll / Chart", labelZh: "图表投票", keywords: ["poll", "vote", "data", "投票", "图表"] },
      { emoji: "🎯", shortcode: "dart", labelEn: "Bullseye", labelZh: "精准", keywords: ["target", "goal", "spot on", "目标", "精准"] },
      { emoji: "🏆", shortcode: "trophy", labelEn: "Trophy", labelZh: "奖杯", keywords: ["win", "winner", "award", "第一", "冠军"] },
      { emoji: "🎉", shortcode: "tada", labelEn: "Celebration", labelZh: "撒花", keywords: ["party", "congrats", "ship", "庆祝", "撒花", "恭喜"] },
      { emoji: "🧩", shortcode: "puzzle", labelEn: "Puzzle", labelZh: "拼图", keywords: ["piece", "fit", "模块", "拼图"] },
      { emoji: "📣", shortcode: "mega", labelEn: "Announcement", labelZh: "公告", keywords: ["announce", "news", "公告", "通知"] },
      { emoji: "💬", shortcode: "speech_balloon", labelEn: "Thread / Chat", labelZh: "讨论", keywords: ["comment", "reply", "chat", "评论", "聊天"] },
    ],
  },
  {
    id: "vibes",
    icon: "🕊️",
    labelEn: "Flock & Vibes",
    labelZh: "自然生活",
    items: [
      { emoji: "🕊️", shortcode: "dove", labelEn: "Bird / Flock", labelZh: "飞鸟", keywords: ["bird", "flock", "peace", "popflock", "鸟", "飞鸟"] },
      { emoji: "🐦", shortcode: "bird", labelEn: "Blue bird", labelZh: "小鸟", keywords: ["bird", "tweet", "flock", "小鸟"] },
      { emoji: "🦉", shortcode: "owl", labelEn: "Owl", labelZh: "猫头鹰", keywords: ["night", "wise", "猫头鹰"] },
      { emoji: "🦊", shortcode: "fox", labelEn: "Fox", labelZh: "狐狸", keywords: ["clever", "animal", "狐狸"] },
      { emoji: "🦦", shortcode: "otter", labelEn: "Otter", labelZh: "水獭", keywords: ["cute", "animal", "水獭"] },
      { emoji: "☕", shortcode: "coffee", labelEn: "Coffee", labelZh: "咖啡", keywords: ["cafe", "morning", "drink", "咖啡", "提神"] },
      { emoji: "🍵", shortcode: "tea", labelEn: "Matcha / Tea", labelZh: "茶", keywords: ["matcha", "green tea", "茶", "抹茶"] },
      { emoji: "🍕", shortcode: "pizza", labelEn: "Pizza", labelZh: "披萨", keywords: ["food", "lunch", "披萨", "美食"] },
      { emoji: "🍻", shortcode: "beers", labelEn: "Cheers", labelZh: "干杯", keywords: ["cheers", "drink", "干杯", "聚会"] },
      { emoji: "🥂", shortcode: "clinking_glasses", labelEn: "Toast", labelZh: "碰杯", keywords: ["cheers", "celebrate", "碰杯", "干杯"] },
      { emoji: "🌱", shortcode: "seedling", labelEn: "Seedling", labelZh: "发芽", keywords: ["grow", "new", "fresh", "成长", "萌芽"] },
      { emoji: "🌸", shortcode: "cherry_blossom", labelEn: "Blossom", labelZh: "樱花", keywords: ["flower", "spring", "花", "樱花"] },
      { emoji: "🌊", shortcode: "wave_water", labelEn: "Ocean wave", labelZh: "海浪", keywords: ["sea", "flow", "vibe", "海浪", "潮流"] },
      { emoji: "☀️", shortcode: "sunny", labelEn: "Sun", labelZh: "晴天", keywords: ["bright", "morning", "太阳", "晴天"] },
      { emoji: "🌙", shortcode: "moon", labelEn: "Moon", labelZh: "月亮", keywords: ["night", "late", "晚安", "月亮"] },
      { emoji: "🌈", shortcode: "rainbow", labelEn: "Rainbow", labelZh: "彩虹", keywords: ["color", "pride", "彩虹"] },
      { emoji: "⭐", shortcode: "star", labelEn: "Star", labelZh: "星星", keywords: ["favorite", "rating", "星星", "收藏"] },
      { emoji: "🎵", shortcode: "musical_note", labelEn: "Music", labelZh: "音乐", keywords: ["song", "vibe", "音乐", "歌"] },
    ],
  },
  {
    id: "symbols",
    icon: "❤️",
    labelEn: "Hearts & Marks",
    labelZh: "符号爱心",
    items: [
      { emoji: "❤️", shortcode: "heart", labelEn: "Red heart", labelZh: "红心", keywords: ["love", "like", "爱", "心", "喜欢"] },
      { emoji: "🧡", shortcode: "orange_heart", labelEn: "Orange heart", labelZh: "橙心", keywords: ["love", "warm", "橙心"] },
      { emoji: "💚", shortcode: "green_heart", labelEn: "Green heart", labelZh: "绿心", keywords: ["love", "emerald", "绿心"] },
      { emoji: "💙", shortcode: "blue_heart", labelEn: "Blue heart", labelZh: "蓝心", keywords: ["love", "blue", "蓝心"] },
      { emoji: "💜", shortcode: "purple_heart", labelEn: "Purple heart", labelZh: "紫心", keywords: ["love", "purple", "紫心"] },
      { emoji: "🤍", shortcode: "white_heart", labelEn: "White heart", labelZh: "白心", keywords: ["love", "clean", "白心"] },
      { emoji: "💯", shortcode: "100", labelEn: "100%", labelZh: "满分", keywords: ["agree", "facts", "perfect", "满分", "绝对"] },
      { emoji: "✅", shortcode: "white_check_mark", labelEn: "Done / Check", labelZh: "完成", keywords: ["yes", "done", "ok", "check", "完成", "通过"] },
      { emoji: "❌", shortcode: "x", labelEn: "Cross", labelZh: "叉", keywords: ["no", "wrong", "cancel", "错误", "否"] },
      { emoji: "⚠️", shortcode: "warning", labelEn: "Warning", labelZh: "警告", keywords: ["alert", "caution", "注意", "警告"] },
      { emoji: "❓", shortcode: "question", labelEn: "Question", labelZh: "疑问", keywords: ["ask", "what", "问题", "疑问"] },
      { emoji: "❗", shortcode: "exclamation", labelEn: "Important", labelZh: "重要", keywords: ["important", "alert", "重要", "感叹"] },
      { emoji: "➕", shortcode: "plus", labelEn: "Plus one", labelZh: "加一", keywords: ["add", "+1", "加一"] },
      { emoji: "🔔", shortcode: "bell", labelEn: "Bell", labelZh: "提醒", keywords: ["notify", "ping", "提醒", "铃铛"] },
      { emoji: "📍", shortcode: "round_pushpin", labelEn: "Location", labelZh: "坐标", keywords: ["here", "place", "坐标", "定位"] },
      { emoji: "🔗", shortcode: "link", labelEn: "Link", labelZh: "链接", keywords: ["url", "share", "链接", "分享"] },
    ],
  },
];

export const ALL_EMOJIS: readonly EmojiItem[] = EMOJI_CATEGORIES.flatMap(
  (category) => category.items
);

const INDEXED_EMOJIS = ALL_EMOJIS.map((item) => ({
  item,
  sc: item.shortcode.toLowerCase(),
  en: item.labelEn.toLowerCase(),
  zh: item.labelZh.toLowerCase(),
  kws: item.keywords.map((k) => k.toLowerCase()),
}));

export const DEFAULT_QUICK_EMOJIS = [
  "🔥",
  "❤️",
  "😂",
  "👍",
  "✨",
  "🚀",
  "👀",
  "🙏",
] as const;

const RECENT_EMOJIS_KEY = "popflock:recent-emojis:v1";
const MAX_RECENT_EMOJIS = 12;

export function loadRecentEmojis(): string[] {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 16)
      .slice(0, MAX_RECENT_EMOJIS);
  } catch {
    return [];
  }
}

export function saveRecentEmoji(emoji: string): string[] {
  const next = [emoji, ...loadRecentEmojis().filter((item) => item !== emoji)].slice(
    0,
    MAX_RECENT_EMOJIS
  );
  if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
    try {
      window.localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

export function searchEmojis(query: string, limit = 36): EmojiItem[] {
  const normalized = query.trim().toLowerCase().replace(/^:/, "").replace(/:$/, "");
  if (!normalized) return [];

  const exact: EmojiItem[] = [];
  const startsWith: EmojiItem[] = [];
  const includes: EmojiItem[] = [];

  for (const { item, sc, en, zh, kws } of INDEXED_EMOJIS) {
    if (sc === normalized || en === normalized || zh === normalized || kws.includes(normalized)) {
      exact.push(item);
    } else if (
      sc.startsWith(normalized) ||
      en.startsWith(normalized) ||
      zh.startsWith(normalized) ||
      kws.some((k) => k.startsWith(normalized))
    ) {
      startsWith.push(item);
    } else if (
      sc.includes(normalized) ||
      en.includes(normalized) ||
      zh.includes(normalized) ||
      kws.some((k) => k.includes(normalized))
    ) {
      includes.push(item);
    }
  }

  return [...exact, ...startsWith, ...includes].slice(0, limit);
}

export interface ShortcodeTrigger {
  query: string;
  start: number;
  end: number;
  matches: EmojiItem[];
}

/**
 * Detects an active `:shortcode` token immediately before the caret (e.g. `:fir`),
 * ignoring URLs (`https://`) or tokens glued to words (`foo:bar`).
 */
export function findShortcodeTrigger(
  text: string,
  caretIndex: number,
  limit = 6
): ShortcodeTrigger | null {
  if (caretIndex <= 0 || caretIndex > text.length) return null;
  const beforeCaret = text.slice(0, caretIndex);
  const match = /(?:^|[\s([{])(:([a-z0-9_+-]{2,20}))$/i.exec(beforeCaret);
  if (!match) return null;

  const fullToken = match[1];
  const query = match[2];
  const matches = searchEmojis(query, limit);
  if (matches.length === 0) return null;

  return {
    query,
    start: caretIndex - fullToken.length,
    end: caretIndex,
    matches,
  };
}
