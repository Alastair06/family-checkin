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

  // 每第 10 只保底纳入 1 只传奇或稀有宠
  const isMilestoneSlot = (unlockedSet.size + 1) % 10 === 0;
  if (isMilestoneSlot) {
    const highTier = shuffled.find(p => p.tier === "传奇") || shuffled.find(p => p.tier === "稀有");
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
