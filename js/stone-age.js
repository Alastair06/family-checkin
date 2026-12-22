/**
 * 爸爸专属「石器时代全版本 389 宠图册」纯逻辑引擎：
 * 阶段解封（2.5 -> 3.0 -> 4.0 -> 5.0 -> 6.0 -> 7.0 -> 8.0）、3 选 1 遇敌捕捉、每 10 只保底高档位及双端并集合并。
 */
import { getTodayLocalDate } from "./utils.js";

export const STONE_AGE_PORTRAITS_DIR = "stone-age/portraits";

/**
 * 构造石器时代默认捕捉进度。
 * @returns {object}
 */
export function createEmptyStoneAgeProgress() {
  return {
    unlockedIds: [],
    lastUnlockDate: "",
    activeVersion: "v25",
    todayOfferDate: "",
    todayOfferVersion: "v25",
    todayOfferIds: [],
    todayUnlockedId: ""
  };
}

/**
 * 规范化石器时代捕捉进度（向下兼容缺省字段）。
 * @param {object} raw
 * @param {string[]|Set<string>} [validPetIds]
 * @returns {object}
 */
export function normalizeStoneAgeProgress(raw, validPetIds = null) {
  const base = createEmptyStoneAgeProgress();
  const src = raw && typeof raw === "object" ? raw : {};
  const validSet = validPetIds instanceof Set
    ? validPetIds
    : (Array.isArray(validPetIds) && validPetIds.length > 0 ? new Set(validPetIds) : null);

  const unlockedIds = Array.from(new Set(
    (Array.isArray(src.unlockedIds) ? src.unlockedIds : []).filter(id => !validSet || validSet.has(id))
  ));

  return {
    unlockedIds,
    lastUnlockDate: typeof src.lastUnlockDate === "string" ? src.lastUnlockDate : base.lastUnlockDate,
    activeVersion: typeof src.activeVersion === "string" && src.activeVersion ? src.activeVersion : base.activeVersion,
    todayOfferDate: typeof src.todayOfferDate === "string" ? src.todayOfferDate : base.todayOfferDate,
    todayOfferVersion: typeof src.todayOfferVersion === "string" && src.todayOfferVersion ? src.todayOfferVersion : base.todayOfferVersion,
    todayOfferIds: Array.isArray(src.todayOfferIds) ? src.todayOfferIds.filter(Boolean) : [],
    todayUnlockedId: typeof src.todayUnlockedId === "string" ? src.todayUnlockedId : ""
  };
}

/**
 * 合并双端石器捕捉进度（unlockedIds 取并集，保留最新解锁日与当前版本选择）。
 * @param {object} localRaw
 * @param {object} remoteRaw
 * @param {boolean} [preferLocal]
 * @returns {object}
 */
export function mergeStoneAgeProgress(localRaw, remoteRaw, preferLocal = true) {
  const local = normalizeStoneAgeProgress(localRaw);
  const remote = normalizeStoneAgeProgress(remoteRaw);
  const mergedUnlockedIds = Array.from(new Set([...local.unlockedIds, ...remote.unlockedIds]));
  const useLocal = local.lastUnlockDate > remote.lastUnlockDate
    || (local.lastUnlockDate === remote.lastUnlockDate && preferLocal);
  const chosen = useLocal ? local : remote;
  const other = useLocal ? remote : local;

  return {
    unlockedIds: mergedUnlockedIds,
    lastUnlockDate: chosen.lastUnlockDate || other.lastUnlockDate || "",
    activeVersion: chosen.activeVersion || other.activeVersion || "v25",
    todayOfferDate: chosen.todayOfferDate || other.todayOfferDate || "",
    todayOfferVersion: chosen.todayOfferVersion || other.todayOfferVersion || "v25",
    todayOfferIds: chosen.todayOfferIds.length > 0 ? chosen.todayOfferIds : other.todayOfferIds,
    todayUnlockedId: chosen.todayUnlockedId || other.todayUnlockedId || ""
  };
}

