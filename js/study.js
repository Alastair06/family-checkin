/**
 * 独角兽书房核心模块（含今日共学、心法好句库、翻翻卡、日记成长台、字词本及三国杀 50 武将激励）。
 * 与家庭每日打卡（data/YYYY.json）通过 k_record_items 双向联动，云端状态存至 unicorn-study/state.json。
 */
import { getTodayLocalDate, escapeHtml } from "./utils.js";
import { createPortraitStore, PORTRAITS_DIR } from "./portraits.js";
import { K_RECORD_ITEMS, getKWritingProgress, isKEngDone, isKWritingAllDone, isKimiAllDone, isLSportDone, isLWritingAllDone, isDadAllDone } from "./schema.js";
import {
  STONE_AGE_PORTRAITS_DIR,
  createEmptyStoneAgeProgress,
  normalizeStoneAgeProgress,
  mergeStoneAgeProgress,
  getVersionUnlockStatus,
  formatElementsText,
  formatRange,
  getNextStoneAgeOffer,
  claimStoneAgePet
} from "./stone-age.js";

export const STUDY_STORAGE_KEY = "UNICORN_WRITER_STUDY_DESK_V2";
export const STUDY_SYNC_META_KEY = "UNICORN_WRITER_SYNC_META_V1";
export const STUDY_DIARY_DRAFT_KEY = "UNICORN_WRITER_DIARY_DRAFT_V1";
export const LEGACY_SYNC_CONFIG_KEY = "UNICORN_WRITER_GITHUB_SYNC_V1";
export const STUDY_REMOTE_PATH = "unicorn-study/state.json";

const CHECK_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
const ICON_SOUND_ON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const ICON_SOUND_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
const ICON_STAR_FILLED = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICON_STAR_EMPTY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICON_CHEVRON_RIGHT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
const ICON_CREST_SHIELD = '<svg class="sgs-crest-svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
const ICON_UPLOAD = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';

const SCENE_DISPLAY_LABELS = {
  "写心情情绪": "心情情绪",
  "写妈妈与亲人": "妈妈亲人",
  "写风景四季": "风景四季",
  "写动物植物": "动物植物",
  "写美食与趣事": "美食趣事",
  "写校园与学习": "校园学习",
  "万能惊艳开头": "惊艳开头",
  "满分哲理结尾": "哲理结尾",
  "个人摘抄": "个人摘抄"
};

const FACTION_CLASS_MAP = {
  "魏": "faction-wei",
  "蜀": "faction-shu",
  "吴": "faction-wu",
  "群": "faction-qun",
  "神": "faction-god"
};

const DIARY_REF_POOL = [
  { keywords: ["开心", "高兴", "乐", "笑", "好玩", "兴奋"], scene: "写开心", text: "“我爸乐坏了，眼珠子都快找不见了！”" },
  { keywords: ["紧张", "害怕", "怕", "担心", "慌", "心"], scene: "写紧张", text: "“那短短 5 米的路，我像走了 5 个小时一样漫长。”" },
  { keywords: ["安静", "静", "夜", "睡", "考"], scene: "写安静", text: "“周围安静到可以听见自己心脏扑通扑通的跳动声。”" },
  { keywords: ["难过", "伤心", "哭", "眼泪", "委屈"], scene: "写伤心", text: "“我一句话也没说，躲在被子里偷偷难过了一晚上。”" },
  { keywords: ["想", "希望", "愿望", "如果", "以后", "吃"], scene: "写愿望童趣结尾", text: "“如果有一天我是校长，我一定让大家吃鸡块吃到饱！”" },
  { keywords: ["上课", "下课", "老师", "同学", "学校", "铃"], scene: "写上下课对比", text: "“第一声上课哨响是恶魔的坏笑，第二声下课哨响则是天使的拥抱。”" },
  { keywords: ["走", "离开", "想念", "回家", "一个人", "门"], scene: "写思念离别", text: "“我甚至不愿意去想，惆怅地走出大门，院子里的那些作物绿得依旧，可我是一个人，身后少了一个熟悉的身影。”" },
  { keywords: ["游乐", "公园", "风景", "去过", "地方", "玩"], scene: "写对比开头", text: "“我去过很多游乐园，去过迪士尼，也去过环球影城，但是没有一个地方像独角兽游乐园这样让我牵肠挂肚……”" }
];

