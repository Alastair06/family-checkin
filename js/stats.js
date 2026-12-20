/**
 * 统计计算及明细过滤引擎（纯函数模块）。
 */
import { shiftDateStr } from "./utils.js";
import {
  L_EXERCISES,
  K_SPORTS,
  K_ENG_ITEMS,
  K_RECORD_ITEMS,
  isRopeValid,
  isLSportDone,
  isKSportDone,
  isKEngDone,
  isKRecordDone,
  isKWritingAllDone,
  isLWritingAllDone,
  isDadAllDone,
  isKimiAllDone
} from "./schema.js";

/**
 * 计算成员跳绳有效次数、均速与最高速。
 * @param {object[]} list
 * @param {string} doneKey
 * @param {string} rateKey
 * @returns {{ropeCount: number, avgRopeRate: number, maxRopeRate: number}}
 */
function calcRopeMetrics(list, doneKey, rateKey) {
  const ropeRecords = list.filter(r => isRopeValid(r, doneKey, rateKey));
  const ropeCount = ropeRecords.length;
  const avgRopeRate = ropeCount > 0
    ? Math.round(ropeRecords.reduce((acc, r) => acc + Number(r[rateKey]), 0) / ropeCount)
    : 0;
  const maxRopeRate = ropeCount > 0
    ? Math.max(...ropeRecords.map(r => Number(r[rateKey])))
    : 0;
  return { ropeCount, avgRopeRate, maxRopeRate };
}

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
  const { ropeCount, avgRopeRate, maxRopeRate } = calcRopeMetrics(list, "l_rope_done", "l_rope_rate");
  const runDays = list.filter(r => Boolean(r.l_run)).length;
  const engDays = list.filter(r => Boolean(r.l_eng)).length;
  const diaryDays = list.filter(r => Boolean(r.l_diary)).length;
  const wechatStudyDays = list.filter(r => Boolean(r.l_wechat_study)).length;
  const writingDoneDays = list.filter(isLWritingAllDone).length;
  const fullDays = list.filter(isDadAllDone).length;
  const streak = calcStreak(allRecords, r => isLSportDone(r) || Boolean(r.l_eng) || Boolean(r.l_diary) || Boolean(r.l_wechat_study));

  const freqItems = [
    { filterKey: "l_rope", label: "跳绳", count: ropeCount },
    { filterKey: "l_situp", label: "仰卧起坐", count: list.filter(r => isRopeValid(r, "l_situp", "l_situp_count")).length },
    ...L_EXERCISES.filter(ex => ex.key !== "l_situp").map(ex => ({
      filterKey: ex.key,
      label: ex.label,
      count: list.filter(r => Boolean(r[ex.key])).length
    })),
    { filterKey: "l_diary", label: "写日记", count: diaryDays },
    { filterKey: "l_wechat_study", label: "公众号研学", count: wechatStudyDays }
  ];

  return {
    totalDays,
    sportDays,
    ropeCount,
    avgRopeRate,
    maxRopeRate,
    runDays,
    engDays,
    diaryDays,
    wechatStudyDays,
    writingDoneDays,
    fullDays,
    streak,
    freqItems
  };
}

/**
 * 计算 Kimi 周期统计指标及 12 项分布。
 * @param {object[]} list 当前筛选周期内的记录数组
 * @param {Record<string, object>} allRecords 全量记录字典（用于连续天数）
 * @returns {object}
 */
export function computeKimiStats(list, allRecords) {
  const totalDays = list.length;
  const sportDays = list.filter(isKSportDone).length;
  const { ropeCount, avgRopeRate, maxRopeRate } = calcRopeMetrics(list, "k_rope_done", "k_rope_rate");
  const situpDays = list.filter(r => isRopeValid(r, "k_situp", "k_situp_count")).length;
  const engDays = list.filter(isKEngDone).length;
  const mathDays = list.filter(r => Boolean(r.k_math)).length;
  const recordDays = list.filter(isKRecordDone).length;
  const writingDoneDays = list.filter(isKWritingAllDone).length;
  const fullDays = list.filter(isKimiAllDone).length;
  const streak = calcStreak(allRecords, r => isKSportDone(r) || isKEngDone(r) || Boolean(r.k_math) || isKRecordDone(r));

  const freqItems = [
    { filterKey: "k_rope", label: "跳绳", count: ropeCount },
    { filterKey: "k_situp", label: "仰卧起坐", count: situpDays },
    ...K_SPORTS.map(sp => ({
      filterKey: `sport:${sp}`,
      label: sp,
      count: list.filter(r => Array.isArray(r.k_sports) && r.k_sports.includes(sp)).length
    })),
    { filterKey: "k_eng", label: "每日英语", count: engDays },
    ...K_ENG_ITEMS.map(item => ({
      filterKey: `k_eng_item:${item}`,
      label: item,
      count: list.filter(r => Array.isArray(r.k_eng_items) && r.k_eng_items.includes(item)).length
    })),
    { filterKey: "k_math", label: "每日数学", count: mathDays },
    { filterKey: "k_record", label: "独角兽写作", count: recordDays },
    ...K_RECORD_ITEMS.map(item => ({
      filterKey: `k_record_item:${item}`,
      label: item,
      count: list.filter(r => Array.isArray(r.k_record_items) && r.k_record_items.includes(item)).length
    }))
  ];

  return {
    totalDays,
    sportDays,
    ropeCount,
    avgRopeRate,
    maxRopeRate,
    situpDays,
    engDays,
    mathDays,
    recordDays,
    writingDoneDays,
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
      if (itemFilter === "l_rope") return isRopeValid(r, "l_rope_done", "l_rope_rate");
      if (itemFilter === "l_situp") return isRopeValid(r, "l_situp", "l_situp_count");
      if (itemFilter === "l_eng") return Boolean(r.l_eng);
      if (itemFilter === "l_diary") return Boolean(r.l_diary);
      if (itemFilter === "l_wechat_study") return Boolean(r.l_wechat_study);
      return Boolean(r[itemFilter]);
    }
    if (itemFilter === "k_rope") return isRopeValid(r, "k_rope_done", "k_rope_rate");
    if (itemFilter === "k_situp") return isRopeValid(r, "k_situp", "k_situp_count");
    if (itemFilter.startsWith("sport:")) {
      const sp = itemFilter.slice(6);
      return Array.isArray(r.k_sports) && r.k_sports.includes(sp);
    }
    if (itemFilter === "k_eng") return isKEngDone(r);
    if (itemFilter.startsWith("k_eng_item:")) {
      const engItem = itemFilter.slice(11);
      return Array.isArray(r.k_eng_items) && r.k_eng_items.includes(engItem);
    }
    if (itemFilter === "k_math" || itemFilter === "k_study") return Boolean(r.k_math);
    if (itemFilter === "k_record") return isKRecordDone(r);
    if (itemFilter.startsWith("k_record_item:")) {
      const recItem = itemFilter.slice(14);
      return Array.isArray(r.k_record_items) && r.k_record_items.includes(recItem);
    }
    return true;
  });
}