/**
 * 计算 7 大资料片阶段的解锁状态与收集进度。
 * 规则：2.5 恒为开启；第 i 版开启条件为上一版已开且收集数 >= unlockNextAt（或本版已有已捕宠物）。
 * @param {object} progress
 * @param {object[]} pets
 * @param {object[]} versions
 * @returns {Array<{id: string, name: string, shortName: string, desc: string, total: number, unlockedCount: number, unlockNextAt: number, isOpen: boolean, prevMissing: number, prevName: string}>}
 */
export function getVersionUnlockStatus(progress, pets, versions) {
  const list = Array.isArray(pets) ? pets : [];
  const vers = Array.isArray(versions) ? versions : [];
  const unlockedSet = new Set((progress && Array.isArray(progress.unlockedIds)) ? progress.unlockedIds : []);

  const result = [];
  for (let i = 0; i < vers.length; i++) {
    const v = vers[i];
    const verPets = list.filter(p => p.version === v.id);
    const unlockedCount = verPets.filter(p => unlockedSet.has(p.id)).length;
    let isOpen = i === 0;
    let prevMissing = 0;
    let prevName = "";

    if (i > 0) {
      const prev = result[i - 1];
      prevName = prev.shortName || prev.name;
      const req = Number(prev.unlockNextAt) || 0;
      prevMissing = Math.max(0, req - prev.unlockedCount);
      isOpen = (prev.isOpen && prev.unlockedCount >= req) || unlockedCount > 0;
    }

    result.push({
      id: v.id,
      name: v.name,
      shortName: v.shortName,
      desc: v.desc || "",
      total: verPets.length,
      unlockedCount,
      unlockNextAt: Number(v.unlockNextAt) || 0,
      isOpen,
      prevMissing,
      prevName
    });
  }
  return result;
}

/**
 * 格式化宠物四属性标签（如「火 80 · 风 20」或「纯水 100」）。
 * @param {{earth?: number, water?: number, fire?: number, wind?: number}} elements
 * @returns {string}
 */
export function formatElementsText(elements) {
  const el = elements || {};
  const parts = [
    ["地", Number(el.earth) || 0],
    ["水", Number(el.water) || 0],
    ["火", Number(el.fire) || 0],
    ["风", Number(el.wind) || 0]
  ].filter(([, val]) => val > 0);
  if (parts.length === 0) return "无属性";
  if (parts.length === 1) return `纯${parts[0][0]} ${parts[0][1]}`;
  return parts.map(([k, v]) => `${k} ${v}`).join(" · ");
}

const RANK_TBL = [130, 100, 95, 85, 80, 0];
const RANK_RAND_TBL = [
  { min: 450, max: 500 },
  { min: 470, max: 520 },
  { min: 490, max: 540 },
  { min: 510, max: 560 },
  { min: 530, max: 580 },
  { min: 550, max: 600 }
];

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * 依据石器时代原版 gmsv / wudics/safusion 公式，计算精确的每级成长区间与 1 级初始四围区间。
 * @param {number} vit
 * @param {number} str
 * @param {number} tgh
 * @param {number} agi
 * @param {number} initnum
 * @returns {{rank: number, fAvg: number, growth: {total: number[], hp: number[], atk: number[], def: number[], agi: number[]}, lv1: {hp: number[], atk: number[], def: number[], agi: number[]}}}
 */