function getSceneLabel(scene) {
  return SCENE_DISPLAY_LABELS[scene] || scene || "素材";
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getDefaultWordbook(todayStr) {
  const date = todayStr || getTodayLocalDate();
  return [
    { id: "w1", wrongWord: "拔涉", correctWord: "跋涉", note: "长途跋涉是用脚走，所以是足字旁。", remembered: false, date },
    { id: "w2", wrongWord: "迫不急待", correctWord: "迫不及待", note: "及是“赶得上”的意思，不是着急的急。", remembered: false, date }
  ];
}

function createEmptyDailyStudy(dateStr) {
  return {
    date: dateStr || getTodayLocalDate(),
    methodId: "",
    sentenceIds: [],
    promptText: "",
    methodDone: false,
    sentenceDoneIds: [],
    diaryDone: false,
    reviewedMethodIds: []
  };
}

function createEmptySgsProgress() {
  return {
    unlockedIds: [],
    lastUnlockDate: "",
    todayOfferDate: "",
    todayOfferIds: [],
    todayUnlockedId: ""
  };
}

/**
 * 构造独角兽书房默认状态对象（兼容 UNICORN_WRITER_STUDY_DESK_V2）。
 * @param {string} [todayStr]
 * @returns {object}
 */
export function createDefaultStudyState(todayStr) {
  const today = todayStr || getTodayLocalDate();
  return {
    soundMuted: false,
    customSentences: [],
    sentenceStatus: {},
    wordbook: getDefaultWordbook(today),
    dailyStudy: createEmptyDailyStudy(today),
    diaryEntries: [],
    sgsProgress: createEmptySgsProgress(),
    dadStoneAge: createEmptyStoneAgeProgress(),
    lastActiveDate: today,
    checkinHistory: []
  };
}

function normalizeDiaryEntry(entry, todayStr) {
  if (!entry || typeof entry !== "object") return null;
  const date = typeof entry.date === "string" && entry.date ? entry.date : (todayStr || getTodayLocalDate());
  const id = entry.id ? String(entry.id) : `diary_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    date,
    title: String(entry.title || `${date} 晚间日记`),
    originalText: String(entry.originalText || ""),
    feedback: String(entry.feedback || ""),
    revisedText: String(entry.revisedText || ""),
    reviewFeedback: String(entry.reviewFeedback || ""),
    updatedAt: Number(entry.updatedAt) || Date.now()
  };
}

/**
 * 规范化并兼容迁移书房状态。
 * @param {object} raw
 * @param {string[]|Set<string>} [validGeneralIds]
 * @param {string} [todayStr]
 * @returns {object}
 */
export function normalizeStudyState(raw, validGeneralIds = null, todayStr = null) {
  const today = todayStr || getTodayLocalDate();
  const base = createDefaultStudyState(today);
  const src = raw && typeof raw === "object" ? raw : {};

  const state = Object.assign({}, base, src);
  state.soundMuted = Boolean(src.soundMuted);
  state.customSentences = Array.isArray(src.customSentences) ? src.customSentences : [];
  state.sentenceStatus = src.sentenceStatus && typeof src.sentenceStatus === "object" ? Object.assign({}, src.sentenceStatus) : {};
  state.wordbook = Array.isArray(src.wordbook) ? src.wordbook : getDefaultWordbook(today);
  state.checkinHistory = Array.isArray(src.checkinHistory) ? src.checkinHistory : [];
  state.lastActiveDate = today;

  state.diaryEntries = (Array.isArray(src.diaryEntries) ? src.diaryEntries : [])
    .map(e => normalizeDiaryEntry(e, today))
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  const oldDaily = src.dailyStudy && typeof src.dailyStudy === "object" ? src.dailyStudy : {};
  const reviewedSet = new Set(Array.isArray(oldDaily.reviewedMethodIds) ? oldDaily.reviewedMethodIds : []);
  const sameDay = oldDaily.date === today;
  state.dailyStudy = {
    date: today,
    methodId: sameDay && typeof oldDaily.methodId === "string" ? oldDaily.methodId : "",
    sentenceIds: sameDay && Array.isArray(oldDaily.sentenceIds) ? oldDaily.sentenceIds.filter(Boolean) : [],
    promptText: sameDay && typeof oldDaily.promptText === "string" ? oldDaily.promptText : "",
    methodDone: sameDay ? Boolean(oldDaily.methodDone) : false,
    sentenceDoneIds: sameDay && Array.isArray(oldDaily.sentenceDoneIds) ? oldDaily.sentenceDoneIds.filter(Boolean) : [],
    diaryDone: sameDay ? Boolean(oldDaily.diaryDone) : false,
    reviewedMethodIds: Array.from(reviewedSet)
  };

  if (src.dailyCheckins && src.dailyCheckins.date === today && src.dailyCheckins.items) {
    if (src.dailyCheckins.items.reviewMethod) state.dailyStudy.methodDone = true;
    if (src.dailyCheckins.items.writingPractice && state.diaryEntries.some(e => e.date === today)) {
      state.dailyStudy.diaryDone = true;
    }
  }

  const validSet = validGeneralIds instanceof Set
    ? validGeneralIds
    : (Array.isArray(validGeneralIds) && validGeneralIds.length > 0 ? new Set(validGeneralIds) : null);
  const oldSgs = src.sgsProgress && typeof src.sgsProgress === "object" ? src.sgsProgress : {};
  const unlockedIds = Array.from(new Set(
    (Array.isArray(oldSgs.unlockedIds) ? oldSgs.unlockedIds : []).filter(id => !validSet || validSet.has(id))
  ));
  state.sgsProgress = {
    unlockedIds,
    lastUnlockDate: typeof oldSgs.lastUnlockDate === "string" ? oldSgs.lastUnlockDate : "",
    todayOfferDate: typeof oldSgs.todayOfferDate === "string" ? oldSgs.todayOfferDate : "",
    todayOfferIds: Array.isArray(oldSgs.todayOfferIds) ? oldSgs.todayOfferIds.filter(Boolean) : [],
    todayUnlockedId: typeof oldSgs.todayUnlockedId === "string" ? oldSgs.todayUnlockedId : ""
  };

  state.dadStoneAge = normalizeStoneAgeProgress(src.dadStoneAge);

  return state;
}

function mergeById(primaryList, secondaryList, resolveDuplicate) {
  const map = new Map();
  (Array.isArray(secondaryList) ? secondaryList : []).forEach(item => {
    if (item && item.id) map.set(item.id, item);
  });
  (Array.isArray(primaryList) ? primaryList : []).forEach(item => {
    if (!item || !item.id) return;
    if (map.has(item.id) && resolveDuplicate) {
      map.set(item.id, resolveDuplicate(item, map.get(item.id)));
    } else {
      map.set(item.id, item);
    }
  });
  return Array.from(map.values());
}

/**
 * 合并本地与远端书房状态（取并集防丢数据，保留最新改稿和三国杀解锁进度）。
 * @param {object} localRaw
 * @param {object} remoteRaw
 * @param {number} [localTs]
 * @param {number} [remoteTs]
 * @param {string} [todayStr]
 * @returns {object}
 */
export function mergeStudyStates(localRaw, remoteRaw, localTs = 0, remoteTs = 0, todayStr = null) {
  const today = todayStr || getTodayLocalDate();
  const local = normalizeStudyState(localRaw, null, today);
  const remote = normalizeStudyState(remoteRaw, null, today);
  const preferLocal = (localTs || 0) >= (remoteTs || 0);
  const primary = preferLocal ? local : remote;
  const secondary = preferLocal ? remote : local;

  const mergedCustom = mergeById(primary.customSentences, secondary.customSentences);
  const mergedSentenceStatus = Object.assign({}, secondary.sentenceStatus, primary.sentenceStatus);
  // 对掌握与收藏做安全并集保留（若任意一端标了 memorized/favorite 不易丢失）
  for (const [sid, st] of Object.entries(secondary.sentenceStatus || {})) {
    const pSt = primary.sentenceStatus ? primary.sentenceStatus[sid] : null;
    if (pSt && st) {
      mergedSentenceStatus[sid] = Object.assign({}, st, pSt);
    }
  }
  const mergedWordbook = mergeById(primary.wordbook, secondary.wordbook, (a, b) => {
    return Object.assign({}, b, a, { remembered: Boolean(a.remembered || b.remembered) });
  });

  const mergedDiaryEntries = mergeById(local.diaryEntries, remote.diaryEntries, (a, b) => {
    return (Number(a.updatedAt) || 0) >= (Number(b.updatedAt) || 0) ? a : b;
  }).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

  const reviewedMethodIds = Array.from(new Set([
    ...(local.dailyStudy.reviewedMethodIds || []),
    ...(remote.dailyStudy.reviewedMethodIds || [])
  ]));

  const sameTodayBoth = local.dailyStudy.date === today && remote.dailyStudy.date === today;
  const mergedDailyStudy = {
    date: today,
    methodId: primary.dailyStudy.methodId || secondary.dailyStudy.methodId,
    sentenceIds: (primary.dailyStudy.sentenceIds && primary.dailyStudy.sentenceIds.length >= 2)
      ? primary.dailyStudy.sentenceIds
      : secondary.dailyStudy.sentenceIds,
    promptText: primary.dailyStudy.promptText || secondary.dailyStudy.promptText,
    methodDone: sameTodayBoth ? Boolean(local.dailyStudy.methodDone || remote.dailyStudy.methodDone) : Boolean(primary.dailyStudy.methodDone),
    sentenceDoneIds: Array.from(new Set([
      ...(local.dailyStudy.sentenceDoneIds || []),
      ...(remote.dailyStudy.sentenceDoneIds || [])
    ])),
    diaryDone: sameTodayBoth ? Boolean(local.dailyStudy.diaryDone || remote.dailyStudy.diaryDone) : Boolean(primary.dailyStudy.diaryDone),
    reviewedMethodIds
  };

  const mergedHistory = Array.from(new Set([...local.checkinHistory, ...remote.checkinHistory])).sort();

  const mergedUnlockedIds = Array.from(new Set([
    ...(local.sgsProgress.unlockedIds || []),
    ...(remote.sgsProgress.unlockedIds || [])
  ]));
  const useLocalSgs = (local.sgsProgress.lastUnlockDate || "") > (remote.sgsProgress.lastUnlockDate || "")
    || ((local.sgsProgress.lastUnlockDate || "") === (remote.sgsProgress.lastUnlockDate || "") && preferLocal);
  const chosenSgs = useLocalSgs ? local.sgsProgress : remote.sgsProgress;
  const otherSgs = useLocalSgs ? remote.sgsProgress : local.sgsProgress;
  const mergedSgsProgress = {
    unlockedIds: mergedUnlockedIds,
    lastUnlockDate: chosenSgs.lastUnlockDate || otherSgs.lastUnlockDate || "",
    todayOfferDate: chosenSgs.todayOfferDate || otherSgs.todayOfferDate || "",
    todayOfferIds: (chosenSgs.todayOfferIds && chosenSgs.todayOfferIds.length > 0)
      ? chosenSgs.todayOfferIds
      : (otherSgs.todayOfferIds || []),
    todayUnlockedId: chosenSgs.todayUnlockedId || otherSgs.todayUnlockedId || ""
  };

  const mergedStoneAge = mergeStoneAgeProgress(local.dadStoneAge, remote.dadStoneAge, preferLocal);

  return normalizeStudyState({
    soundMuted: primary.soundMuted,
    customSentences: mergedCustom,
    sentenceStatus: mergedSentenceStatus,
    wordbook: mergedWordbook,
    dailyStudy: mergedDailyStudy,
    diaryEntries: mergedDiaryEntries,
    sgsProgress: mergedSgsProgress,
    dadStoneAge: mergedStoneAge,
    checkinHistory: mergedHistory
  }, null, today);
}

/**
 * 查找下一个待解锁里程碑神将（第 10 / 20 / 30 / 40 / 50 位）。
 * @param {object} state
 * @param {object[]} generals
 * @returns {object|null}
 */
export function getPendingMilestoneGod(state, generals) {
  const list = Array.isArray(generals) ? generals : [];
  const unlockedSet = new Set((state && state.sgsProgress && state.sgsProgress.unlockedIds) || []);
  const nextNum = unlockedSet.size + 1;
  return list.find(g => g.isGod && Number(g.milestoneAt) === nextNum && !unlockedSet.has(g.id)) || null;
}

/**
 * 计算今日三国杀奖励状态：已领取 / 全集齐 / 里程碑神将 / 3 选 1 盲盒签。
 * 当需要新生成今日 3 张候选签时，原地写入 state.sgsProgress 并返回 changed=true。
 * @param {object} state
 * @param {object[]} generals
 * @param {string} [todayStr]
 * @param {() => number} [rng]
 * @returns {{mode: "unlocked"|"complete"|"god"|"offer", unlockedToday?: object, god?: object, offerIds?: string[], changed: boolean}}
 */
export function getNextSgsOffer(state, generals, todayStr = null, rng = Math.random) {
  const today = todayStr || getTodayLocalDate();
  const list = Array.isArray(generals) ? generals : [];
  if (!state.sgsProgress) state.sgsProgress = createEmptySgsProgress();
  const prog = state.sgsProgress;
  const findById = (id) => list.find(g => g.id === id) || null;

  if (prog.lastUnlockDate === today && prog.todayUnlockedId) {
    const g = findById(prog.todayUnlockedId);
    if (g) return { mode: "unlocked", unlockedToday: g, changed: false };
  }

  const unlockedSet = new Set(prog.unlockedIds || []);
  if (list.length > 0 && unlockedSet.size >= list.length) {
    return { mode: "complete", changed: false };
  }

  const god = getPendingMilestoneGod(state, list);
  if (god) {
    return { mode: "god", god, changed: false };
  }

  const remainingRegular = list.filter(g => !g.isGod && !unlockedSet.has(g.id));
  if (remainingRegular.length === 0) {
    return { mode: "complete", changed: false };
  }

  const targetCount = Math.min(3, remainingRegular.length);
  if (prog.todayOfferDate === today && Array.isArray(prog.todayOfferIds) && prog.todayOfferIds.length > 0) {
    const stillValid = prog.todayOfferIds
      .map(findById)
      .filter(g => g && !g.isGod && !unlockedSet.has(g.id));
    if (stillValid.length >= targetCount) {
      return { mode: "offer", offerIds: stillValid.slice(0, 3).map(g => g.id), changed: false };
    }
  }

  const shuffled = [...remainingRegular].sort(() => rng() - 0.5);
  const chosen = [];
  const usedFactions = new Set();
  for (let i = 0; i < shuffled.length && chosen.length < targetCount; i++) {
    if (!usedFactions.has(shuffled[i].faction)) {
      chosen.push(shuffled[i]);
      usedFactions.add(shuffled[i].faction);
    }
  }
  for (let i = 0; i < shuffled.length && chosen.length < targetCount; i++) {
    if (!chosen.some(c => c.id === shuffled[i].id)) {
      chosen.push(shuffled[i]);
    }
  }

  prog.todayOfferDate = today;
  prog.todayOfferIds = chosen.map(g => g.id);
  return { mode: "offer", offerIds: prog.todayOfferIds, changed: true };
}

/**
 * 领取今日 1 位三国杀武将（每天上限 1 位）。
 * @param {object} state
 * @param {string} generalId
 * @param {object[]} generals
 * @param {string} [todayStr]
 * @returns {{ok: boolean, reason?: string, general?: object}}
 */
export function claimSgsGeneral(state, generalId, generals, todayStr = null) {
  const today = todayStr || getTodayLocalDate();
  const list = Array.isArray(generals) ? generals : [];
  if (!state.sgsProgress) state.sgsProgress = createEmptySgsProgress();
  const prog = state.sgsProgress;

  if (prog.lastUnlockDate === today && prog.todayUnlockedId) {
    return { ok: false, reason: "ALREADY_CLAIMED_TODAY" };
  }
  const g = list.find(item => item.id === generalId);
  if (!g) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  if (!prog.unlockedIds.includes(generalId)) {
    prog.unlockedIds.push(generalId);
  }
  prog.lastUnlockDate = today;
  prog.todayUnlockedId = generalId;
  return { ok: true, general: g };
}

/**
 * 构建木头老师首评 / 改稿复评提示词（严格对齐 unicorn-diary-coach 规则）。
 * @param {string} draftText
 * @param {boolean} [isRevision]
 * @param {string} [prevFeedback]
 * @param {string} [revisedText]
 * @returns {string}
 */
export function buildDiaryCoachPrompt(draftText, isRevision = false, prevFeedback = "", revisedText = "") {
  const cleanDraft = String(draftText || "").trim();
  const cleanPrev = String(prevFeedback || "").trim();
  const cleanRevised = String(revisedText || "").trim();

  if (isRevision) {
    return [
      "请你继续化身《独角兽写作营》的木头老师，为孩子的修改稿做二轮复评：",
      "【复评要求】",
      "1. 第一步先重点对比初稿和修改稿，精准夸出孩子这次改得最棒的变化（直接引用新写的原句）；",
      "2. 如果还有余力，最多再轻轻点 1 个小亮点或小问题，绝不代写、不说教；",
      "3. 口吻温暖平等，保护孩子改稿的成就感。",
      "",
      "【初稿】",
      cleanDraft || "（未填写初稿）",
      "",
      "【上次老师点评】",
      cleanPrev || "（未填写上次点评）",
      "",
      "【孩子修改稿】",
      cleanRevised
    ].join("\n");
  }

  return [
    "请你化身《独角兽写作营》的木头老师，用温暖、平等、孩子听得懂的大白话，按以下纯写作技法点评这篇日记：",
    "【核心技法库（只对症挑 1-2 招）】",
    "- 远近人：先写远景环境，再写近处细节，最后引出人物；",
    "- 农夫三拳法：把最精彩瞬间的动作拆成连续 3 个小动作；",
    "- 五官法：点亮眼、耳、鼻、嘴、手中的 1-2 个感官细节；",
    "- 绕一绕法则：删掉“很开心/很难过/很紧张”等干巴情绪词，改写成表情、身体反应或小动作；",
    "- 写景三段式：天空 -> 光影 -> 周边事物；",
    "- 分段及结尾：别写“连体裤”一段到底，结尾可补自然感受或愿望；",
    "【铁律】",
    "1. 绝不代写或给出“修改后范文”，把笔留给孩子；",
    "2. 不提“四要四不要”或任何对家长的说教；",
    "3. 若有明显的错漏字或“的/地/得”混用，只在末尾用括号轻提醒 1-2 处；",
    "【固定输出三步】",
    "1. 写得最真、最棒的地方：直接引用 1-2 处孩子原句精准夸奖；",
    "2. 今天送你 1-2 个升级小魔法：用“挑 1 个试试就行”的口吻，结合原句提 2-3 个好回答的启发小问题；",
    "3. 课上小伙伴的灵感参考：附 1 句贴近本篇场景的课上好句。",
    "",
    "【孩子的日记正文】",
    cleanDraft
  ].join("\n");
}

function splitDiarySentences(text) {
  const paragraphs = text.split(/\n+/).map(s => s.trim()).filter(Boolean);
  const sentences = [];
  paragraphs.forEach((p, paraIdx) => {
    const matches = p.match(/[^。！？!?…\n]+[。！？!?…]*/g) || [p];
    matches.forEach(raw => {
      const clean = raw.trim();
      if (clean) sentences.push({ idx: sentences.length + 1, paraIdx, text: clean });
    });
  });
  return { paragraphs, sentences };
}

function scoreDiarySentence(sText) {
  let score = 0;
  const hits = [];
  const dialogMatch = sText.match(/[“"][^”"]{2,}[”"]/);
  if (dialogMatch) { score += 4; hits.push(`写出了真实原话 ${dialogMatch[0]}`); }
  const simileMatch = sText.match(/(?:像|仿佛|好像|犹如)[^，。！？]{2,14}/);
  if (simileMatch) { score += 4; hits.push(`用了生动的比喻“${simileMatch[0]}”`); }
  const sensoryMatch = sText.match(/(?:红彤彤|绿油油|亮晶晶|金灿灿|黑漆漆|暖洋洋|冷冰冰|香喷喷|甜丝丝|酸溜溜|扑通|沙沙|哗啦|滴答|叮铃|咕咕|吱吱|看到|看见|听到|听见|闻到|尝到|摸到)/);
  if (sensoryMatch) { score += 3; hits.push(`抓住了“${sensoryMatch[0]}”这样的感官细节`); }
  const actionMatch = sText.match(/(?:一把|猛地|悄悄|轻轻|大步|飞奔|转身|低头|抬起|拿起|放下|推开|钻进|跳起来|瞪大|咬着|攥着|小跑|扑)/);
  if (actionMatch) { score += 3; hits.push(`用“${actionMatch[0]}”把动作写活了`); }
  const anchorMatch = sText.match(/(?:\d+分钟|\d+点|\d+米|\d+小时|早晨|傍晚|夕阳|黄昏|深夜|刚才|一瞬间)/);
  if (anchorMatch) { score += 2; hits.push(`有具体的时间锚点“${anchorMatch[0]}”`); }
  return { score, hits };
}

function pickDiaryReferenceMatch(text, goldenSentences) {
  const gs = Array.isArray(goldenSentences) ? goldenSentences : [];
  const sceneRules = [
    { test: /妈妈|爸爸|奶奶|爷爷|外婆|外公|妹妹|弟弟/, scene: "写妈妈与亲人" },
    { test: /考试|作业|老师|上课|下课|同学|校园|教室|分数/, scene: "写校园与学习" },
    { test: /吃|面|饭|菜|果|糖|蛋糕|冰淇淋|香|甜|辣/, scene: "写美食与趣事" },
    { test: /猫|狗|鸟|鱼|花|树|草|蝴蝶|蚂蚁|虫/, scene: "写动物植物" },
    { test: /太阳|夕阳|月亮|星星|雨|风|雪|云|天空|晚霞|公园|风景/, scene: "写风景四季" },
    { test: /开心|高兴|紧张|害怕|伤心|难过|生气|激动|哭|笑/, scene: "写心情情绪" }
  ];
  for (let i = 0; i < sceneRules.length; i++) {
    if (sceneRules[i].test.test(text) && gs.length > 0) {
      const candidates = gs.filter(g => g.scene === sceneRules[i].scene);
      if (candidates.length > 0) {
        const picked = candidates[text.length % candidates.length];
        return {
          scene: getSceneLabel(sceneRules[i].scene),
          text: `“${picked.sentence}”`,
          tip: picked.how_to_use || picked.teacher_comment || ""
        };
      }
    }
  }
  for (let i = 0; i < DIARY_REF_POOL.length; i++) {
    const item = DIARY_REF_POOL[i];
    if (item.keywords.some(kw => text.includes(kw))) {
      return { scene: item.scene, text: item.text, tip: "留意小伙伴怎么用具体画面代替干巴形容。" };
    }
  }
  return { scene: DIARY_REF_POOL[0].scene, text: DIARY_REF_POOL[0].text, tip: "用动作或神态把心情演出来。" };
}

/**
 * 纯本地逐句锚定日记体检（引用原句编号及具体启发问题）。
 * @param {string} rawText
 * @param {object[]} [goldenSentences]
 * @returns {{ok: boolean, praises: string[], magics: string[], dedideWarnings: string[], reference: {scene: string, text: string, tip: string}|null}}
 */
export function runLocalDiaryCheck(rawText, goldenSentences = []) {
  const text = String(rawText || "").trim();
  const charCount = text.replace(/\s+/g, "").length;
  if (!text || charCount < 6) {
    return { ok: false, praises: [], magics: [], dedideWarnings: [], reference: null };
  }

  const { paragraphs, sentences } = splitDiarySentences(text);
  const scored = sentences.map(s => Object.assign({}, s, scoreDiarySentence(s.text)));
  const topScored = [...scored].sort((a, b) => b.score - a.score);
  const praises = [];

  if (topScored[0] && topScored[0].score > 0) {
    const best = topScored[0];
    praises.push(`第 ${best.idx} 句很有画面感（${best.hits.join("，")}）：“${best.text}”`);
    if (topScored[1] && topScored[1].score > 0) {
      const second = topScored[1];
      praises.push(`第 ${second.idx} 句也很真实（${second.hits.join("，")}）：“${second.text}”`);
    }
  } else {
    const anchorS = sentences[Math.min(1, sentences.length - 1)] || sentences[0];
    praises.push(`第 ${anchorS.idx} 句真实记下了发生的事：“${anchorS.text}”`);
  }
  if (paragraphs.length >= 2) {
    praises.push(`全文自然分成了 ${paragraphs.length} 段，读起来很清爽。`);
  }

  const magics = [];
  const usedIdx = new Set();

  const emotionRegex = /(很开心|很高兴|很兴奋|非常开心|好开心|真开心|特别开心|开心极了|很难过|很伤心|真难过|很生气|好生气|很害怕|很紧张|很后悔|非常感动|特别难忘|真好玩|真有趣)/;
  const emoSentence = sentences.find(s => emotionRegex.test(s.text));
  if (emoSentence) {
    const emWord = emoSentence.text.match(emotionRegex)[1];
    usedIdx.add(emoSentence.idx);
    let q = "如果不说这个词，当时你的表情或手脚做了什么小动作？";
    if (/开心|高兴|兴奋|好玩|有趣/.test(emWord)) q = `如果不说“${emWord}”，当时嘴角翘到了哪儿？有没有拍巴掌或差点跳起来？`;
    else if (/紧张|害怕/.test(emWord)) q = `如果不说“${emWord}”，手心有没有出汗？心跳是不是扑通扑通变快了？`;
    else if (/难过|伤心|生气|后悔/.test(emWord)) q = `如果不说“${emWord}”，鼻头有没有酸酸的？是不是低着头攥紧了拳头？`;
    magics.push(`绕一绕法则 · 改写第 ${emoSentence.idx} 句：“${emoSentence.text}”。试着问自己：${q}`);
  }

  if (magics.length < 2 && paragraphs.length === 1 && charCount >= 55 && sentences.length >= 3) {
    const splitTarget = sentences[Math.floor(sentences.length / 2)];
    magics.push(`分段小魔法 · 告别连体裤：整篇 ${charCount} 字挤在 1 段里，建议在第 ${splitTarget.idx} 句“${splitTarget.text}”前回车换行。`);
  }

  const sFirst = sentences[0];
  if (magics.length < 2 && sFirst && !usedIdx.has(sFirst.idx) && !/天空|窗外|太阳|阳光|云|雨|雪|风|月亮|星星|教室|操场|客厅|台灯|傍晚|夕阳|院子/.test(sFirst.text)) {
    usedIdx.add(sFirst.idx);
    magics.push(`远近人开头 · 丰满第 1 句：“${sFirst.text}”。开头可以先加 1 句环境镜头：远处天空或声音，再到身边物件，最后引出自己。`);
  }

  const broadVerbRegex = /(玩了|吃了|去了|做了|买了|打扫|踢球|骑车|游泳|画画|写作业|收拾|帮妈妈|打针|比赛|表演|跑步|看书|玩游戏|做饭|摸摸|抓)/;
  const verbSentence = sentences.find(s => !usedIdx.has(s.idx) && broadVerbRegex.test(s.text));
  if (magics.length < 2 && verbSentence) {
    const hitVerb = verbSentence.text.match(broadVerbRegex)[1];
    usedIdx.add(verbSentence.idx);
    magics.push(`农夫三拳法 · 放慢第 ${verbSentence.idx} 句：“${verbSentence.text}”。把“${hitVerb}”拆成连续 3 个小动作，手先怎么动，身体怎么配合，最后结果怎样？`);
  }

  if (magics.length === 0) {
    magics.push("整体画面感自然流畅，挑你最喜欢的一句再读两遍，看看能不能换上更精准的动词。");
  }

  const dedideWarnings = [];
  const deBeforeVerb = text.match(/[^，。！？\s]{1,2}的(?:跑|走|跳|笑|哭|说|看|喊|飞奔|大喊|点头|拍手|钻|爬|冲)/g) || [];
  const deAfterAdj = text.match(/(?:开心|高兴|激动|紧张|飞快|轻轻|悄悄|快速|大声)的(?:跳|跑|走|笑|说|看|喊|冲)/g) || [];
  const deAfterVerb = text.match(/(?:跑|跳|笑|写|吃|玩|说|飞)的(?:很快|很慢|很好|很开心|很香|极了|不得了)/g) || [];
  const allDe = Array.from(new Set([...deBeforeVerb, ...deAfterAdj, ...deAfterVerb])).slice(0, 2);
  if (allDe.length > 0) {
    dedideWarnings.push(`轻提醒：文中的 ${allDe.map(w => `“${w}”`).join("、")} 可核对“动词前用‘地’，动词后接程度用‘得’”。`);
  }

  const reference = pickDiaryReferenceMatch(text, goldenSentences);
  return { ok: true, praises, magics, dedideWarnings, reference };
}

/**
 * 创建「独角兽书房」页面控制器，并与「家庭每日打卡」双向同步。
 * @param {{
 *   getClient: () => import("./github-api.js").GitHubDataClient|null,
 *   getTodayRecord: () => object,
 *   setTodayWritingItem: (itemName: string, done: boolean) => Promise<void>|void,
 *   flushPendingCheckinIfToday: () => Promise<void>|void,
 *   showToast: (msg: string, variant?: string, duration?: number) => void,
 *   navigateToTab: (tabName: string) => void
 * }} hooks
 */
export function createStudyController(hooks) {
  const rawData = (typeof window !== "undefined" && window.UNICORN_DATA) ? window.UNICORN_DATA : {};
  const goldenSentences = Array.isArray(rawData.goldenSentences) ? rawData.goldenSentences : [];
  const methods = Array.isArray(rawData.methods) ? rawData.methods : [];
  const interactivePacks = rawData.interactivePacks || {};
  const magicFlips = Array.isArray(interactivePacks.magic_flips) ? interactivePacks.magic_flips : [];
  const gachaPrompts = Array.isArray(interactivePacks.gacha_prompts) ? interactivePacks.gacha_prompts : [];
  const examTopics = Array.isArray(interactivePacks.exam_topics) ? interactivePacks.exam_topics : [];
  const quizzes = Array.isArray(interactivePacks.quizzes) ? interactivePacks.quizzes : [];
  const sgsGenerals = Array.isArray(rawData.sgsGenerals) ? rawData.sgsGenerals : [];
  const validGeneralIds = new Set(sgsGenerals.map(g => g.id));
  const portraitStore = createPortraitStore(hooks.getClient, sgsGenerals, PORTRAITS_DIR);

  const stoneAgeVersions = Array.isArray(rawData.stoneAgeVersions) ? rawData.stoneAgeVersions : [];
  const stoneAgeRaces = rawData.stoneAgeRaces && typeof rawData.stoneAgeRaces === "object" ? rawData.stoneAgeRaces : {};
  const stoneAgePets = Array.isArray(rawData.stoneAgePets) ? rawData.stoneAgePets : [];
  const saPortraitStore = createPortraitStore(hooks.getClient, stoneAgePets, STONE_AGE_PORTRAITS_DIR);

  let activeAtlasTab = "sgs";
  let saFilterVersion = "v25";
  let saFilterOwnedOnly = false;
  let saFilterRace = "ALL";
  let saFilterSearch = "";
  let activeSaPetDetailId = null;

  let syncMeta = loadSyncMeta();
  let appState = loadLocalState();
  let syncDebounceTimer = null;
  let isSyncInFlight = false;
  let syncVisualState = hooks.getClient() ? (syncMeta.dirty ? "warn" : "synced") : "idle";

  let activeStudySub = "today";
  let activeLibSub = "methods";
  let todayMaskEnabled = false;
  let methodCategoryFilter = "全部";
  let activeMethodDetailId = null;
  const sentenceFilter = { scene: "全部", grade: "全部年级", search: "", maskMode: false, unmasteredOnly: false };
  let currentFlipIndex = 0;

  let currentBlockMode = "far-near-person";
  let selectedTopicId = examTopics.length > 0 ? examTopics[0].id : null;
  let currentMemoPrompt = "";
  let activeDiaryEntryId = null;

  let quizFilterType = "全部混合";
  let currentQuizRound = [];
  let currentQuizIndex = 0;
  let currentRoundScore = 0;

  let activeGeneralsFaction = "全部";
  let activeGeneralDetailId = null;

  let audioCtx = null;

  function loadSyncMeta() {
    const fallback = { dirty: false, localUpdatedAt: 0, lastSyncedAt: 0, lastRemoteUpdatedAt: 0, lastRemoteSha: null, lastError: "" };
    try {
      const raw = localStorage.getItem(STUDY_SYNC_META_KEY);
      if (!raw) return fallback;
      return Object.assign({}, fallback, JSON.parse(raw));
    } catch (_) {
      return fallback;
    }
  }

  function saveSyncMeta() {
    try { localStorage.setItem(STUDY_SYNC_META_KEY, JSON.stringify(syncMeta)); } catch (_) {}
  }

  function loadLocalState() {
    try {
      const saved = localStorage.getItem(STUDY_STORAGE_KEY);
      if (!saved) return createDefaultStudyState();
      return normalizeStudyState(JSON.parse(saved), validGeneralIds);
    } catch (_) {
      return createDefaultStudyState();
    }
  }

  function saveLocalState(options = {}) {
    const fromRemote = Boolean(options.fromRemote);
    try {
      localStorage.setItem(STUDY_STORAGE_KEY, JSON.stringify(appState));
      if (!fromRemote) {
        syncMeta.dirty = true;
        syncMeta.localUpdatedAt = Date.now();
        saveSyncMeta();
        if (hooks.getClient()) {
          syncVisualState = "warn";
          updateStudySyncBadge();
          scheduleCloudPush();
        }
      }
    } catch (_) {}
  }

  function playTone(freq, duration = 0.14, type = "sine", volume = 0.045) {
    if (appState.soundMuted) return;
    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (AudioCtor) audioCtx = new AudioCtor();
      }
      if (!audioCtx) return;
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(volume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {}
  }

  function playGentleChime() {
    playTone(587.33, 0.14, "sine", 0.04);
    setTimeout(() => playTone(880, 0.22, "sine", 0.03), 90);
  }

  function copyTextWithFallback(text, successMsg) {
    const fallbackCopy = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
      ta.remove();
      return ok;
    };
    const onOk = () => hooks.showToast(successMsg, "success", 2800);
    const onFail = () => hooks.showToast("当前浏览器限制自动复制，请长按文字手动复制", "warn", 3200);
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(onOk).catch(() => (fallbackCopy() ? onOk() : onFail()));
    } else {
      fallbackCopy() ? onOk() : onFail();
    }
  }

  function getTodayWritingSet() {
    const rec = hooks.getTodayRecord() || {};
    return new Set(Array.isArray(rec.k_record_items) ? rec.k_record_items : []);
  }

  function getAllSentences() {
    return [...(appState.customSentences || []), ...goldenSentences];
  }

  function buildMaskedSentenceHtml(rawSentence, maskWords, maskEnabled) {
    const safeText = escapeHtml(rawSentence || "");
    if (!maskEnabled || !Array.isArray(maskWords) || maskWords.length === 0) return safeText;
    const safeWords = Array.from(new Set(maskWords.filter(Boolean).map(w => escapeHtml(w))))
      .sort((a, b) => b.length - a.length);
    if (safeWords.length === 0) return safeText;
    const pattern = new RegExp(safeWords.map(escapeRegExp).join("|"), "g");
    return safeText.replace(pattern, m => `<span class="study-mask-token" data-word="${m}" title="点击揭晓词语">______</span>`);
  }

  function bindMaskRevealEvents(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll(".study-mask-token").forEach(tok => {
      tok.addEventListener("click", () => {
        if (tok.classList.contains("revealed")) return;
        tok.innerHTML = tok.getAttribute("data-word") || "";
        tok.classList.add("revealed");
        playGentleChime();
      });
    });
  }

  function getFactionChipHtml(faction) {
    const cls = FACTION_CLASS_MAP[faction] || "faction-qun";
    return `<span class="sgs-faction-chip ${cls}">${escapeHtml(faction)}</span>`;
  }

  function pickNextMethodId(excludeIds) {
    if (methods.length === 0) return "";
    const excluded = new Set(excludeIds || []);
    const reviewed = new Set(appState.dailyStudy.reviewedMethodIds || []);
    const writingMethods = methods.filter(m => m.category === "写作魔法");
    const pools = [
      writingMethods.filter(m => !reviewed.has(m.id) && !excluded.has(m.id)),
      methods.filter(m => !reviewed.has(m.id) && !excluded.has(m.id)),
      writingMethods.filter(m => !excluded.has(m.id)),
      methods.filter(m => !excluded.has(m.id)),
      methods
    ];
    for (const p of pools) {
      if (p.length > 0) return p[0].id;
    }
    return methods[0].id;
  }

  function pickSentenceCandidates(count, excludeIds) {
    const all = getAllSentences();
    if (all.length === 0) return [];
    const excluded = new Set(excludeIds || []);
    const filtered = all.filter(s => !excluded.has(s.id));
    const pool = filtered.length >= count ? filtered : all;
    const priority = (item) => {
      const st = appState.sentenceStatus[item.id] || {};
      if (st.needPractice) return 0;
      if (!st.memorized) return 1;
      return 2;
    };
    return [...pool].sort((a, b) => priority(a) - priority(b)).slice(0, count).map(s => s.id);
  }

  function ensureTodayPlan() {
    const today = getTodayLocalDate();
    if (!appState.dailyStudy || appState.dailyStudy.date !== today) {
      const prevReviewed = (appState.dailyStudy && Array.isArray(appState.dailyStudy.reviewedMethodIds))
        ? appState.dailyStudy.reviewedMethodIds
        : [];
      appState.dailyStudy = createEmptyDailyStudy(today);
      appState.dailyStudy.reviewedMethodIds = prevReviewed;
    }
    let changed = false;
    const validMethodIds = new Set(methods.map(m => m.id));
    if (!appState.dailyStudy.methodId || !validMethodIds.has(appState.dailyStudy.methodId)) {
      appState.dailyStudy.methodId = pickNextMethodId([]);
      changed = true;
    }
    const sentenceMap = new Map(getAllSentences().map(s => [s.id, s]));
    appState.dailyStudy.sentenceIds = (appState.dailyStudy.sentenceIds || []).filter(id => sentenceMap.has(id));
    if (appState.dailyStudy.sentenceIds.length < 2) {
      const need = 2 - appState.dailyStudy.sentenceIds.length;
      const picked = pickSentenceCandidates(need, appState.dailyStudy.sentenceIds);
      appState.dailyStudy.sentenceIds = [...appState.dailyStudy.sentenceIds, ...picked];
      changed = true;
    }
    if (!appState.dailyStudy.promptText && gachaPrompts.length > 0) {
      appState.dailyStudy.promptText = gachaPrompts[Math.floor(Math.random() * gachaPrompts.length)];
      changed = true;
    }
    if (changed) saveLocalState({ fromRemote: true });
  }

  function updateStudySyncBadge() {
    const btn = document.getElementById("btnStudySyncNow");
    const tip = document.getElementById("studyOfflineTip");
    const hasClient = Boolean(hooks.getClient());
    if (tip) tip.style.display = hasClient ? "none" : "flex";
    if (!btn) return;
    btn.classList.remove("synced", "syncing", "warn");
    const span = btn.querySelector("span");
    if (!hasClient) {
      if (span) span.textContent = "本地保存";
    } else if (syncVisualState === "syncing") {
      btn.classList.add("syncing");
      if (span) span.textContent = "同步中";
    } else if (syncVisualState === "warn" || syncMeta.lastError) {
      btn.classList.add("warn");
      if (span) span.textContent = syncMeta.dirty ? "待同步" : "同步异常";
    } else {
      btn.classList.add("synced");
      if (span) span.textContent = "已云同步";
    }
  }

  function updateSoundToggleIcon() {
    const btn = document.getElementById("btnStudySoundToggle");
    if (!btn) return;
    btn.innerHTML = appState.soundMuted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    btn.setAttribute("aria-pressed", String(Boolean(appState.soundMuted)));
    btn.setAttribute("title", appState.soundMuted ? "已静音（点击开启）" : "提示音已开启（点击静音）");
  }

  function updateGeneralsHeaderBadge() {
    const sgsTotal = sgsGenerals.length || 50;
    const sgsCount = (appState.sgsProgress && Array.isArray(appState.sgsProgress.unlockedIds))
      ? appState.sgsProgress.unlockedIds.length
      : 0;
    const saTotal = stoneAgePets.length || 389;
    const saCount = (appState.dadStoneAge && Array.isArray(appState.dadStoneAge.unlockedIds))
      ? appState.dadStoneAge.unlockedIds.length
      : 0;
    const badge = document.getElementById("generalsCountBadge");
    if (badge) badge.textContent = `${sgsCount + saCount}`;
    const sgsBtn = document.getElementById("btnAtlasSgs");
    if (sgsBtn) sgsBtn.textContent = `Kimi · 三国杀 (${sgsCount}/${sgsTotal})`;
    const saBtn = document.getElementById("btnAtlasStoneAge");
    if (saBtn) saBtn.textContent = `爸爸 · 石器时代 (${saCount}/${saTotal})`;
    const progressEl = document.getElementById("generalsProgressText");
    if (progressEl) {
      progressEl.textContent = activeAtlasTab === "stoneage"
        ? `爸爸运动、英语、写日记、公众号研学全齐解锁 1 只（每天上限 1 只）· 已收集 ${saCount} / ${saTotal} 只`
        : `Kimi 英语、数学、独角兽写作（写日记 + 3 选 2）全齐解锁 1 位（每天上限 1 位）· 已收集 ${sgsCount} / ${sgsTotal} 位`;
    }
  }

  // ==================== 云端同步（复用 family-checkin Token） ====================
  function scheduleCloudPush() {
    if (!hooks.getClient()) return;
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      syncFromCloud({ silent: true });
    }, 1200);
  }

  async function syncFromCloud(options = {}) {
    const silent = Boolean(options.silent);
    const client = hooks.getClient();
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (!client) {
      syncVisualState = "idle";
      updateStudySyncBadge();
      return false;
    }
    if (isSyncInFlight) return false;

    isSyncInFlight = true;
    syncVisualState = "syncing";
    updateStudySyncBadge();

    try {
      const remoteRes = await client.loadJsonFile(STUDY_REMOTE_PATH);
      let finalSha = remoteRes.sha;
      let finalRemoteUpdatedAt = 0;

      if (remoteRes.missing) {
        const pushTs = syncMeta.localUpdatedAt || Date.now();
        const payload = {
          schemaVersion: 2,
          updatedAt: pushTs,
          updatedBy: /iPad/.test(navigator.userAgent || "") ? "iPad" : "Web",
          state: appState
        };
        const saved = await client.saveJsonFile(STUDY_REMOTE_PATH, payload, null, `unicorn-study: init (${getTodayLocalDate()})`);
        finalSha = saved.sha;
        finalRemoteUpdatedAt = pushTs;
      } else {
        const parsed = remoteRes.data || {};
        const remoteState = parsed.state
          ? normalizeStudyState(parsed.state, validGeneralIds)
          : normalizeStudyState(parsed, validGeneralIds);
        const remoteUpdatedAt = Number(parsed.updatedAt) || 0;
        finalRemoteUpdatedAt = remoteUpdatedAt;

        if (!syncMeta.dirty && (syncMeta.localUpdatedAt === 0 || remoteUpdatedAt > syncMeta.lastRemoteUpdatedAt)) {
          appState = remoteState;
          saveLocalState({ fromRemote: true });
          refreshAllViews();
        } else if (syncMeta.dirty) {
          appState = mergeStudyStates(appState, remoteState, syncMeta.localUpdatedAt, remoteUpdatedAt);
          saveLocalState({ fromRemote: true });
          refreshAllViews();

          const pushTs = Math.max(Date.now(), syncMeta.localUpdatedAt || 0, remoteUpdatedAt + 1);
          const payload = {
            schemaVersion: 2,
            updatedAt: pushTs,
            updatedBy: /iPad/.test(navigator.userAgent || "") ? "iPad" : "Web",
            state: appState
          };
          try {
            const pushed = await client.saveJsonFile(STUDY_REMOTE_PATH, payload, remoteRes.sha, `unicorn-study: sync (${getTodayLocalDate()})`);
            finalSha = pushed.sha;
            finalRemoteUpdatedAt = pushTs;
          } catch (pushErr) {
            if (pushErr && pushErr.code === "CONFLICT") {
              const latest = await client.loadJsonFile(STUDY_REMOTE_PATH);
              const latestParsed = latest.data || {};
              const latestState = latestParsed.state
                ? normalizeStudyState(latestParsed.state, validGeneralIds)
                : normalizeStudyState(latestParsed, validGeneralIds);
              appState = mergeStudyStates(appState, latestState, pushTs, Number(latestParsed.updatedAt) || 0);
              saveLocalState({ fromRemote: true });
              refreshAllViews();
              const retryTs = Date.now();
              const retryPayload = { schemaVersion: 2, updatedAt: retryTs, updatedBy: "Web", state: appState };
              const retried = await client.saveJsonFile(STUDY_REMOTE_PATH, retryPayload, latest.sha, `unicorn-study: merge (${getTodayLocalDate()})`);
              finalSha = retried.sha;
              finalRemoteUpdatedAt = retryTs;
            } else {
              throw pushErr;
            }
          }
        }
      }

      syncMeta.dirty = false;
      syncMeta.lastSyncedAt = Date.now();
      syncMeta.lastRemoteUpdatedAt = finalRemoteUpdatedAt;
      syncMeta.lastRemoteSha = finalSha;
      syncMeta.lastError = "";
      saveSyncMeta();
      syncVisualState = "synced";
      updateStudySyncBadge();
      Promise.all([portraitStore.refreshIndex(), saPortraitStore.refreshIndex()]).then(() => {
        renderSanguoshaSlots();
        renderStoneAgeSlot();
        const gModal = document.getElementById("generalsModal");
        if (gModal && gModal.classList.contains("active")) {
          if (activeAtlasTab === "stoneage") renderStoneAgeAtlasContent();
          else renderGeneralsModalContent();
        }
      });
      if (!silent) hooks.showToast("独角兽书房已完成云端同步", "success", 2200);
      return true;
    } catch (err) {
      syncMeta.lastError = err && err.message ? err.message : "同步异常";
      saveSyncMeta();
      syncVisualState = "warn";
      updateStudySyncBadge();
      if (!silent) hooks.showToast(syncMeta.lastError, "warn", 3000);
      return false;
    } finally {
      isSyncInFlight = false;
    }
  }

  // ==================== 双处三国杀奖励卡渲染 ====================
  function buildSgsCardHtml(contextName) {
    const rec = hooks.getTodayRecord() || {};
    const engDone = isKEngDone(rec);
    const mathDone = Boolean(rec.k_math);
    const wp = getKWritingProgress(rec);
    const writingAllDone = wp.isDone;
    const allThreeSubjectsDone = isKimiAllDone(rec);

    const today = getTodayLocalDate();
    const totalCount = sgsGenerals.length || 50;
    const unlockedCount = (appState.sgsProgress && Array.isArray(appState.sgsProgress.unlockedIds))
      ? appState.sgsProgress.unlockedIds.length
      : 0;
    const prog = appState.sgsProgress || createEmptySgsProgress();
    const unlockedToday = prog.lastUnlockDate === today && prog.todayUnlockedId
      ? sgsGenerals.find(g => g.id === prog.todayUnlockedId)
      : null;

    if (unlockedToday) {
      const skillSummary = (unlockedToday.skills || []).map(sk => `<strong>${escapeHtml(sk.name)}</strong>`).join(" · ");
      const firstQuote = (unlockedToday.quotes && unlockedToday.quotes[0]) ? `“${escapeHtml(unlockedToday.quotes[0])}”` : "";
      return `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">今晚三国杀奖励已解锁</span>
            <span class="sgs-chip-meta sgs-chip-success">${unlockedCount} / ${totalCount} 位</span>
          </div>
          <button type="button" class="sgs-link-btn" data-sgs-open-detail="${escapeHtml(unlockedToday.id)}">查看完整档案 ${ICON_CHEVRON_RIGHT}</button>
        </div>
        <div class="sgs-revealed-box sgs-revealed-with-portrait">
          ${buildPortraitSlotHtml(unlockedToday, "sgs-portrait-sm")}
          <div class="sgs-revealed-main">
            <div class="sgs-revealed-top">
              <div class="sgs-revealed-title-wrap">
                ${getFactionChipHtml(unlockedToday.faction)}
                <span class="sgs-revealed-name">${escapeHtml(unlockedToday.name)}</span>
                <span class="sgs-chip-meta">${escapeHtml(unlockedToday.title)}</span>
                <span class="sgs-chip-meta">${unlockedToday.hp} 体力</span>
              </div>
              <span class="sgs-chip-meta">${escapeHtml(unlockedToday.pack)}</span>
            </div>
            <div class="sgs-revealed-skills">技能：${skillSummary}</div>
            ${firstQuote ? `<div class="sgs-revealed-quote">${firstQuote}</div>` : ""}
          </div>
        </div>`;
    }

    if (!allThreeSubjectsDone) {
      const pill = (ok, label) => `<span class="sgs-subj-pill${ok ? " done" : ""}">${ok ? CHECK_SVG : ""}<span>${escapeHtml(label)}</span></span>`;
      const actionBtn = contextName === "checkin"
        ? `<button type="button" class="sgs-link-btn" data-sgs-go-study="1">去独角兽书房 ${ICON_CHEVRON_RIGHT}</button>`
        : `<button type="button" class="sgs-link-btn" data-sgs-go-checkin="1">去今日打卡 ${ICON_CHEVRON_RIGHT}</button>`;
      const writingLabel = writingAllDone
        ? "独角兽写作"
        : (wp.hasDiary
          ? `写作 进阶${wp.electiveCount}/${wp.electiveRequired}`
          : (wp.electiveCount >= wp.electiveRequired ? "写作 差日记" : `写作 日记+进阶${wp.electiveCount}/${wp.electiveRequired}`));
      return `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">三科全齐解锁今晚 1 位三国杀武将</span>
            <span class="sgs-chip-meta">已收集 ${unlockedCount} / ${totalCount} 位</span>
          </div>
          ${actionBtn}
        </div>
        <div class="sgs-subj-row">
          ${pill(engDone, "每日英语")}
          ${pill(mathDone, "每日数学")}
          ${pill(writingAllDone, writingLabel)}
        </div>
        <div class="sgs-reward-desc">完成英语、数学及独角兽写作（写日记 + 看公众号 / 看方法 / 写金句 3 选 2）后，这里会立刻展开今晚盲盒签。</div>`;
    }

    const offerRes = getNextSgsOffer(appState, sgsGenerals, today);
    if (offerRes.changed) {
      saveLocalState({ fromRemote: false });
    }

    if (offerRes.mode === "complete") {
      return `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">三国杀 50 武将已全部集齐</span>
            <span class="sgs-chip-meta sgs-chip-success">${totalCount} / ${totalCount} 位</span>
          </div>
          <button type="button" class="sgs-link-btn" data-sgs-open-modal="1">翻阅武将册 ${ICON_CHEVRON_RIGHT}</button>
        </div>
        <div class="sgs-reward-desc">恭喜集齐全部 ${totalCount} 位三国名将，随时打开右上角武将册重温技能及历史典故。</div>`;
    }

    if (offerRes.mode === "god" && offerRes.god) {
      const god = offerRes.god;
      return `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">里程碑惊喜：第 ${god.milestoneAt} 位神将降临</span>
            <span class="sgs-chip-meta">${unlockedCount} / ${totalCount} 位</span>
          </div>
          <button type="button" class="sgs-link-btn" data-sgs-open-modal="1">查看武将册</button>
        </div>
        <div class="sgs-milestone-box">
          <div class="sgs-milestone-title">今晚解锁第 ${god.milestoneAt} 位专属神将</div>
          <div class="sgs-reward-desc">线索：${escapeHtml(god.faction)} · 「${escapeHtml(god.title)}」</div>
          <button type="button" class="btn-primary sgs-claim-btn" data-sgs-claim="${escapeHtml(god.id)}">揭晓专属神将</button>
        </div>`;
    }

    const offerCards = (offerRes.offerIds || []).map((id, idx) => {
      const g = sgsGenerals.find(item => item.id === id);
      if (!g) return "";
      return `
        <button type="button" class="sgs-blind-card" data-sgs-claim="${escapeHtml(g.id)}">
          ${getFactionChipHtml(g.faction)}
          <div class="sgs-blind-title">「${escapeHtml(g.title)}」</div>
          <div class="sgs-blind-cta">线索签 ${idx + 1} · 翻开看看</div>
        </button>`;
    }).join("");

    return `
      <div class="sgs-reward-head">
        <div class="sgs-reward-kicker-row">
          <span class="sgs-kicker">三科全齐，今晚 3 选 1 盲盒翻牌</span>
          <span class="sgs-chip-meta">已收集 ${unlockedCount} / ${totalCount} 位</span>
        </div>
        <button type="button" class="sgs-link-btn" data-sgs-open-modal="1">查看武将册</button>
      </div>
      <div class="sgs-reward-desc">先根据“阵营 + 称号”猜猜是谁，再亲手挑 1 张翻开收入武将册（每晚限领 1 位）。</div>
      <div class="sgs-offer-list">${offerCards}</div>`;
  }

  function bindSgsSlotEvents(slotEl) {
    if (!slotEl) return;
    slotEl.querySelectorAll("[data-sgs-claim]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const gid = btn.getAttribute("data-sgs-claim");
        await handleClaimGeneral(gid);
      });
    });
    slotEl.querySelectorAll("[data-sgs-open-detail]").forEach(btn => {
      btn.addEventListener("click", () => {
        openGeneralsModal(btn.getAttribute("data-sgs-open-detail"));
      });
    });
    slotEl.querySelectorAll("[data-sgs-open-modal]").forEach(btn => {
      btn.addEventListener("click", () => openGeneralsModal());
    });
    slotEl.querySelectorAll("[data-sgs-go-study]").forEach(btn => {
      btn.addEventListener("click", () => hooks.navigateToTab("study"));
    });
    slotEl.querySelectorAll("[data-sgs-go-checkin]").forEach(btn => {
      btn.addEventListener("click", () => hooks.navigateToTab("checkin"));
    });
  }

  function openCardZoomModal(imgSrc, captionText, isPixelArt = false) {
    const modal = document.getElementById("cardZoomModal");
    const img = document.getElementById("cardZoomImg");
    const cap = document.getElementById("cardZoomCaption");
    if (!modal || !img) return;
    img.src = imgSrc;
    img.alt = captionText || "放大查看";
    img.classList.toggle("pixelated", Boolean(isPixelArt));
    if (cap) cap.textContent = captionText || "";
    modal.classList.add("active");
  }

  function closeCardZoomModal() {
    const modal = document.getElementById("cardZoomModal");
    const img = document.getElementById("cardZoomImg");
    if (modal) modal.classList.remove("active");
    if (img) img.src = "";
  }

  function buildPortraitSlotHtml(g, sizeClass) {
    const factionCls = FACTION_CLASS_MAP[g.faction] || "faction-qun";
    const stampChar = escapeHtml((g.name || "将").replace(/^神/, "").slice(0, 1) || "将");
    const isSmall = sizeClass === "sgs-portrait-xs";
    const isZoomable = sizeClass === "sgs-portrait-lg" || sizeClass === "sgs-portrait-sm";
    return `
      <div class="sgs-portrait-frame ${sizeClass} ${factionCls}${isZoomable ? " sgs-zoomable" : ""}" data-portrait-gid="${escapeHtml(g.id)}" data-portrait-alt="${escapeHtml(g.name)}"${isZoomable ? ' title="点击放大查看整张卡"' : ""}>
        <div class="sgs-portrait-fallback">
          ${isSmall ? "" : ICON_CREST_SHIELD}
          <span class="sgs-portrait-seal">${stampChar}</span>
          ${isSmall ? "" : `<span class="sgs-portrait-seal-sub">${escapeHtml(g.faction)} · ${escapeHtml(g.title)}</span>`}
        </div>
      </div>`;
  }

  function hydratePortraitSlots(rootEl, unlockedSet) {
    if (!rootEl || !portraitStore) return;
    rootEl.querySelectorAll("[data-portrait-gid]").forEach(slot => {
      const gid = slot.getAttribute("data-portrait-gid");
      if (!gid || !unlockedSet.has(gid) || !portraitStore.hasPortrait(gid)) return;
      if (slot.querySelector("img.sgs-portrait-img")) return;
      const altText = slot.getAttribute("data-portrait-alt") || gid;
      portraitStore.getPortraitUrl(gid).then(url => {
        if (!url || !slot.isConnected) return;
        if (slot.querySelector("img.sgs-portrait-img")) return;
        const img = document.createElement("img");
        img.className = "sgs-portrait-img";
        img.src = url;
        img.alt = altText;
        img.loading = "lazy";
        img.onerror = () => img.remove();
        slot.appendChild(img);
        if (slot.classList.contains("sgs-zoomable") && !slot.dataset.zoomBound) {
          slot.dataset.zoomBound = "1";
          slot.addEventListener("click", (e) => {
            e.stopPropagation();
            openCardZoomModal(url, `${altText} · 完整武将卡`, false);
          });
        }
      });
    });
  }

  function renderSanguoshaSlots() {
    const checkinSlot = document.getElementById("checkinSgsSlot");
    const studySlot = document.getElementById("studySgsSlot");
    const unlockedSet = new Set((appState.sgsProgress && appState.sgsProgress.unlockedIds) || []);
    if (checkinSlot) {
      checkinSlot.innerHTML = buildSgsCardHtml("checkin");
      bindSgsSlotEvents(checkinSlot);
      hydratePortraitSlots(checkinSlot, unlockedSet);
    }
    if (studySlot) {
      studySlot.innerHTML = buildSgsCardHtml("study");
      bindSgsSlotEvents(studySlot);
      hydratePortraitSlots(studySlot, unlockedSet);
    }
    updateGeneralsHeaderBadge();
  }

  async function handleClaimGeneral(generalId) {
    const res = claimSgsGeneral(appState, generalId, sgsGenerals, getTodayLocalDate());
    if (!res.ok) {
      if (res.reason === "ALREADY_CLAIMED_TODAY") {
        hooks.showToast("今晚已经领过武将啦，明天再来翻牌吧", "default", 2200);
      }
      return;
    }
    saveLocalState();
    playGentleChime();
    renderSanguoshaSlots();
    hooks.showToast(`恭喜解锁「${res.general.name}」（${res.general.title}）`, "success", 2800);
    if (typeof hooks.flushPendingCheckinIfToday === "function") {
      await hooks.flushPendingCheckinIfToday();
    }
    if (hooks.getClient()) {
      syncFromCloud({ silent: true });
    }
  }

  function buildSaElementBarHtml(elements) {
    const el = elements || {};
    const items = [
      ["earth", Number(el.earth) || 0, "地"],
      ["water", Number(el.water) || 0, "水"],
      ["fire", Number(el.fire) || 0, "火"],
      ["wind", Number(el.wind) || 0, "风"]
    ].filter(([, val]) => val > 0);
    return `<div class="sa-el-bar">${items.map(([k, val, label]) =>
      `<span class="sa-el-seg sa-el-${k}" style="width:${val}%;" title="${label} ${val}"></span>`
    ).join("")}</div>`;
  }

  function buildSaSpriteSlotHtml(pet, sizeClass) {
    const firstChar = escapeHtml((pet.name || "宠").slice(0, 1));
    const isZoomable = sizeClass === "sa-sprite-lg" || sizeClass === "sa-sprite-sm";
    return `
      <div class="sa-sprite-frame ${sizeClass}${isZoomable ? " sgs-zoomable" : ""}" data-sa-gid="${escapeHtml(pet.id)}" data-sa-alt="${escapeHtml(pet.name)}"${isZoomable ? ' title="点击放大查看"' : ""}>
        <div class="sa-sprite-fallback">
          <span class="sa-sprite-seal">${firstChar}</span>
        </div>
      </div>`;
  }

  function hydrateSaSpriteSlots(rootEl, unlockedSet) {
    if (!rootEl || !saPortraitStore) return;
    rootEl.querySelectorAll("[data-sa-gid]").forEach(slot => {
      const pid = slot.getAttribute("data-sa-gid");
      if (!pid || !unlockedSet.has(pid) || !saPortraitStore.hasPortrait(pid)) return;
      if (slot.querySelector("img.sa-sprite-img")) return;
      const altText = slot.getAttribute("data-sa-alt") || pid;
      saPortraitStore.getPortraitUrl(pid).then(url => {
        if (!url || !slot.isConnected || slot.querySelector("img.sa-sprite-img")) return;
        const img = document.createElement("img");
        img.className = "sa-sprite-img";
        img.src = url;
        img.alt = altText;
        img.loading = "lazy";
        img.onerror = () => img.remove();
        slot.appendChild(img);
        if (slot.classList.contains("sgs-zoomable") && !slot.dataset.zoomBound) {
          slot.dataset.zoomBound = "1";
          slot.addEventListener("click", (e) => {
            e.stopPropagation();
            openCardZoomModal(url, altText, true);
          });
        }
      });
    });
  }

  function renderStoneAgeSlot() {
    const slot = document.getElementById("dadStoneAgeSlot");
    if (!slot || stoneAgePets.length === 0) return;
    if (!appState.dadStoneAge) appState.dadStoneAge = createEmptyStoneAgeProgress();
    const prog = appState.dadStoneAge;
    const rec = (typeof hooks.getTodayRecord === "function" ? hooks.getTodayRecord() : null) || {};
    const sportDone = isLSportDone(rec);
    const engDone = Boolean(rec.l_eng);
    const diaryDone = Boolean(rec.l_diary);
    const wechatDone = Boolean(rec.l_wechat_study);
    const writingDoneCount = (diaryDone ? 1 : 0) + (wechatDone ? 1 : 0);
    const writingAllDone = isLWritingAllDone(rec);
    const allDone = isDadAllDone(rec);
    const today = getTodayLocalDate();
    const totalCount = stoneAgePets.length;
    const unlockedCount = prog.unlockedIds.length;
    const unlockedSet = new Set(prog.unlockedIds);

    const unlockedToday = prog.lastUnlockDate === today && prog.todayUnlockedId
      ? stoneAgePets.find(p => p.id === prog.todayUnlockedId)
      : null;

    if (unlockedToday) {
      const race = stoneAgeRaces[unlockedToday.raceId] || { name: unlockedToday.raceName, trait: "" };
      const titleName = unlockedToday.alias ? `${unlockedToday.name}（${unlockedToday.alias}）` : unlockedToday.name;
      const g = unlockedToday.growth || {};
      const lv1 = unlockedToday.lv1 || {};
      slot.innerHTML = `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">今晚石器宠物已捕捉</span>
            <span class="sgs-chip-meta sgs-chip-success">${unlockedCount} / ${totalCount} 只</span>
          </div>
          <button type="button" class="sgs-link-btn" data-sa-open-detail="${escapeHtml(unlockedToday.id)}">查看图鉴 ${ICON_CHEVRON_RIGHT}</button>
        </div>
        <div class="sgs-revealed-box sgs-revealed-with-portrait">
          ${buildSaSpriteSlotHtml(unlockedToday, "sa-sprite-sm")}
          <div class="sgs-revealed-main">
            <div class="sgs-revealed-top">
              <div class="sgs-revealed-title-wrap">
                <span class="sgs-revealed-name">${escapeHtml(titleName)}</span>
                <span class="sgs-chip-meta">${escapeHtml(race.name)}</span>
              </div>
              <span class="sgs-chip-meta">${escapeHtml(formatElementsText(unlockedToday.elements))}</span>
            </div>
            ${buildSaElementBarHtml(unlockedToday.elements)}
            <div class="sgs-revealed-skills" style="margin-top:6px;">三围成长：<strong>${escapeHtml(formatRange(g.total))}</strong> · 1 级初血：<strong>${escapeHtml(formatRange(lv1.hp, 0))}</strong></div>
            ${unlockedToday.source ? `<div class="sgs-revealed-skills" style="margin-top:4px;">来源：${escapeHtml(unlockedToday.source)}</div>` : ""}
            ${unlockedToday.exclusiveSkill ? `<div class="sgs-revealed-skills" style="margin-top:4px;">专属技：<strong>${escapeHtml(unlockedToday.exclusiveSkill.name)}</strong></div>` : ""}
            ${unlockedToday.lore ? `<div class="sgs-revealed-quote">${escapeHtml(unlockedToday.lore)}</div>` : ""}
          </div>
        </div>`;
      hydrateSaSpriteSlots(slot, unlockedSet);
      slot.querySelectorAll("[data-sa-open-detail]").forEach(btn => {
        btn.addEventListener("click", () => openGeneralsModal(btn.getAttribute("data-sa-open-detail"), "stoneage"));
      });
      return;
    }

    const statuses = getVersionUnlockStatus(prog, stoneAgePets, stoneAgeVersions);
    const curVer = statuses.find(s => s.id === prog.activeVersion && s.isOpen) || statuses[0];

    if (!allDone) {
      const pill = (ok, label) => `<span class="sgs-subj-pill${ok ? " done" : ""}">${ok ? CHECK_SVG : ""}<span>${escapeHtml(label)}</span></span>`;
      slot.innerHTML = `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">全齐解锁今晚 1 只石器时代宠物</span>
            <span class="sgs-chip-meta">已收集 ${unlockedCount} / ${totalCount} 只</span>
          </div>
          <button type="button" class="sgs-link-btn" data-sa-open-atlas="1">查看图册 ${ICON_CHEVRON_RIGHT}</button>
        </div>
        <div class="sgs-subj-row">
          ${pill(sportDone, "运动打卡")}
          ${pill(engDone, "英语开口")}
          ${pill(writingAllDone, `每日读写 ${writingDoneCount}/2`)}
        </div>
        <div class="sgs-reward-desc">当前资料片：<strong>${escapeHtml(curVer ? curVer.name : "2.5 精灵王传说")}</strong>（已捕 ${curVer ? curVer.unlockedCount : 0}/${curVer ? curVer.total : 125}）。</div>`;
      slot.querySelectorAll("[data-sa-open-atlas]").forEach(btn => {
        btn.addEventListener("click", () => openGeneralsModal(null, "stoneage"));
      });
      return;
    }

    const offerRes = getNextStoneAgeOffer(prog, stoneAgePets, stoneAgeVersions, today);
    if (offerRes.changed) saveLocalState({ fromRemote: false });

    if (offerRes.mode === "complete") {
      slot.innerHTML = `
        <div class="sgs-reward-head">
          <div class="sgs-reward-kicker-row">
            <span class="sgs-kicker">石器时代全 389 只宠物已集齐</span>
            <span class="sgs-chip-meta sgs-chip-success">${totalCount} / ${totalCount} 只</span>
          </div>
          <button type="button" class="sgs-link-btn" data-sa-open-atlas="1">翻阅图册 ${ICON_CHEVRON_RIGHT}</button>
        </div>`;
      slot.querySelectorAll("[data-sa-open-atlas]").forEach(btn => {
        btn.addEventListener("click", () => openGeneralsModal(null, "stoneage"));
      });
      return;
    }

    const openVers = statuses.filter(s => s.isOpen && s.unlockedCount < s.total);
    const verSelectHtml = openVers.length > 1
      ? `<select class="sa-ver-select" id="saOfferVerSelect" aria-label="切换捕捉资料片">${openVers.map(v =>
          `<option value="${escapeHtml(v.id)}"${v.id === prog.activeVersion ? " selected" : ""}>${escapeHtml(v.shortName)} (${v.unlockedCount}/${v.total})</option>`
        ).join("")}</select>`
      : `<span class="sgs-chip-meta sgs-chip-blue">${escapeHtml(offerRes.version ? offerRes.version.shortName : "2.5 经典")}</span>`;

    const cardsHtml = (offerRes.offerIds || []).map((pid, idx) => {
      const p = stoneAgePets.find(x => x.id === pid);
      if (!p) return "";
      return `
        <button type="button" class="sgs-blind-card" data-sa-claim="${escapeHtml(p.id)}">
          <div class="sgs-card-top" style="width:100%;">
            <span class="sgs-chip-meta">${escapeHtml(p.raceName)}</span>
            <span class="sgs-order-tag">遇敌签 ${idx + 1}</span>
          </div>
          <div class="sgs-blind-title">${escapeHtml(formatElementsText(p.elements))}</div>
          ${buildSaElementBarHtml(p.elements)}
          <div class="sgs-blind-cta">点击捕捉</div>
        </button>`;
    }).join("");

    slot.innerHTML = `
      <div class="sgs-reward-head">
        <div class="sgs-reward-kicker-row">
          <span class="sgs-kicker">今晚 3 选 1 遇敌捕捉</span>
          ${verSelectHtml}
        </div>
        <button type="button" class="sgs-link-btn" data-sa-open-atlas="1">查看图册</button>
      </div>
      <div class="sgs-offer-list">${cardsHtml}</div>`;

    slot.querySelectorAll("[data-sa-open-atlas]").forEach(btn => {
      btn.addEventListener("click", () => openGeneralsModal(null, "stoneage"));
    });
    const verSel = document.getElementById("saOfferVerSelect");
    if (verSel) {
      verSel.addEventListener("change", (e) => {
        prog.activeVersion = e.target.value;
        prog.todayOfferDate = "";
        prog.todayOfferIds = [];
        saveLocalState();
        renderStoneAgeSlot();
      });
    }
    slot.querySelectorAll("[data-sa-claim]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const pid = btn.getAttribute("data-sa-claim");
        const res = claimStoneAgePet(prog, pid, stoneAgePets, getTodayLocalDate());
        if (!res.ok) {
          if (res.reason === "ALREADY_CLAIMED_TODAY") {
            hooks.showToast("今晚已经捕捉过宠物啦，明天再来遇敌吧", "default", 2200);
          }
          return;
        }
        saveLocalState();
        playGentleChime();
        renderStoneAgeSlot();
        updateGeneralsHeaderBadge();
        hooks.showToast(`成功捕捉「${res.pet.name}」${res.pet.alias ? `（${res.pet.alias}）` : ""}`, "success", 2800);
        if (typeof hooks.flushPendingCheckinIfToday === "function") {
          await hooks.flushPendingCheckinIfToday();
        }
        if (hooks.getClient()) {
          syncFromCloud({ silent: true });
        }
      });
    });
  }

  function renderStoneAgeAtlasContent() {
    const verBar = document.getElementById("saVersionBar");
    const raceSel = document.getElementById("saRaceFilter");
    const grid = document.getElementById("saPetsGrid");
    const listView = document.getElementById("saListView");
    const detailView = document.getElementById("saDetailView");
    if (!verBar || !grid || !listView || !detailView) return;

    if (!appState.dadStoneAge) appState.dadStoneAge = createEmptyStoneAgeProgress();
    const prog = appState.dadStoneAge;
    const unlockedSet = new Set(prog.unlockedIds || []);
    const statuses = getVersionUnlockStatus(prog, stoneAgePets, stoneAgeVersions);

    if (activeSaPetDetailId && unlockedSet.has(activeSaPetDetailId)) {
      const pet = stoneAgePets.find(p => p.id === activeSaPetDetailId);
      if (pet) {
        listView.style.display = "none";
        detailView.style.display = "block";
        const race = stoneAgeRaces[pet.raceId] || { name: pet.raceName, trait: "" };
        const ver = stoneAgeVersions.find(v => v.id === pet.version);
        const g = pet.growth || { total: [0, 0], hp: [0, 0], atk: [0, 0], def: [0, 0], agi: [0, 0] };
        const lv1 = pet.lv1 || { hp: [0, 0], atk: [0, 0], def: [0, 0], agi: [0, 0] };
        const growthRow = (label, pair, maxRef) => {
          const mid = (Number(pair[0]) + Number(pair[1])) / 2;
          const pct = Math.min(100, Math.max(4, Math.round((mid / maxRef) * 100)));
          return `
          <div class="sa-stat-row">
            <span class="sa-stat-label">${label}</span>
            <div class="sa-stat-track"><div class="sa-stat-fill" style="width:${pct}%;"></div></div>
            <span class="sa-stat-val">${escapeHtml(formatRange(pair, 2))}</span>
          </div>`;
        };
        const lv1Cell = (label, pair) => `
          <div class="sa-lv1-cell">
            <span class="sa-lv1-label">${label}</span>
            <span class="sa-lv1-val">${escapeHtml(formatRange(pair, 0))}</span>
          </div>`;
        detailView.innerHTML = `
          <button type="button" class="btn-secondary" id="btnCloseSaDetail">返回石器图册</button>
          <div class="sgs-detail-card">
            <div class="sgs-detail-layout">
              <div class="sgs-detail-portrait-col">
                ${buildSaSpriteSlotHtml(pet, "sa-sprite-lg")}
                <div class="sgs-upload-tip">点击动态宠物可放大查看</div>
                <div class="sgs-upload-tip">${escapeHtml(ver ? ver.name : pet.version)}</div>
              </div>
              <div class="sgs-detail-info-col">
                <div class="sgs-reward-kicker-row">
                  <span class="sgs-chip-meta">${escapeHtml(race.name)}</span>
                  <span class="sgs-chip-meta">${escapeHtml(pet.role)}</span>
                  <span class="sgs-chip-meta">${escapeHtml(ver ? ver.shortName : pet.version)}</span>
                </div>
                <div class="sgs-detail-title-row">
                  <h3 class="sgs-detail-name">${escapeHtml(pet.name)}</h3>
                  ${pet.alias ? `<span class="sgs-detail-epithet">${escapeHtml(pet.alias)}</span>` : ""}
                </div>
                <div>
                  <div class="sa-mini-label">四属性配比：${escapeHtml(formatElementsText(pet.elements))}</div>
                  ${buildSaElementBarHtml(pet.elements)}
                </div>
                <div class="sa-growth-card">
                  <div class="sa-growth-head">
                    <span class="sa-card-sec-title">每级成长区间（原版公式）</span>
                    <span class="sgs-chip-meta sgs-chip-blue sa-total-chip">三围总成长 ${escapeHtml(formatRange(g.total, 2))}</span>
                  </div>
                  <div class="sa-stats-list">
                    ${growthRow("血", g.hp, 13.5)}
                    ${growthRow("攻", g.atk, 3.0)}
                    ${growthRow("防", g.def, 2.6)}
                    ${growthRow("敏", g.agi, 2.8)}
                  </div>
                </div>
                <div class="sa-lv1-card">
                  <div class="sa-card-sec-title" style="margin-bottom:8px;">1 级初始四围参考</div>
                  <div class="sa-lv1-grid">
                    ${lv1Cell("初血", lv1.hp)}
                    ${lv1Cell("初攻", lv1.atk)}
                    ${lv1Cell("初防", lv1.def)}
                    ${lv1Cell("初敏", lv1.agi)}
                  </div>
                </div>
                ${pet.exclusiveSkill ? `
                <div class="sa-exclusive-box">
                  <div class="sgs-skill-name">原版专属技 · ${escapeHtml(pet.exclusiveSkill.name)}</div>
                  <div class="sgs-skill-desc">${escapeHtml(pet.exclusiveSkill.desc)}</div>
                </div>` : ""}
                ${pet.source ? `
                <div class="sa-source-box">
                  <div class="sgs-skill-name">获取来源</div>
                  <div class="sa-source-text">${escapeHtml(pet.source)}</div>
                  ${pet.lore ? `<div class="sa-source-lore">${escapeHtml(pet.lore)}</div>` : (race.trait ? `<div class="sa-source-lore">${escapeHtml(race.trait)}</div>` : "")}
                </div>` : ""}
              </div>
            </div>
          </div>`;
        hydrateSaSpriteSlots(detailView, unlockedSet);
        document.getElementById("btnCloseSaDetail")?.addEventListener("click", () => {
          activeSaPetDetailId = null;
          renderStoneAgeAtlasContent();
        });
        return;
      }
      activeSaPetDetailId = null;
    }

    detailView.style.display = "none";
    listView.style.display = "block";

    verBar.innerHTML = statuses.map(s => {
      const cls = `sa-ver-pill${saFilterVersion === s.id ? " active" : ""}${s.isOpen ? "" : " locked"}`;
      const tag = s.isOpen ? `${s.unlockedCount}/${s.total}` : `再捕${s.prevMissing}只开`;
      return `<button type="button" class="${cls}" data-sa-ver="${escapeHtml(s.id)}">
        <span>${escapeHtml(s.shortName)}</span>
        <span class="sa-ver-count">${tag}</span>
      </button>`;
    }).join("");
    verBar.querySelectorAll("[data-sa-ver]").forEach(btn => {
      btn.addEventListener("click", () => {
        saFilterVersion = btn.getAttribute("data-sa-ver");
        saFilterRace = "ALL";
        renderStoneAgeAtlasContent();
      });
    });

    const verPets = stoneAgePets.filter(p => p.version === saFilterVersion);
    const raceIds = Array.from(new Set(verPets.map(p => p.raceId))).sort((a, b) => a - b);
    if (raceSel) {
      raceSel.innerHTML = `<option value="ALL">全部族群</option>` + raceIds.map(rid => {
        const rn = stoneAgeRaces[rid] ? stoneAgeRaces[rid].name : `族群 ${rid}`;
        return `<option value="${rid}"${String(rid) === String(saFilterRace) ? " selected" : ""}>${escapeHtml(rn)}</option>`;
      }).join("");
    }

    const curStatus = statuses.find(s => s.id === saFilterVersion);
    const filtered = verPets.filter(p => {
      if (saFilterOwnedOnly && !unlockedSet.has(p.id)) return false;
      if (saFilterRace !== "ALL" && String(p.raceId) !== String(saFilterRace)) return false;
      if (saFilterSearch) {
        if (!unlockedSet.has(p.id)) return false;
        const kw = saFilterSearch.toLowerCase();
        if (![p.name, p.alias, p.raceName, p.role].some(v => (v || "").toLowerCase().includes(kw))) return false;
      }
      return true;
    });

    const infoLine = document.getElementById("saVersionSummary");
    if (infoLine && curStatus) {
      infoLine.textContent = curStatus.isOpen
        ? `${curStatus.name}：${curStatus.unlockedCount} / ${curStatus.total} 只 · ${curStatus.desc}`
        : `${curStatus.name}（未解封）：在 ${curStatus.prevName} 再捕捉 ${curStatus.prevMissing} 只即可开启`;
    }

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="study-empty-box"><div class="study-empty-title">当前筛选下暂无宠物</div><div class="study-empty-sub">试试切回「全部」或清空搜索条件。</div></div>`;
      return;
    }

    grid.innerHTML = filtered.map(p => {
      const unlocked = unlockedSet.has(p.id);
      const orderTag = `#${String(p.order).padStart(3, "0")}`;
      if (unlocked) {
        return `
          <button type="button" class="sgs-general-card sgs-general-card-unlocked" data-sa-pet-id="${escapeHtml(p.id)}">
            ${buildSaSpriteSlotHtml(p, "sa-sprite-xs")}
            <div class="sgs-card-body">
              <div class="sgs-card-top">
                <span class="sgs-order-tag">${orderTag}</span>
                <span class="sgs-order-tag">${escapeHtml(p.raceName)}</span>
              </div>
              <div class="sgs-card-name">${escapeHtml(p.name)}${p.alias ? ` · ${escapeHtml(p.alias)}` : ""}</div>
              <div class="sgs-card-sub">成长 ${escapeHtml(formatRange(p.growth && p.growth.total, 2))}</div>
              ${buildSaElementBarHtml(p.elements)}
            </div>
          </button>`;
      }
      return `
        <button type="button" class="sgs-general-card locked" data-sa-pet-id="${escapeHtml(p.id)}">
          <div class="sgs-card-top">
            <span class="sgs-order-tag">${orderTag} · 待捕捉</span>
          </div>
          <div class="sgs-card-name">${escapeHtml(p.raceName)}</div>
        </button>`;
    }).join("");

    hydrateSaSpriteSlots(grid, unlockedSet);
    grid.querySelectorAll("[data-sa-pet-id]").forEach(btn => {
      btn.addEventListener("click", () => {
        const pid = btn.getAttribute("data-sa-pet-id");
        if (!unlockedSet.has(pid)) return;
        activeSaPetDetailId = pid;
        renderStoneAgeAtlasContent();
      });
    });
  }

  function switchAtlasTab(tabName) {
    activeAtlasTab = tabName === "stoneage" ? "stoneage" : "sgs";
    document.getElementById("btnAtlasSgs")?.classList.toggle("active", activeAtlasTab === "sgs");
    document.getElementById("btnAtlasStoneAge")?.classList.toggle("active", activeAtlasTab === "stoneage");
    const sgsPane = document.getElementById("atlasSgsPane");
    const saPane = document.getElementById("atlasStoneAgePane");
    if (sgsPane) sgsPane.style.display = activeAtlasTab === "sgs" ? "block" : "none";
    if (saPane) saPane.style.display = activeAtlasTab === "stoneage" ? "block" : "none";
    updateGeneralsHeaderBadge();
    if (activeAtlasTab === "stoneage") renderStoneAgeAtlasContent();
    else renderGeneralsModalContent();
  }

  // ==================== 统一图册弹窗（Kimi 三国杀 / 爸爸 石器时代） ====================
  function openGeneralsModal(focusId = null, tab = "sgs") {
    const modal = document.getElementById("generalsModal");
    if (modal) modal.classList.add("active");
    if (tab === "stoneage") {
      if (focusId && appState.dadStoneAge && appState.dadStoneAge.unlockedIds.includes(focusId)) {
        activeSaPetDetailId = focusId;
      } else {
        activeSaPetDetailId = null;
      }
      switchAtlasTab("stoneage");
      return;
    }
    if (focusId && (appState.sgsProgress.unlockedIds || []).includes(focusId)) {
      activeGeneralDetailId = focusId;
    } else {
      activeGeneralDetailId = null;
    }
    switchAtlasTab("sgs");
  }

  function closeGeneralsModal() {
    const modal = document.getElementById("generalsModal");
    if (modal) modal.classList.remove("active");
  }

  function renderGeneralsModalContent() {
    const listView = document.getElementById("generalsListView");
    const detailView = document.getElementById("generalDetailView");
    const grid = document.getElementById("generalsGrid");
    if (!listView || !detailView || !grid) return;

    const unlockedSet = new Set(appState.sgsProgress.unlockedIds || []);

    if (activeGeneralDetailId && unlockedSet.has(activeGeneralDetailId)) {
      const g = sgsGenerals.find(item => item.id === activeGeneralDetailId);
      if (g) {
        listView.style.display = "none";
        detailView.style.display = "block";
        const skillsHtml = (g.skills || []).map(sk => `
          <div class="sgs-skill-item">
            <div class="sgs-skill-name">${escapeHtml(sk.name)}</div>
            <div class="sgs-skill-desc">${escapeHtml(sk.desc)}</div>
          </div>`).join("");
        const quotesHtml = (g.quotes || []).map(q => `<div>“${escapeHtml(q)}”</div>`).join("");
        const hasClient = Boolean(hooks.getClient());
        const hasImg = portraitStore.hasPortrait(g.id);
        detailView.innerHTML = `
          <button type="button" class="btn-secondary" id="btnCloseGeneralDetail">返回武将册</button>
          <div class="sgs-detail-card">
            <div class="sgs-detail-layout">
              <div class="sgs-detail-portrait-col">
                ${buildPortraitSlotHtml(g, "sgs-portrait-lg")}
                ${hasImg ? `<div class="sgs-upload-tip">点击整张武将卡可放大查看</div>` : ""}
                ${hasClient ? `
                  <label class="btn-secondary sgs-upload-label" for="sgsPortraitFileInput">
                    ${ICON_UPLOAD}
                    <span id="sgsUploadBtnText">${hasImg ? "更换立绘" : "上传立绘"}</span>
                  </label>
                  <input type="file" id="sgsPortraitFileInput" accept="image/*" style="display:none;" />
                  <div class="sgs-upload-tip">存至私有库 <code>${PORTRAITS_DIR}/${escapeHtml(g.id)}.jpg</code></div>
                ` : `<div class="sgs-upload-tip">授权私有库后可上传并同步立绘</div>`}
              </div>
              <div class="sgs-detail-info-col">
                <div class="sgs-reward-kicker-row">
                  ${getFactionChipHtml(g.faction)}
                  <span class="sgs-chip-meta">${escapeHtml(g.pack)}</span>
                  <span class="sgs-chip-meta">体力 ${g.hp}</span>
                  ${g.isGod ? `<span class="sgs-chip-meta">第 ${g.milestoneAt} 位里程碑</span>` : ""}
                </div>
                <div class="sgs-detail-title-row">
                  <h3 class="sgs-detail-name">${escapeHtml(g.name)}</h3>
                  <span class="sgs-detail-epithet">${escapeHtml(g.title)}</span>
                </div>
                <div class="sgs-skill-list">${skillsHtml}</div>
                ${quotesHtml ? `<div class="sgs-quote-box">${quotesHtml}</div>` : ""}
                ${g.history ? `<div class="sgs-history-box"><strong>历史典故：</strong>${escapeHtml(g.history)}</div>` : ""}
              </div>
            </div>
          </div>`;
        hydratePortraitSlots(detailView, unlockedSet);
        const fileInput = document.getElementById("sgsPortraitFileInput");
        if (fileInput) {
          fileInput.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const txtEl = document.getElementById("sgsUploadBtnText");
            if (txtEl) txtEl.textContent = "压缩上传中...";
            fileInput.disabled = true;
            try {
              await portraitStore.uploadPortrait(g.id, file);
              hooks.showToast(`已上传「${g.name}」立绘至私有仓库`, "success", 2400);
              renderGeneralsModalContent();
              renderSanguoshaSlots();
            } catch (err) {
              hooks.showToast((err && err.message) || "上传失败，请重试", "error", 3000);
              if (txtEl) txtEl.textContent = portraitStore.hasPortrait(g.id) ? "更换立绘" : "上传立绘";
            } finally {
              fileInput.disabled = false;
              fileInput.value = "";
            }
          });
        }
        const backBtn = document.getElementById("btnCloseGeneralDetail");
        if (backBtn) {
          backBtn.addEventListener("click", () => {
            activeGeneralDetailId = null;
            renderGeneralsModalContent();
          });
        }
        return;
      }
      activeGeneralDetailId = null;
    }

    detailView.style.display = "none";
    listView.style.display = "block";

    let list = sgsGenerals;
    if (activeGeneralsFaction === "已解锁") {
      list = sgsGenerals.filter(g => unlockedSet.has(g.id));
    } else if (activeGeneralsFaction !== "全部") {
      list = sgsGenerals.filter(g => g.faction === activeGeneralsFaction);
    }

    if (list.length === 0) {
      grid.innerHTML = `
        <div class="study-empty-box">
          <div class="study-empty-title">还没有解锁这里的武将</div>
          <div class="study-empty-sub">每天完成英语、数学、独角兽写作（写日记 + 3 选 2），就能翻牌解锁 1 位三国名将。</div>
        </div>`;
      return;
    }

    grid.innerHTML = list.map(g => {
      const unlocked = unlockedSet.has(g.id);
      const orderTag = g.isGod ? `里程碑 #${g.milestoneAt}` : `#${String(g.order).padStart(2, "0")}`;
      if (unlocked) {
        const skillNames = (g.skills || []).map(s => s.name).join(" · ");
        return `
          <button type="button" class="sgs-general-card sgs-general-card-unlocked" data-general-id="${escapeHtml(g.id)}">
            ${buildPortraitSlotHtml(g, "sgs-portrait-xs")}
            <div class="sgs-card-body">
              <div class="sgs-card-top">
                ${getFactionChipHtml(g.faction)}
                <span class="sgs-order-tag">${orderTag}</span>
              </div>
              <div class="sgs-card-name">${escapeHtml(g.name)}</div>
              <div class="sgs-card-sub">${escapeHtml(g.title)} · ${escapeHtml(skillNames)}</div>
            </div>
          </button>`;
      }
      return `
        <button type="button" class="sgs-general-card locked" data-general-id="${escapeHtml(g.id)}">
          <div class="sgs-card-top">
            ${getFactionChipHtml(g.faction)}
            <span class="sgs-order-tag">${orderTag} · 待解锁</span>
          </div>
          <div class="sgs-card-name">「${escapeHtml(g.title)}」</div>
          ${g.isGod ? `<div class="sgs-card-sub">累计解锁第 ${g.milestoneAt} 位时降临</div>` : ""}
        </button>`;
    }).join("");

    hydratePortraitSlots(grid, unlockedSet);

    grid.querySelectorAll("[data-general-id]").forEach(card => {
      card.addEventListener("click", () => {
        const id = card.getAttribute("data-general-id");
        if (!unlockedSet.has(id)) {
          hooks.showToast("完成英语、数学、独角兽写作（写日记 + 3 选 2）即可翻牌解锁", "default", 2200);
          return;
        }
        activeGeneralDetailId = id;
        renderGeneralsModalContent();
      });
    });
  }

  // ==================== 视图 1：今日共学 ====================
  function renderStudyTodayView() {
    ensureTodayPlan();
    const ds = appState.dailyStudy;
    const writingSet = getTodayWritingSet();
    const diaryDone = writingSet.has("写日记");
    const methodDone = writingSet.has("看方法");
    const sentencesDone = writingSet.has("写金句");
    const wechatDone = writingSet.has("看独角兽公众号");

    const diaryBtn = document.getElementById("btnStudyDiaryDone");
    if (diaryBtn) {
      diaryBtn.classList.toggle("checked", diaryDone);
      diaryBtn.innerHTML = diaryDone ? `${CHECK_SVG}<span>已写日记</span>` : "<span>标记已写日记</span>";
    }

    // 步骤 1：看方法
    const method = methods.find(m => m.id === ds.methodId) || methods[0];
    const mTitle = document.getElementById("studyTodayMethodTitle");
    const mMnem = document.getElementById("studyTodayMethodMnem");
    const mCat = document.getElementById("studyTodayMethodCat");
    const mBody = document.getElementById("studyTodayMethodBody");
    const mDoneBtn = document.getElementById("btnStudyMethodDone");

    if (method) {
      if (mTitle) mTitle.textContent = method.name || "核心方法";
      if (mMnem) mMnem.textContent = method.mnemonic || "";
      if (mCat) mCat.textContent = method.category || "写作方法";
      if (mBody) {
        const detailsHtml = (Array.isArray(method.details) ? method.details : []).map(d =>
          `<div><strong>${escapeHtml(d.term)}：</strong>${escapeHtml(d.text)}</div>`
        ).join("");
        const stepsHtml = (Array.isArray(method.steps) && method.steps.length > 0)
          ? `<ol class="study-method-steps">${method.steps.map(st => `<li>${escapeHtml(st)}</li>`).join("")}</ol>`
          : "";
        const exHtml = method.example ? `<div class="study-method-example">${escapeHtml(method.example)}</div>` : "";
        mBody.innerHTML = detailsHtml + stepsHtml + exHtml;
      }
    }
    if (mDoneBtn) {
      mDoneBtn.classList.toggle("checked", methodDone);
      mDoneBtn.innerHTML = methodDone ? `${CHECK_SVG}<span>已看方法</span>` : "<span>标记已看方法</span>";
    }

    // 步骤 2：写金句（2 句）
    const sentContainer = document.getElementById("studyTodaySentences");
    const sentDoneBtn = document.getElementById("btnStudyCopyDone");
    const sentIds = (ds.sentenceIds || []).slice(0, 2);
    const allMap = new Map(getAllSentences().map(s => [s.id, s]));

    if (sentContainer) {
      sentContainer.innerHTML = sentIds.map((sid, idx) => {
        const item = allMap.get(sid);
        if (!item) return "";
        const isDone = (ds.sentenceDoneIds || []).includes(sid) || sentencesDone;
        const textHtml = buildMaskedSentenceHtml(item.sentence, item.mask_words, todayMaskEnabled);
        return `
          <article class="study-sentence-item${isDone ? " done" : ""}">
            <div class="study-sentence-top">
              <div class="study-tag-row">
                <span class="sgs-chip-meta">${escapeHtml(getSceneLabel(item.scene))}</span>
                <span class="sgs-chip-meta">${escapeHtml(item.grade_level || "通用百搭")}</span>
              </div>
              <button type="button" class="study-text-btn" data-swap-sent="${idx}">换一句</button>
            </div>
            <div class="study-sentence-text">${textHtml}</div>
            <div class="study-sentence-tip">点拨：${escapeHtml(item.teacher_comment || item.how_to_use || "留意句中的画面及动词细节。")}</div>
            <div class="study-sentence-foot">
              <button type="button" class="btn-secondary study-sm-btn${(ds.sentenceDoneIds || []).includes(sid) ? " active-green" : ""}" data-toggle-sent="${escapeHtml(sid)}">
                ${(ds.sentenceDoneIds || []).includes(sid) ? `${CHECK_SVG}<span>本句已抄背</span>` : "<span>标记本句已抄背</span>"}
              </button>
            </div>
          </article>`;
      }).join("");
      bindMaskRevealEvents(sentContainer);
      sentContainer.querySelectorAll("[data-swap-sent]").forEach(btn => {
        btn.addEventListener("click", () => {
          const slotIdx = Number(btn.getAttribute("data-swap-sent"));
          const currentIds = [...(appState.dailyStudy.sentenceIds || [])];
          const oldId = currentIds[slotIdx];
          const next = pickSentenceCandidates(1, currentIds);
          if (next.length === 0) return;
          currentIds[slotIdx] = next[0];
          appState.dailyStudy.sentenceIds = currentIds;
          appState.dailyStudy.sentenceDoneIds = (appState.dailyStudy.sentenceDoneIds || []).filter(id => id !== oldId);
          saveLocalState();
          renderStudyTodayView();
          playTone(540, 0.08, "sine", 0.035);
        });
      });
      sentContainer.querySelectorAll("[data-toggle-sent]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const sid = btn.getAttribute("data-toggle-sent");
          const doneSet = new Set(appState.dailyStudy.sentenceDoneIds || []);
          const willDone = !doneSet.has(sid);
          if (willDone) {
            doneSet.add(sid);
            if (!appState.sentenceStatus[sid]) appState.sentenceStatus[sid] = {};
            appState.sentenceStatus[sid].memorized = true;
            appState.sentenceStatus[sid].needPractice = false;
            playGentleChime();
          } else {
            doneSet.delete(sid);
          }
          appState.dailyStudy.sentenceDoneIds = Array.from(doneSet);
          saveLocalState();
          const allDoneNow = (appState.dailyStudy.sentenceIds || []).slice(0, 2).every(id => doneSet.has(id));
          if (allDoneNow && !getTodayWritingSet().has("写金句")) {
            await hooks.setTodayWritingItem("写金句", true);
            hooks.showToast("2 句好句完成，已自动同步勾选「写金句」", "success", 2400);
          } else if (!allDoneNow && getTodayWritingSet().has("写金句") && !willDone) {
            await hooks.setTodayWritingItem("写金句", false);
          }
          renderStudyTodayView();
          renderSentencePocket();
        });
      });
    }

    if (sentDoneBtn) {
      sentDoneBtn.classList.toggle("checked", sentencesDone);
      sentDoneBtn.innerHTML = sentencesDone ? `${CHECK_SVG}<span>已写金句</span>` : "<span>直接勾选写金句</span>";
    }

    // 步骤 3：看独角兽公众号 + 观察灵感
    const promptEl = document.getElementById("studyTodayPromptText");
    if (promptEl) promptEl.textContent = ds.promptText || "今天在身边发现一件最小但最有趣的事是什么？";
    const wechatBtn = document.getElementById("btnStudyWechatDone");
    if (wechatBtn) {
      wechatBtn.classList.toggle("checked", wechatDone);
      wechatBtn.innerHTML = wechatDone ? `${CHECK_SVG}<span>已看公众号</span>` : "<span>标记已看公众号</span>";
    }

    // 同步胶囊
    const wp = getKWritingProgress(hooks.getTodayRecord() || {});
    const progressEl = document.getElementById("studyTodayProgressPill");
    if (progressEl) {
      progressEl.textContent = wp.isDone
        ? `写作已达标（${wp.totalDone}/4）`
        : (wp.hasDiary
          ? `日记已写 · 进阶 ${wp.electiveCount}/${wp.electiveRequired}`
          : (wp.electiveCount >= wp.electiveRequired
            ? "差写日记"
            : `差日记 · 进阶 ${wp.electiveCount}/${wp.electiveRequired}`));
      progressEl.classList.toggle("all-done", wp.isDone);
    }

    renderSanguoshaSlots();
  }

  // ==================== 视图 2：心法好句库 ====================
  function renderMethodsList() {
    const grid = document.getElementById("studyMethodsGrid");
    const detail = document.getElementById("studyMethodDetail");
    const filterRow = document.getElementById("studyMethodFilterRow");
    if (!grid) return;

    if (activeMethodDetailId && detail) {
      const m = methods.find(item => item.id === activeMethodDetailId);
      if (m) {
        if (filterRow) filterRow.style.display = "none";
        grid.style.display = "none";
        detail.style.display = "block";
        const detailsHtml = (Array.isArray(m.details) ? m.details : []).map(d =>
          `<div><strong>${escapeHtml(d.term)}：</strong>${escapeHtml(d.text)}</div>`
        ).join("");
        const stepsHtml = (Array.isArray(m.steps) && m.steps.length > 0)
          ? `<div class="study-subhead">实操步骤</div><ol class="study-method-steps">${m.steps.map(st => `<li>${escapeHtml(st)}</li>`).join("")}</ol>`
          : "";
        const exHtml = m.example ? `<div class="study-subhead">课堂范例</div><div class="study-method-example">${escapeHtml(m.example)}</div>` : "";
        detail.innerHTML = `
          <button type="button" class="btn-secondary" id="btnBackMethods">返回心法目录</button>
          <div class="study-card study-detail-card">
            <div class="study-tag-row">
              <span class="sgs-chip-meta">${escapeHtml(m.category)}</span>
              ${m.tag ? `<span class="sgs-chip-meta">${escapeHtml(m.tag)}</span>` : ""}
              ${m.source ? `<span class="sgs-chip-meta">${escapeHtml(m.source)}</span>` : ""}
            </div>
            <h3 class="study-detail-title">${escapeHtml(m.name)}</h3>
            <div class="study-mnemonic-box">${escapeHtml(m.mnemonic)}</div>
            <div class="study-method-body">${detailsHtml}</div>
            ${stepsHtml}
            ${exHtml}
            <div class="study-action-row">
              <button type="button" class="btn-primary" id="btnMarkMethodSeen">标记已看并同步今日打卡</button>
            </div>
          </div>`;
        document.getElementById("btnBackMethods")?.addEventListener("click", () => {
          activeMethodDetailId = null;
          renderMethodsList();
        });
        document.getElementById("btnMarkMethodSeen")?.addEventListener("click", async () => {
          const set = new Set(appState.dailyStudy.reviewedMethodIds || []);
          set.add(m.id);
          appState.dailyStudy.reviewedMethodIds = Array.from(set);
          appState.dailyStudy.methodDone = true;
          saveLocalState();
          await hooks.setTodayWritingItem("看方法", true);
          playGentleChime();
          hooks.showToast("已记入温习并同步勾选「看方法」", "success", 2200);
          renderMethodsList();
          renderStudyTodayView();
        });
        return;
      }
      activeMethodDetailId = null;
    }

    if (filterRow) filterRow.style.display = "flex";
    if (detail) detail.style.display = "none";
    grid.style.display = "flex";

    const filtered = methodCategoryFilter === "全部"
      ? methods
      : methods.filter(m => m.category === methodCategoryFilter);

    grid.innerHTML = filtered.map((m, idx) => {
      const reviewed = (appState.dailyStudy.reviewedMethodIds || []).includes(m.id);
      return `
        <button type="button" class="study-dir-row" data-method-id="${escapeHtml(m.id)}">
          <div class="study-dir-left">
            <span class="study-dir-num">${idx + 1}</span>
            <div>
              <div class="study-dir-head">
                <span class="study-dir-title">${escapeHtml(m.name)}</span>
                <span class="sgs-chip-meta">${escapeHtml(m.category)}</span>
                ${reviewed ? '<span class="sgs-chip-meta sgs-chip-success">已看</span>' : ""}
              </div>
              <div class="study-dir-mnem">${escapeHtml(m.mnemonic)}</div>
            </div>
          </div>
          ${ICON_CHEVRON_RIGHT}
        </button>`;
    }).join("");

    grid.querySelectorAll("[data-method-id]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeMethodDetailId = btn.getAttribute("data-method-id");
        renderMethodsList();
      });
    });
  }

  function renderSentencePocket() {
    const container = document.getElementById("studySentenceGrid");
    const countEl = document.getElementById("studySentenceCount");
    if (!container) return;

    const all = getAllSentences();
    const filtered = all.filter(item => {
      const st = appState.sentenceStatus[item.id] || {};
      if (sentenceFilter.scene === "FAV") {
        if (!st.favorite) return false;
      } else if (sentenceFilter.scene === "CUSTOM") {
        if (!item.isCustom) return false;
      } else if (sentenceFilter.scene !== "全部") {
        if (item.scene !== sentenceFilter.scene) return false;
      }
      if (sentenceFilter.grade !== "全部年级" && item.grade_level !== sentenceFilter.grade) return false;
      if (sentenceFilter.unmasteredOnly && st.memorized) return false;
      if (sentenceFilter.search) {
        const kw = sentenceFilter.search.toLowerCase();
        const hit = [item.sentence, item.title, item.teacher_comment, item.how_to_use, item.source]
          .some(v => (v || "").toLowerCase().includes(kw));
        if (!hit) return false;
      }
      return true;
    });

    const priority = (item) => {
      const st = appState.sentenceStatus[item.id] || {};
      if (st.needPractice) return 0;
      if (!st.memorized) return 1;
      return 2;
    };
    filtered.sort((a, b) => priority(a) - priority(b));
    if (countEl) countEl.textContent = `共 ${filtered.length} 条好句`;

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="study-empty-box">
          <div class="study-empty-title">没有找到符合条件的好句</div>
          <div class="study-empty-sub">试试清空搜索词、关闭“仅看未背牢”，或点击“收录好句”添加摘抄。</div>
        </div>`;
      return;
    }

    container.innerHTML = filtered.map(item => {
      const st = appState.sentenceStatus[item.id] || {};
      const isFav = Boolean(st.favorite);
      const isMem = Boolean(st.memorized);
      const needP = Boolean(st.needPractice);
      const sid = escapeHtml(item.id);
      return `
        <article class="study-sentence-card${isMem ? " mastered" : ""}" data-sid="${sid}">
          <div class="study-sentence-top">
            <div class="study-tag-row">
              <span class="sgs-chip-meta">${escapeHtml(getSceneLabel(item.scene))}</span>
              <span class="sgs-chip-meta">${escapeHtml(item.grade_level || "通用百搭")}</span>
              ${isMem ? '<span class="sgs-chip-meta sgs-chip-success">已背牢</span>' : ""}
            </div>
            <div class="study-tag-row">
              ${item.isCustom ? `<button type="button" class="study-danger-link" data-del-sent="${sid}">删除</button>` : ""}
              <button type="button" class="study-star-btn${isFav ? " active" : ""}" data-fav-sent="${sid}" aria-label="收藏好句">${isFav ? ICON_STAR_FILLED : ICON_STAR_EMPTY}</button>
            </div>
          </div>
          <div class="study-sentence-text">${buildMaskedSentenceHtml(item.sentence, item.mask_words, sentenceFilter.maskMode)}</div>
          <div class="study-sentence-tip"><strong>老师点拨：</strong>${escapeHtml(item.teacher_comment || "精妙生动的好句。")}</div>
          <div class="study-sentence-tip"><strong>仿写思路：</strong>${escapeHtml(item.how_to_use || "适时套用于相应作文场景。")}</div>
          <div class="study-action-row">
            <button type="button" class="btn-secondary study-sm-btn${needP ? " active-amber" : ""}" data-prac-sent="${sid}">${needP ? "再练练（已置顶）" : "再练练"}</button>
            <button type="button" class="btn-primary study-sm-btn${isMem ? " active-green" : ""}" data-mem-sent="${sid}">${isMem ? `${CHECK_SVG}<span>已背牢</span>` : "<span>标记已背牢</span>"}</button>
          </div>
        </article>`;
    }).join("");

    bindMaskRevealEvents(container);
    container.querySelectorAll("[data-fav-sent]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.getAttribute("data-fav-sent");
        if (!appState.sentenceStatus[sid]) appState.sentenceStatus[sid] = {};
        appState.sentenceStatus[sid].favorite = !appState.sentenceStatus[sid].favorite;
        saveLocalState();
        renderSentencePocket();
      });
    });
    container.querySelectorAll("[data-prac-sent]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.getAttribute("data-prac-sent");
        if (!appState.sentenceStatus[sid]) appState.sentenceStatus[sid] = {};
        appState.sentenceStatus[sid].needPractice = !appState.sentenceStatus[sid].needPractice;
        if (appState.sentenceStatus[sid].needPractice) appState.sentenceStatus[sid].memorized = false;
        saveLocalState();
        renderSentencePocket();
        renderStudyTodayView();
      });
    });
    container.querySelectorAll("[data-mem-sent]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.getAttribute("data-mem-sent");
        if (!appState.sentenceStatus[sid]) appState.sentenceStatus[sid] = {};
        const nextVal = !appState.sentenceStatus[sid].memorized;
        appState.sentenceStatus[sid].memorized = nextVal;
        if (nextVal) {
          appState.sentenceStatus[sid].needPractice = false;
          playGentleChime();
        }
        saveLocalState();
        renderSentencePocket();
        renderStudyTodayView();
      });
    });
    container.querySelectorAll("[data-del-sent]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.getAttribute("data-del-sent");
        if (!window.confirm("确定要删除这条个人摘录的好句吗？")) return;
        appState.customSentences = appState.customSentences.filter(s => s.id !== sid);
        delete appState.sentenceStatus[sid];
        saveLocalState();
        renderSentencePocket();
        renderStudyTodayView();
      });
    });
  }

  function renderFlipCard() {
    if (magicFlips.length === 0) return;
    const item = magicFlips[currentFlipIndex];
    const front = document.getElementById("studyFlipFront");
    const back = document.getElementById("studyFlipBack");
    const tip = document.getElementById("studyFlipTip");
    const counter = document.getElementById("studyFlipCounter");
    const inner = document.getElementById("studyFlipInner");
    if (front) front.textContent = item.dry;
    if (back) back.textContent = item.magic;
    if (tip) tip.textContent = item.tip;
    if (counter) counter.textContent = `${currentFlipIndex + 1} / ${magicFlips.length}`;
    if (inner) inner.classList.remove("flipped");
  }

  // ==================== 视图 3：日记成长台 ====================
  function renderExamTopics() {
    const pills = document.getElementById("studyExamTopicPills");
    const detail = document.getElementById("studyExamTopicDetail");
    if (!pills || examTopics.length === 0) return;
    pills.innerHTML = examTopics.map(t =>
      `<button type="button" class="filter-chip${t.id === selectedTopicId ? " active" : ""}" data-topic-id="${escapeHtml(t.id)}">${escapeHtml(t.title)}</button>`
    ).join("");
    pills.querySelectorAll("[data-topic-id]").forEach(btn => {
      btn.addEventListener("click", () => {
        selectedTopicId = btn.getAttribute("data-topic-id");
        renderExamTopics();
      });
    });
    const topic = examTopics.find(t => t.id === selectedTopicId);
    if (detail && topic) {
      detail.innerHTML = `
        <div class="study-tag-row">
          <strong>${escapeHtml(topic.title)}（${escapeHtml(topic.grade)}）</strong>
          <span class="sgs-chip-meta">推荐：${escapeHtml((topic.recommended_methods || []).join("、"))}</span>
        </div>
        <div class="study-sentence-tip"><strong>避坑提醒：</strong>${escapeHtml(topic.pitfall)}</div>
        <div class="study-sentence-tip"><strong>破题思路：</strong>${escapeHtml(topic.tip)}</div>`;
    }
  }

  function getOutlinePlainText() {
    if (currentBlockMode === "far-near-person") {
      const far = document.getElementById("studyInputFar")?.value.trim() || "窗外黑漆漆的一片，只有几颗星星在眨眼";
      const near = document.getElementById("studyInputNear")?.value.trim() || "书桌上的台灯亮着暖黄色的光";
      const person = document.getElementById("studyInputPerson")?.value.trim() || "我握着笔，脑海里浮现出今天好玩的一幕";
      return `${far}，${near}。${person}。`;
    }
    const p1 = document.getElementById("studyInputPunch1")?.value.trim() || "他快速放下沉甸甸的书包";
    const p2 = document.getElementById("studyInputPunch2")?.value.trim() || "大步流星跨到窗台前";
    const p3 = document.getElementById("studyInputPunch3")?.value.trim() || "猛地推开了紧闭了一整天的窗户！";
    return `${p1}，${p2}，${p3}`;
  }

  function updateBlockPreview() {
    const el = document.getElementById("studyBlockPreview");
    if (el) el.textContent = getOutlinePlainText();
  }

  function updateDiaryStats(text) {
    const el = document.getElementById("studyDiaryDraftStats");
    if (!el) return;
    const raw = text || "";
    const chars = raw.replace(/\s+/g, "").length;
    const paras = raw.split(/\n+/).map(s => s.trim()).filter(Boolean).length;
    el.textContent = `当前：${chars} 字 · ${paras} 段`;
  }

  function saveDraftLocal(text) {
    try { localStorage.setItem(STUDY_DIARY_DRAFT_KEY, text || ""); } catch (_) {}
  }

  function renderDiaryArchive() {
    const listEl = document.getElementById("studyDiaryArchiveList");
    const countEl = document.getElementById("studyDiaryArchiveCount");
    const entries = Array.isArray(appState.diaryEntries) ? appState.diaryEntries : [];
    if (countEl) countEl.textContent = `共 ${entries.length} 篇`;
    if (!listEl) return;

    if (entries.length === 0) {
      listEl.innerHTML = `
        <div class="study-empty-box">
          <div class="study-empty-title">还没有存档的日记</div>
          <div class="study-empty-sub">日常写好的日记可随时贴到这里获取提示词点评并留档成长记录（不占用每日打卡名额）。</div>
        </div>`;
      return;
    }

    listEl.innerHTML = entries.map(entry => {
      const sid = escapeHtml(entry.id);
      const displayBody = entry.revisedText || entry.originalText || "";
      const len = displayBody.replace(/\s+/g, "").length;
      let statusLabel = "初稿留档";
      let statusCls = "";
      if (entry.revisedText && entry.reviewFeedback) { statusLabel = "已改稿复评"; statusCls = "sgs-chip-success"; }
      else if (entry.revisedText) { statusLabel = "已改稿"; }
      else if (entry.feedback) { statusLabel = "已点评"; }
      return `
        <article class="study-archive-card">
          <div class="study-sentence-top">
            <div>
              <div class="study-archive-title">${escapeHtml(entry.title)}</div>
              <div class="study-archive-meta">${escapeHtml(entry.date)} · ${len} 字</div>
            </div>
            <span class="sgs-chip-meta ${statusCls}">${statusLabel}</span>
          </div>
          <div class="study-archive-snippet">${escapeHtml(displayBody)}</div>
          <div class="study-action-row">
            <button type="button" class="btn-secondary study-sm-btn" data-load-diary="${sid}">查看 / 改稿</button>
            <button type="button" class="study-danger-link" data-del-diary="${sid}">删除</button>
          </div>
        </article>`;
    }).join("");

    listEl.querySelectorAll("[data-load-diary]").forEach(btn => {
      btn.addEventListener("click", () => {
        const entry = appState.diaryEntries.find(e => e.id === btn.getAttribute("data-load-diary"));
        if (!entry) return;
        activeDiaryEntryId = entry.id;
        document.getElementById("studyDiaryTitle").value = entry.title || "";
        document.getElementById("studyDiaryDraft").value = entry.originalText || "";
        document.getElementById("studyDiaryFeedback").value = entry.feedback || "";
        document.getElementById("studyDiaryRevised").value = entry.revisedText || "";
        document.getElementById("studyDiaryReviewFeedback").value = entry.reviewFeedback || "";
        updateDiaryStats(entry.originalText || "");
        hooks.showToast(`已载入《${entry.title}》`, "default", 1600);
      });
    });

    listEl.querySelectorAll("[data-del-diary]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!window.confirm("确定要删除这篇日记存档吗？")) return;
        const id = btn.getAttribute("data-del-diary");
        appState.diaryEntries = appState.diaryEntries.filter(e => e.id !== id);
        if (activeDiaryEntryId === id) activeDiaryEntryId = null;
        saveLocalState();
        renderDiaryArchive();
      });
    });
  }

  // ==================== 字词本 & 36 题小测弹窗 ====================
  function renderWordbook() {
    const grid = document.getElementById("studyWordbookGrid");
    if (!grid) return;
    if (appState.wordbook.length === 0) {
      grid.innerHTML = `<div class="study-empty-box"><div class="study-empty-title">错字本还是空的</div><div class="study-empty-sub">平时写错的字随时记在这里反复巩固。</div></div>`;
      return;
    }
    grid.innerHTML = appState.wordbook.map(w => {
      const sid = escapeHtml(w.id);
      return `
        <div class="study-word-card${w.remembered ? " remembered" : ""}">
          <div class="study-word-head">
            <div class="study-char-box">${escapeHtml((w.correctWord || "字")[0])}</div>
            <div>
              <div class="study-word-wrong">误写：${escapeHtml(w.wrongWord)}</div>
              <div class="study-word-correct">正字：${escapeHtml(w.correctWord)}</div>
            </div>
          </div>
          <div class="study-sentence-tip">要点：${escapeHtml(w.note || "注意字形结构。")}</div>
          <div class="study-action-row">
            <button type="button" class="btn-secondary study-sm-btn" data-toggle-word="${sid}">${w.remembered ? "已掌握" : "标记掌握"}</button>
            <button type="button" class="study-danger-link" data-del-word="${sid}">移除</button>
          </div>
        </div>`;
    }).join("");

    grid.querySelectorAll("[data-toggle-word]").forEach(btn => {
      btn.addEventListener("click", () => {
        const item = appState.wordbook.find(w => w.id === btn.getAttribute("data-toggle-word"));
        if (!item) return;
        item.remembered = !item.remembered;
        if (item.remembered) playGentleChime();
        saveLocalState();
        renderWordbook();
      });
    });
    grid.querySelectorAll("[data-del-word]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-del-word");
        appState.wordbook = appState.wordbook.filter(w => w.id !== id);
        saveLocalState();
        renderWordbook();
      });
    });
  }

  function startQuizRound() {
    let pool = quizzes;
    if (quizFilterType !== "全部混合") {
      pool = quizzes.filter(q => q.type === quizFilterType);
    }
    currentQuizRound = [...pool].sort(() => 0.5 - Math.random()).slice(0, 5);
    currentQuizIndex = 0;
    currentRoundScore = 0;
    renderCurrentQuiz();
  }

  function renderCurrentQuiz() {
    const play = document.getElementById("studyQuizPlayArea");
    const summary = document.getElementById("studyQuizSummaryArea");
    if (!play || !summary) return;
    if (currentQuizIndex >= currentQuizRound.length) {
      play.style.display = "none";
      summary.style.display = "block";
      const sc = document.getElementById("studyQuizRoundScore");
      if (sc) sc.textContent = `本轮答对 ${currentRoundScore} / ${currentQuizRound.length} 题`;
      return;
    }
    play.style.display = "block";
    summary.style.display = "none";
    const q = currentQuizRound[currentQuizIndex];
    const bar = document.getElementById("studyQuizProgressFill");
    const step = document.getElementById("studyQuizStepLabel");
    const qText = document.getElementById("studyQuizQuestion");
    const opts = document.getElementById("studyQuizOptions");
    const exp = document.getElementById("studyQuizExplain");
    const nextBtn = document.getElementById("btnQuizNext");

    if (bar) bar.style.width = `${((currentQuizIndex + 1) / currentQuizRound.length) * 100}%`;
    if (step) step.textContent = `第 ${currentQuizIndex + 1} / ${currentQuizRound.length} 题 · ${q.type}`;
    if (qText) qText.textContent = q.q;
    if (exp) exp.style.display = "none";
    if (nextBtn) nextBtn.style.display = "none";
    if (opts) {
      opts.innerHTML = (q.options || []).map((opt, idx) =>
        `<button type="button" class="study-quiz-opt" data-opt-idx="${idx}">${escapeHtml(opt)}</button>`
      ).join("");
      opts.querySelectorAll("[data-opt-idx]").forEach(btn => {
        btn.addEventListener("click", () => {
          const picked = Number(btn.getAttribute("data-opt-idx"));
          opts.querySelectorAll(".study-quiz-opt").forEach((b, i) => {
            b.disabled = true;
            if (i === q.answer) b.classList.add("correct");
            else if (i === picked) b.classList.add("wrong");
          });
          if (picked === q.answer) {
            currentRoundScore += 1;
            playGentleChime();
          } else {
            playTone(300, 0.14, "triangle", 0.04);
          }
          if (exp) {
            exp.innerHTML = `<strong>${picked === q.answer ? "答对了。" : "再记一下。"}</strong> ${escapeHtml(q.explain || "")}`;
            exp.style.display = "block";
          }
          if (nextBtn) {
            nextBtn.style.display = "inline-flex";
            nextBtn.textContent = currentQuizIndex === currentQuizRound.length - 1 ? "查看成绩" : "下一题";
          }
        });
      });
    }
  }

  function refreshAllViews() {
    renderStudyTodayView();
    renderMethodsList();
    renderSentencePocket();
    renderFlipCard();
    renderExamTopics();
    updateBlockPreview();
    renderDiaryArchive();
    renderWordbook();
    updateSoundToggleIcon();
    updateStudySyncBadge();
    updateGeneralsHeaderBadge();
    renderStoneAgeSlot();
    const gModal = document.getElementById("generalsModal");
    if (gModal && gModal.classList.contains("active")) {
      if (activeAtlasTab === "stoneage") renderStoneAgeAtlasContent();
      else renderGeneralsModalContent();
    }
  }

  function bindStaticEvents() {
    // 书房子视图切换
    document.querySelectorAll("[data-study-sub]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeStudySub = btn.getAttribute("data-study-sub");
        document.querySelectorAll("[data-study-sub]").forEach(b => b.classList.toggle("active", b === btn));
        document.getElementById("studyPaneToday").style.display = activeStudySub === "today" ? "block" : "none";
        document.getElementById("studyPaneLibrary").style.display = activeStudySub === "library" ? "block" : "none";
        document.getElementById("studyPaneDiary").style.display = activeStudySub === "diary" ? "block" : "none";
      });
    });

    // 心法好句库二级切换
    document.querySelectorAll("[data-lib-sub]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeLibSub = btn.getAttribute("data-lib-sub");
        document.querySelectorAll("[data-lib-sub]").forEach(b => b.classList.toggle("active", b === btn));
        document.getElementById("studyLibMethods").style.display = activeLibSub === "methods" ? "block" : "none";
        document.getElementById("studyLibSentences").style.display = activeLibSub === "sentences" ? "block" : "none";
        document.getElementById("studyLibFlips").style.display = activeLibSub === "flips" ? "block" : "none";
      });
    });

    // 顶部工具按钮与双图册切换
    document.getElementById("btnOpenGenerals")?.addEventListener("click", () => openGeneralsModal(null, activeAtlasTab));
    document.getElementById("btnAtlasSgs")?.addEventListener("click", () => switchAtlasTab("sgs"));
    document.getElementById("btnAtlasStoneAge")?.addEventListener("click", () => switchAtlasTab("stoneage"));
    document.getElementById("saRaceFilter")?.addEventListener("change", (e) => {
      saFilterRace = e.target.value;
      renderStoneAgeAtlasContent();
    });
    document.getElementById("saOwnedOnlyBtn")?.addEventListener("click", (e) => {
      saFilterOwnedOnly = !saFilterOwnedOnly;
      e.currentTarget.classList.toggle("active", saFilterOwnedOnly);
      renderStoneAgeAtlasContent();
    });
    document.getElementById("saSearchInput")?.addEventListener("input", (e) => {
      saFilterSearch = e.target.value.trim();
      renderStoneAgeAtlasContent();
    });
    document.getElementById("btnCloseGenerals")?.addEventListener("click", closeGeneralsModal);
    document.getElementById("btnCloseCardZoom")?.addEventListener("click", closeCardZoomModal);
    document.getElementById("cardZoomModal")?.addEventListener("click", (e) => {
      if (e.target.id === "cardZoomModal") closeCardZoomModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeCardZoomModal();
    });
    document.getElementById("generalsModal")?.addEventListener("click", (e) => {
      if (e.target.id === "generalsModal") closeGeneralsModal();
    });
    document.querySelectorAll("#generalsFactionFilters .filter-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        activeGeneralsFaction = btn.getAttribute("data-faction");
        activeGeneralDetailId = null;
        document.querySelectorAll("#generalsFactionFilters .filter-chip").forEach(b => b.classList.toggle("active", b === btn));
        renderGeneralsModalContent();
      });
    });

    document.getElementById("btnOpenWordQuiz")?.addEventListener("click", () => {
      document.getElementById("wordquizModal")?.classList.add("active");
      renderWordbook();
    });
    document.getElementById("btnCloseWordQuiz")?.addEventListener("click", () => {
      document.getElementById("wordquizModal")?.classList.remove("active");
    });
    document.getElementById("wordquizModal")?.addEventListener("click", (e) => {
      if (e.target.id === "wordquizModal") document.getElementById("wordquizModal").classList.remove("active");
    });
    document.querySelectorAll("[data-wq-sub]").forEach(btn => {
      btn.addEventListener("click", () => {
        const sub = btn.getAttribute("data-wq-sub");
        document.querySelectorAll("[data-wq-sub]").forEach(b => b.classList.toggle("active", b === btn));
        document.getElementById("studyWqWordbook").style.display = sub === "wordbook" ? "block" : "none";
        document.getElementById("studyWqQuiz").style.display = sub === "quiz" ? "block" : "none";
        if (sub === "quiz" && currentQuizRound.length === 0) startQuizRound();
      });
    });

    document.getElementById("btnStudySoundToggle")?.addEventListener("click", () => {
      appState.soundMuted = !appState.soundMuted;
      saveLocalState();
      updateSoundToggleIcon();
      hooks.showToast(appState.soundMuted ? "已开启静音" : "已开启提示音", "default", 1400);
    });

    document.getElementById("btnStudySyncNow")?.addEventListener("click", () => {
      if (!hooks.getClient()) {
        hooks.showToast("前往「授权设置」填写 Token 后即可云端同步", "default", 2400);
        hooks.navigateToTab("settings");
        return;
      }
      syncFromCloud({ silent: false });
    });

    document.getElementById("btnStudyTipToSettings")?.addEventListener("click", () => hooks.navigateToTab("settings"));

    // 今日共学按钮
    document.getElementById("btnStudySwapMethod")?.addEventListener("click", () => {
      if (methods.length <= 1) return;
      const idx = methods.findIndex(m => m.id === appState.dailyStudy.methodId);
      appState.dailyStudy.methodId = methods[(idx + 1) % methods.length].id;
      saveLocalState();
      renderStudyTodayView();
    });

    document.getElementById("btnStudyDiaryDone")?.addEventListener("click", async () => {
      const nextVal = !getTodayWritingSet().has("写日记");
      if (nextVal) playGentleChime();
      await hooks.setTodayWritingItem("写日记", nextVal);
      renderStudyTodayView();
    });

    document.getElementById("btnStudyMethodDone")?.addEventListener("click", async () => {
      const nextVal = !getTodayWritingSet().has("看方法");
      if (nextVal && appState.dailyStudy.methodId) {
        const set = new Set(appState.dailyStudy.reviewedMethodIds || []);
        set.add(appState.dailyStudy.methodId);
        appState.dailyStudy.reviewedMethodIds = Array.from(set);
        playGentleChime();
      }
      appState.dailyStudy.methodDone = nextVal;
      saveLocalState();
      await hooks.setTodayWritingItem("看方法", nextVal);
      renderStudyTodayView();
      renderMethodsList();
    });

    document.getElementById("btnStudyToggleMask")?.addEventListener("click", (e) => {
      todayMaskEnabled = !todayMaskEnabled;
      e.currentTarget.classList.toggle("active", todayMaskEnabled);
      e.currentTarget.textContent = todayMaskEnabled ? "关闭挖空" : "挖空背诵";
      renderStudyTodayView();
    });

    document.getElementById("btnStudyCopyDone")?.addEventListener("click", async () => {
      const nextVal = !getTodayWritingSet().has("写金句");
      if (nextVal) playGentleChime();
      await hooks.setTodayWritingItem("写金句", nextVal);
      renderStudyTodayView();
    });

    document.getElementById("btnStudyRefreshPrompt")?.addEventListener("click", () => {
      if (gachaPrompts.length === 0) return;
      const others = gachaPrompts.filter(p => p !== appState.dailyStudy.promptText);
      const pool = others.length > 0 ? others : gachaPrompts;
      appState.dailyStudy.promptText = pool[Math.floor(Math.random() * pool.length)];
      saveLocalState();
      renderStudyTodayView();
    });

    document.getElementById("btnStudyWechatDone")?.addEventListener("click", async () => {
      const nextVal = !getTodayWritingSet().has("看独角兽公众号");
      if (nextVal) playGentleChime();
      await hooks.setTodayWritingItem("看独角兽公众号", nextVal);
      renderStudyTodayView();
    });

    document.getElementById("btnStudyJumpDiary")?.addEventListener("click", () => {
      const btn = document.querySelector('[data-study-sub="diary"]');
      if (btn) btn.click();
    });

    // 心法分类筛选
    document.querySelectorAll("#studyMethodFilterRow .filter-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        methodCategoryFilter = btn.getAttribute("data-mcat");
        document.querySelectorAll("#studyMethodFilterRow .filter-chip").forEach(b => b.classList.toggle("active", b === btn));
        renderMethodsList();
      });
    });

    // 好句筛选与收录弹窗
    document.getElementById("studySentenceSearch")?.addEventListener("input", (e) => {
      sentenceFilter.search = e.target.value.trim();
      renderSentencePocket();
    });
    document.getElementById("studySentenceScene")?.addEventListener("change", (e) => {
      sentenceFilter.scene = e.target.value;
      renderSentencePocket();
    });
    document.getElementById("studySentenceGrade")?.addEventListener("change", (e) => {
      sentenceFilter.grade = e.target.value;
      renderSentencePocket();
    });
    document.getElementById("btnLibMaskToggle")?.addEventListener("click", (e) => {
      sentenceFilter.maskMode = !sentenceFilter.maskMode;
      e.currentTarget.classList.toggle("active", sentenceFilter.maskMode);
      renderSentencePocket();
    });
    document.getElementById("btnLibUnmasteredToggle")?.addEventListener("click", (e) => {
      sentenceFilter.unmasteredOnly = !sentenceFilter.unmasteredOnly;
      e.currentTarget.classList.toggle("active", sentenceFilter.unmasteredOnly);
      renderSentencePocket();
    });

    document.getElementById("btnOpenAddSentence")?.addEventListener("click", () => {
      document.getElementById("addSentenceModal")?.classList.add("active");
    });
    document.getElementById("btnCloseAddSentence")?.addEventListener("click", () => {
      document.getElementById("addSentenceModal")?.classList.remove("active");
    });
    document.getElementById("addSentenceModal")?.addEventListener("click", (e) => {
      if (e.target.id === "addSentenceModal") document.getElementById("addSentenceModal").classList.remove("active");
    });
    document.getElementById("btnSubmitCustomSentence")?.addEventListener("click", () => {
      const sentence = document.getElementById("custSentenceText")?.value.trim() || "";
      const title = document.getElementById("custSentenceTitle")?.value.trim() || "随手摘录";
      const scene = document.getElementById("custSentenceScene")?.value || "写心情情绪";
      const grade = document.getElementById("custSentenceGrade")?.value || "通用百搭";
      const mask = document.getElementById("custSentenceMask")?.value.trim() || "";
      const comment = document.getElementById("custSentenceComment")?.value.trim() || "读书随笔摘录。";
      if (!sentence) {
        hooks.showToast("请先填写好句正文", "warn", 2000);
        return;
      }
      appState.customSentences.unshift({
        id: `custom_${Date.now()}`,
        scene,
        sub_tag: "自选摘录",
        title,
        sentence,
        mask_words: mask ? mask.split(/[,，、\s]+/).filter(Boolean) : [],
        teacher_comment: comment,
        how_to_use: "适时套用于习作构思。",
        source: "个人摘抄",
        grade_level: grade,
        isCustom: true
      });
      saveLocalState();
      ["custSentenceTitle", "custSentenceText", "custSentenceMask", "custSentenceComment"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      document.getElementById("addSentenceModal")?.classList.remove("active");
      renderSentencePocket();
      hooks.showToast("已收录到好句库", "success", 1800);
    });

    // 翻翻卡
    document.getElementById("studyFlipCard")?.addEventListener("click", () => {
      document.getElementById("studyFlipInner")?.classList.toggle("flipped");
      playTone(520, 0.08, "sine", 0.03);
    });
    document.getElementById("btnFlipPrev")?.addEventListener("click", () => {
      if (magicFlips.length === 0) return;
      currentFlipIndex = (currentFlipIndex - 1 + magicFlips.length) % magicFlips.length;
      renderFlipCard();
    });
    document.getElementById("btnFlipNext")?.addEventListener("click", () => {
      if (magicFlips.length === 0) return;
      currentFlipIndex = (currentFlipIndex + 1) % magicFlips.length;
      renderFlipCard();
    });

    // 日记成长台
    const draftEl = document.getElementById("studyDiaryDraft");
    const titleEl = document.getElementById("studyDiaryTitle");
    if (titleEl && !titleEl.value) titleEl.value = `${getTodayLocalDate()} 晚间日记`;
    try {
      const savedDraft = localStorage.getItem(STUDY_DIARY_DRAFT_KEY);
      if (savedDraft && draftEl && !draftEl.value) draftEl.value = savedDraft;
    } catch (_) {}
    updateDiaryStats(draftEl ? draftEl.value : "");

    draftEl?.addEventListener("input", (e) => {
      updateDiaryStats(e.target.value);
      saveDraftLocal(e.target.value);
    });

    document.querySelectorAll("[data-block-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        currentBlockMode = btn.getAttribute("data-block-mode");
        document.querySelectorAll("[data-block-mode]").forEach(b => b.classList.toggle("active", b === btn));
        document.getElementById("studyBlockFarNear").style.display = currentBlockMode === "far-near-person" ? "grid" : "none";
        document.getElementById("studyBlockPunch").style.display = currentBlockMode === "three-punch" ? "grid" : "none";
        updateBlockPreview();
      });
    });

    ["studyInputFar", "studyInputNear", "studyInputPerson", "studyInputPunch1", "studyInputPunch2", "studyInputPunch3"].forEach(id => {
      document.getElementById(id)?.addEventListener("input", updateBlockPreview);
    });

    document.getElementById("btnStudyCopyOutline")?.addEventListener("click", () => {
      copyTextWithFallback(getOutlinePlainText(), "提纲已复制");
    });
    document.getElementById("btnStudyApplyOutline")?.addEventListener("click", () => {
      if (!draftEl) return;
      const t = getOutlinePlainText();
      draftEl.value = draftEl.value.trim() ? `${draftEl.value.trim()}\n${t}` : t;
      updateDiaryStats(draftEl.value);
      saveDraftLocal(draftEl.value);
      hooks.showToast("已填入日记正文", "success", 1600);
    });

    document.getElementById("btnStudyDiaryLocalCheck")?.addEventListener("click", () => {
      const box = document.getElementById("studyDiaryClinicResult");
      const res = runLocalDiaryCheck(draftEl ? draftEl.value : "", goldenSentences);
      if (!res.ok) {
        hooks.showToast("请先写几句日记再体检（至少 6 个字）", "warn", 2200);
        return;
      }
      if (box) {
        box.style.display = "flex";
        box.innerHTML = `
          <div class="study-diag-block success">
            <div class="study-diag-title">1. 写得真、写得棒的地方</div>
            <ul class="study-diag-list">${res.praises.map(p => `<li>${escapeHtml(p)}</li>`).join("")}</ul>
          </div>
          <div class="study-diag-block">
            <div class="study-diag-title">2. 今天送你 ${res.magics.length} 个升级小魔法（挑 1 个试试）</div>
            <ul class="study-diag-list">
              ${res.magics.map(m => `<li>${escapeHtml(m)}</li>`).join("")}
              ${res.dedideWarnings.map(w => `<li class="study-muted-li">${escapeHtml(w)}</li>`).join("")}
            </ul>
          </div>
          ${res.reference ? `
          <div class="study-diag-block">
            <div class="study-diag-title">3. 课上小伙伴的灵感参考（${escapeHtml(res.reference.scene)}）</div>
            <div class="study-quote-chip">${escapeHtml(res.reference.text)}</div>
            ${res.reference.tip ? `<div class="study-sentence-tip">思路：${escapeHtml(res.reference.tip)}</div>` : ""}
          </div>` : ""}`;
      }
      playGentleChime();
      hooks.showToast("本地逐句体检完成", "success", 1600);
    });

    document.getElementById("btnStudyCopyFirstPrompt")?.addEventListener("click", () => {
      const text = draftEl ? draftEl.value.trim() : "";
      if (!text) { hooks.showToast("请先输入或粘贴日记正文", "warn", 2000); return; }
      copyTextWithFallback(buildDiaryCoachPrompt(text, false), "已复制首评提示词，去豆包或 Gemini 粘贴即可");
    });

    document.getElementById("btnStudyCopyRevPrompt")?.addEventListener("click", () => {
      const original = draftEl ? draftEl.value.trim() : "";
      const feedback = document.getElementById("studyDiaryFeedback")?.value.trim() || "";
      const revised = document.getElementById("studyDiaryRevised")?.value.trim() || "";
      if (!revised) { hooks.showToast("请先填写修改后的新稿", "warn", 2000); return; }
      copyTextWithFallback(buildDiaryCoachPrompt(original, true, feedback, revised), "已复制改稿复评提示词");
    });

    document.getElementById("btnStudyNewDiary")?.addEventListener("click", () => {
      activeDiaryEntryId = null;
      if (titleEl) titleEl.value = `${getTodayLocalDate()} 晚间日记`;
      if (draftEl) draftEl.value = "";
      ["studyDiaryFeedback", "studyDiaryRevised", "studyDiaryReviewFeedback"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      const box = document.getElementById("studyDiaryClinicResult");
      if (box) { box.style.display = "none"; box.innerHTML = ""; }
      saveDraftLocal("");
      updateDiaryStats("");
      hooks.showToast("已准备好新草稿", "default", 1500);
    });

    document.getElementById("btnStudySaveDiary")?.addEventListener("click", () => {
      const originalText = draftEl ? draftEl.value.trim() : "";
      const revisedText = document.getElementById("studyDiaryRevised")?.value.trim() || "";
      if (!originalText && !revisedText) {
        hooks.showToast("请先写下日记正文再存档", "warn", 2000);
        return;
      }
      const today = getTodayLocalDate();
      const now = Date.now();
      const payload = {
        title: (titleEl && titleEl.value.trim()) || `${today} 晚间日记`,
        originalText,
        feedback: document.getElementById("studyDiaryFeedback")?.value.trim() || "",
        revisedText,
        reviewFeedback: document.getElementById("studyDiaryReviewFeedback")?.value.trim() || "",
        updatedAt: now
      };
      if (activeDiaryEntryId) {
        const idx = appState.diaryEntries.findIndex(e => e.id === activeDiaryEntryId);
        if (idx >= 0) appState.diaryEntries[idx] = Object.assign({}, appState.diaryEntries[idx], payload);
        else appState.diaryEntries.unshift(Object.assign({ id: activeDiaryEntryId, date: today }, payload));
      } else {
        const entry = Object.assign({ id: `diary_${now}`, date: today }, payload);
        activeDiaryEntryId = entry.id;
        appState.diaryEntries.unshift(entry);
      }
      appState.diaryEntries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      saveLocalState();
      renderDiaryArchive();
      playGentleChime();
      hooks.showToast("已存入日记成长册", "success", 2000);
    });

    // 字词本添加与小测
    document.getElementById("btnAddWordbook")?.addEventListener("click", () => {
      const wrongEl = document.getElementById("inputStudyWrongWord");
      const correctEl = document.getElementById("inputStudyCorrectWord");
      const noteEl = document.getElementById("inputStudyWordNote");
      const wrong = wrongEl?.value.trim() || "";
      const correct = correctEl?.value.trim() || "";
      if (!wrong || !correct) {
        hooks.showToast("请填写误写字及正确写法", "warn", 2000);
        return;
      }
      appState.wordbook.unshift({
        id: `w_${Date.now()}`,
        wrongWord: wrong,
        correctWord: correct,
        note: (noteEl && noteEl.value.trim()) || "注意字形结构。",
        remembered: false,
        date: getTodayLocalDate()
      });
      if (wrongEl) wrongEl.value = "";
      if (correctEl) correctEl.value = "";
      if (noteEl) noteEl.value = "";
      saveLocalState();
      renderWordbook();
      hooks.showToast("已加入错字本", "success", 1600);
    });

    document.querySelectorAll("[data-quiz-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        quizFilterType = btn.getAttribute("data-quiz-cat");
        document.querySelectorAll("[data-quiz-cat]").forEach(b => b.classList.toggle("active", b === btn));
        startQuizRound();
      });
    });
    document.getElementById("btnQuizNext")?.addEventListener("click", () => {
      currentQuizIndex += 1;
      renderCurrentQuiz();
    });
    document.getElementById("btnQuizRestart")?.addEventListener("click", startQuizRound);
  }

  bindStaticEvents();
  refreshAllViews();

  return {
    getState: () => appState,
    syncFromCloud,
    onTodayRecordChanged: () => {
      renderStudyTodayView();
      renderStoneAgeSlot();
    },
    onAuthChanged: () => {
      syncVisualState = hooks.getClient() ? (syncMeta.dirty ? "warn" : "synced") : "idle";
      updateStudySyncBadge();
      if (!hooks.getClient()) {
        portraitStore.clearMemoryUrls();
        saPortraitStore.clearMemoryUrls();
      } else {
        Promise.all([portraitStore.refreshIndex(), saPortraitStore.refreshIndex()]).then(() => {
          renderSanguoshaSlots();
          renderStoneAgeSlot();
          const gModal = document.getElementById("generalsModal");
          if (gModal && gModal.classList.contains("active")) {
            if (activeAtlasTab === "stoneage") renderStoneAgeAtlasContent();
            else renderGeneralsModalContent();
          }
        });
      }
    },
    openGeneralsModal,
    refreshAllViews
  };
}
