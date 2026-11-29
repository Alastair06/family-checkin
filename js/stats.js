/**
 * 统计计算及明细过滤引擎（纯函数模块）。
 */
import { shiftDateStr } from "./utils.js";
import {
  L_EXERCISES,
  K_SPORTS,
  isLSportDone,
  isKSportDone,
  isDadAllDone,
  isKimiAllDone
} from "./schema.js";

/**
 * 按最新有效打卡日向前回溯自然日，计算连续打卡天数（Streak）。
 * @param {Record<string, object>} recordsObj
 * @param {(rec: object) => boolean} activeFn
 * @returns {number}
 */
export function calcStreak(recordsObj, activeFn) {
  const activeDates = Object.values(recordsObj || {})
    .filter(activeFn)
    .map(r => r.date)
    .sort((a, b) => b.localeCompare(a));

  if (activeDates.length === 0) return 0;

  const dateSet = new Set(activeDates);
  let streak = 0;
  let cursor = activeDates[0];
  while (dateSet.has(cursor)) {
    streak += 1;
    cursor = shiftDateStr(cursor, -1);
  }
  return streak;
}

/**
 * 计算爸爸周期统计指标及 8 项训练频次分布。
 * @param {object[]} list 当前筛选周期内的记录数组
 * @param {Record<string, object>} allRecords 全量记录字典（用于连续天数）
 * @returns {object}
 */
export function computeDadStats(list, allRecords) {
  const totalDays = list.length;
  const sportDays = list.filter(isLSportDone).length;
  const ropeRecords = list.filter(r => r.l_rope_done && (Number(r.l_rope_rate) || 0) > 0);
  const avgRopeRate = ropeRecords.length > 0
    ? Math.round(ropeRecords.reduce((acc, r) => acc + Number(r.l_rope_rate), 0) / ropeRecords.length)
    : 0;
  const maxRopeRate = ropeRecords.length > 0
    ? Math.max(...ropeRecords.map(r => Number(r.l_rope_rate)))
    : 0;
  const runDays = list.filter(r => Boolean(r.l_run)).length;
  const engDays = list.filter(r => Boolean(r.l_eng)).length;
  const engMins = list.reduce((acc, r) => acc + (r.l_eng ? (Number(r.l_eng_min) || 0) : 0), 0);
  const streak = calcStreak(allRecords, r => isLSportDone(r) || Boolean(r.l_eng));

  const freqItems = [
    { filterKey: "l_rope", label: "跳绳", count: ropeRecords.length },
    ...L_EXERCISES.map(ex => ({
      filterKey: ex.key,
      label: ex.label,
      count: list.filter(r => Boolean(r[ex.key])).length
    }))
  ];

  return {
    totalDays,
    sportDays,
    ropeCount: ropeRecords.length,
    avgRopeRate,
    maxRopeRate,
    runDays,
    engDays,
    engMins,
    streak,
    freqItems
  };
}

/**
 * 计算 Kimi 周期统计指标及 7 项分布。
 * @param {object[]} list 当前筛选周期内的记录数组
 * @param {Record<string, object>} allRecords 全量记录字典（用于连续天数）
 * @returns {object}
 */
export function computeKimiStats(list, allRecords) {
  const totalDays = list.length;
  const sportDays = list.filter(isKSportDone).length;
  const engDays = list.filter(r => Boolean(r.k_eng)).length;
  const studyDays = list.filter(r => Boolean(r.k_study)).length;
  const fullDays = list.filter(isKimiAllDone).length;
  const streak = calcStreak(allRecords, r => isKSportDone(r) || Boolean(r.k_eng) || Boolean(r.k_study));

  const freqItems = [
    ...K_SPORTS.map(sp => ({
      filterKey: `sport:${sp}`,
      label: sp,
      count: list.filter(r => Array.isArray(r.k_sports) && r.k_sports.includes(sp)).length
    })),
    { filterKey: "k_eng", label: "每日英语", count: engDays },
    { filterKey: "k_study", label: "每日学习", count: studyDays }
  ];

  return {
    totalDays,
    sportDays,
    engDays,
    studyDays,
    fullDays,
    streak,
    freqItems
  };
}

/**
 * 按成员及训练项目筛选明细记录。
 * @param {object[]} list
 * @param {"dad"|"kimi"} member
 * @param {string} itemFilter
 * @returns {object[]}
 */
export function filterDetailList(list, member, itemFilter) {
  if (!itemFilter || itemFilter === "ALL") return list;

  return list.filter(r => {
    if (member === "dad") {
      if (itemFilter === "l_rope") return Boolean(r.l_rope_done) && (Number(r.l_rope_rate) || 0) > 0;
      if (itemFilter === "l_eng") return Boolean(r.l_eng);
      return Boolean(r[itemFilter]);
    }
    if (itemFilter.startsWith("sport:")) {
      const sp = itemFilter.slice(6);
      return Array.isArray(r.k_sports) && r.k_sports.includes(sp);
    }
    if (itemFilter === "k_eng") return Boolean(r.k_eng);
    if (itemFilter === "k_study") return Boolean(r.k_study);
    return true;
  });
}