export function calcStoneAgeStats(vit, str, tgh, agi, initnum) {
  const v = Number(vit) || 0;
  const s = Number(str) || 0;
  const t = Number(tgh) || 0;
  const d = Number(agi) || 0;
  const init = Number(initnum) || 0;

  const sum = v + s + t + d;
  let rank = 5;
  for (let i = 0; i < RANK_TBL.length; i++) {
    if (sum >= RANK_TBL[i]) {
      rank = i;
      break;
    }
  }
  const fAvg = ((RANK_RAND_TBL[rank].min + RANK_RAND_TBL[rank].max) / 2) / 10000;

  const gStat = (bv, bs, bt, bd) => {
    const vv = bv + 2.5;
    const ss = bs + 2.5;
    const tt = bt + 2.5;
    const dd = bd + 2.5;
    const hp = (vv * 4 + ss + tt + dd) * fAvg;
    const atk = (vv * 0.1 + ss + tt * 0.1 + dd * 0.05) * fAvg;
    const def = (vv * 0.1 + ss * 0.1 + tt + dd * 0.05) * fAvg;
    const spd = dd * fAvg;
    return {
      hp: round2(hp),
      atk: round2(atk),
      def: round2(def),
      agi: round2(spd),
      total: round2(atk + def + spd)
    };
  };

  const low = gStat(v - 2, s - 2, t - 2, d - 2);
  const high = gStat(v + 2, s + 2, t + 2, d + 2);

  const lv1HpLow = Math.max(1, Math.floor((((v - 2) * 4 + (s - 2) + (t - 2) + (d - 2) + 10) * init) / 100));
  const lv1HpHigh = Math.max(lv1HpLow, Math.floor((((v + 2) * 4 + (s + 2) + (t + 2) + (d + 2) + 25) * init) / 100));
  const lv1AtkLow = Math.max(1, Math.floor((((v - 2) * 0.1 + (s - 2) + (t - 2) * 0.1 + (d - 2) * 0.05) * init) / 100));
  const lv1AtkHigh = Math.max(lv1AtkLow, Math.floor((((v + 2) * 0.1 + (s + 2 + 5) + (t + 2) * 0.1 + (d + 2) * 0.05) * init) / 100));
  const lv1DefLow = Math.max(1, Math.floor((((v - 2) * 0.1 + (s - 2) * 0.1 + (t - 2) + (d - 2) * 0.05) * init) / 100));
  const lv1DefHigh = Math.max(lv1DefLow, Math.floor((((v + 2) * 0.1 + (s + 2) * 0.1 + (t + 2 + 5) + (d + 2) * 0.05) * init) / 100));
  const lv1AgiLow = Math.max(1, Math.floor(((d - 2) * init) / 100));
  const lv1AgiHigh = Math.max(lv1AgiLow, Math.floor(((d + 2 + 5) * init) / 100));

  return {
    rank,
    fAvg,
    growth: {
      total: [low.total, high.total],
      hp: [low.hp, high.hp],
      atk: [low.atk, high.atk],
      def: [low.def, high.def],
      agi: [low.agi, high.agi]
    },
    lv1: {
      hp: [lv1HpLow, lv1HpHigh],
      atk: [lv1AtkLow, lv1AtkHigh],
      def: [lv1DefLow, lv1DefHigh],
      agi: [lv1AgiLow, lv1AgiHigh]
    }
  };
}

/**
 * 格式化数值区间（如 [4.53, 5.25] -> "4.53 ~ 5.25"，[43, 54], 0 -> "43 ~ 54"）。
 * @param {number[]} pair
 * @param {number} [decimals]
 * @returns {string}
 */
export function formatRange(pair, decimals = 2) {
  if (!Array.isArray(pair) || pair.length < 2) return "-";
  const lo = Number(pair[0]);
  const hi = Number(pair[1]);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return "-";
  return `${lo.toFixed(decimals)} ~ ${hi.toFixed(decimals)}`;
}

/**
 * 获取今日遇敌捕捉签位（每天上限 1 只；每第 10 只保底纳入 1 只稀有/传奇宠）。
 * 若新生成签位则原地写入 progress 并返回 changed=true。
 * @param {object} progress
 * @param {object[]} pets
 * @param {object[]} versions
 * @param {string} [todayStr]
 * @param {() => number} [rng]
 * @returns {{mode: "unlocked"|"complete"|"offer", unlockedToday?: object, version?: object, offerIds?: string[], changed: boolean}}
 */
export function getNextStoneAgeOffer(progress, pets, versions, todayStr = null, rng = Math.random) {
  const today = todayStr || getTodayLocalDate();
  const list = Array.isArray(pets) ? pets : [];
  const vers = Array.isArray(versions) ? versions : [];
  const findById = (id) => list.find(p => p.id === id) || null;

  if (progress.lastUnlockDate === today && progress.todayUnlockedId) {
    const p = findById(progress.todayUnlockedId);
    if (p) return { mode: "unlocked", unlockedToday: p, changed: false };
  }

  const statuses = getVersionUnlockStatus(progress, list, vers);
  const unlockedSet = new Set(progress.unlockedIds || []);

  // 选择有效且尚有未捕宠的已开版本
  let chosenStatus = statuses.find(s => s.id === progress.activeVersion && s.isOpen && s.unlockedCount < s.total);
  if (!chosenStatus) {
    chosenStatus = statuses.find(s => s.isOpen && s.unlockedCount < s.total);
  }
  if (!chosenStatus) {
    return { mode: "complete", changed: false };
  }

  const activeVerId = chosenStatus.id;
  const versionObj = vers.find(v => v.id === activeVerId) || chosenStatus;
  let changed = false;
  if (progress.activeVersion !== activeVerId) {
    progress.activeVersion = activeVerId;
    changed = true;
  }

  const candidates = list.filter(p => p.version === activeVerId && !unlockedSet.has(p.id));
  const targetCount = Math.min(3, candidates.length);

  if (
    progress.todayOfferDate === today &&
    progress.todayOfferVersion === activeVerId &&
    Array.isArray(progress.todayOfferIds) &&
    progress.todayOfferIds.length > 0
  ) {
    const stillValid = progress.todayOfferIds
      .map(findById)
      .filter(p => p && p.version === activeVerId && !unlockedSet.has(p.id));
    if (stillValid.length >= targetCount) {
      return { mode: "offer", version: versionObj, offerIds: stillValid.slice(0, 3).map(p => p.id), changed };
    }
  }

  const shuffled = [...candidates].sort(() => rng() - 0.5);
  const chosen = [];
  const usedRaces = new Set();

  // 每第 10 只保底纳入 1 只商业珍宠或任务名宠
  const isMilestoneSlot = (unlockedSet.size + 1) % 10 === 0;
  if (isMilestoneSlot) {
    const highTier = shuffled.find(p => p.obtainType === "商业珍宠") || shuffled.find(p => p.obtainType === "任务名宠");
    if (highTier) {
      chosen.push(highTier);
      usedRaces.add(highTier.raceId);
    }
  }

  for (let i = 0; i < shuffled.length && chosen.length < targetCount; i++) {
    const p = shuffled[i];
    if (!usedRaces.has(p.raceId) && !chosen.some(c => c.id === p.id)) {
      chosen.push(p);
      usedRaces.add(p.raceId);
    }
  }
  for (let i = 0; i < shuffled.length && chosen.length < targetCount; i++) {
    const p = shuffled[i];
    if (!chosen.some(c => c.id === p.id)) {
      chosen.push(p);
    }
  }

  progress.todayOfferDate = today;
  progress.todayOfferVersion = activeVerId;
  progress.todayOfferIds = chosen.map(p => p.id);
  return { mode: "offer", version: versionObj, offerIds: progress.todayOfferIds, changed: true };
}

/**
 * 捕捉今日 1 只石器宠物（每天上限 1 只）。
 * @param {object} progress
 * @param {string} petId
 * @param {object[]} pets
 * @param {string} [todayStr]
 * @returns {{ok: boolean, reason?: string, pet?: object}}
 */
export function claimStoneAgePet(progress, petId, pets, todayStr = null) {
  const today = todayStr || getTodayLocalDate();
  const list = Array.isArray(pets) ? pets : [];
  if (progress.lastUnlockDate === today && progress.todayUnlockedId) {
    return { ok: false, reason: "ALREADY_CLAIMED_TODAY" };
  }
  const pet = list.find(p => p.id === petId);
  if (!pet) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (!progress.unlockedIds.includes(petId)) {
    progress.unlockedIds.push(petId);
  }
  progress.lastUnlockDate = today;
  progress.todayUnlockedId = petId;
  return { ok: true, pet };
}
