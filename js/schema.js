/**
 * 纯 JSON 数据契约及衍生状态判定（对齐 docs/facts/database-schema.md）。
 */

export const L_CORE_SIX = [
  { key: "l_situp", label: "仰卧起坐" },
  { key: "l_leg_raise", label: "仰卧举腿" },
  { key: "l_elbow_touch", label: "仰卧触肘" },
  { key: "l_side_plank", label: "侧平板支撑" },
  { key: "l_plank", label: "平板支撑" },
  { key: "l_bulgarian", label: "保加利亚分腿蹲" }
];

export const L_EXERCISES = [
  ...L_CORE_SIX,
  { key: "l_run", label: "跑步" }
];

export const K_SPORTS = ["打羽毛球", "打篮球", "跑步", "骑车", "跳绳"];
export const DEFAULT_ROPE_RATE = 150;

/**
 * 生成指定日期的默认空白打卡对象。
 * @param {string} dateStr
 * @returns {object}
 */
export function createEmptyRecord(dateStr) {
  return {
    date: dateStr,
    l_rope_done: false,
    l_rope_rate: DEFAULT_ROPE_RATE,
    l_situp: false,
    l_leg_raise: false,
    l_elbow_touch: false,
    l_side_plank: false,
    l_plank: false,
    l_bulgarian: false,
    l_run: false,
    l_eng: false,
    l_eng_min: 0,
    l_eng_topic: "",
    k_sports: [],
    k_eng: false,
    k_eng_topic: "",
    k_study: false,
    k_study_topic: ""
  };
}

/**
 * 规范化并校验单日记录，确保缺省字段补齐及衍生边界一致。
 * @param {object} raw
 * @param {string} dateStr
 * @returns {object}
 */
export function normalizeRecord(raw, dateStr) {
  const base = createEmptyRecord(dateStr);
  const src = raw && typeof raw === "object" ? raw : {};

  const ropeRate = Math.max(0, Number(src.l_rope_rate ?? DEFAULT_ROPE_RATE) || 0);
  const ropeDone = Boolean(src.l_rope_done) && ropeRate > 0;

  const validSports = new Set(K_SPORTS);
  const kSports = Array.isArray(src.k_sports)
    ? Array.from(new Set(src.k_sports.filter(item => validSports.has(item))))
    : [];

  const result = {
    ...base,
    date: String(src.date || dateStr),
    l_rope_done: ropeDone,
    l_rope_rate: ropeRate,
    l_eng: Boolean(src.l_eng),
    l_eng_min: Math.max(0, Number(src.l_eng_min) || 0),
    l_eng_topic: String(src.l_eng_topic || ""),
    k_sports: kSports,
    k_eng: Boolean(src.k_eng),
    k_eng_topic: String(src.k_eng_topic || ""),
    k_study: Boolean(src.k_study),
    k_study_topic: String(src.k_study_topic || "")
  };

  for (const ex of L_EXERCISES) {
    result[ex.key] = Boolean(src[ex.key]);
  }
  return result;
}

/**
 * 深拷贝记录对象。
 * @param {object} rec
 * @returns {object}
 */
export function cloneRecord(rec) {
  return JSON.parse(JSON.stringify(rec));
}

/**
 * 判定爸爸当日运动是否达标（跳绳有效或 7 项训练勾选任一项）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isLSportDone(rec) {
  const ropeValid = Boolean(rec.l_rope_done) && (Number(rec.l_rope_rate) || 0) > 0;
  return ropeValid || L_EXERCISES.some(ex => Boolean(rec[ex.key]));
}

/**
 * 判定 Kimi 当日运动是否达标。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKSportDone(rec) {
  return Array.isArray(rec.k_sports) && rec.k_sports.length > 0;
}

/**
 * 判定爸爸当日是否全达标（运动 + 英语）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isDadAllDone(rec) {
  return isLSportDone(rec) && Boolean(rec.l_eng);
}

/**
 * 判定 Kimi 当日是否三项全勤（运动 + 每日英语 + 每日学习）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKimiAllDone(rec) {
  return isKSportDone(rec) && Boolean(rec.k_eng) && Boolean(rec.k_study);
}

/**
 * 构造写入 data/YYYY.json 的标准载荷。
 * @param {number} year
 * @param {Record<string, object>} recordsMap
 * @returns {object}
 */
export function buildYearPayload(year, recordsMap) {
  const sorted = {};
  for (const key of Object.keys(recordsMap || {}).sort()) {
    sorted[key] = normalizeRecord(recordsMap[key], key);
  }
  return {
    schema_version: 1,
    year: Number(year),
    updated_at: new Date().toISOString(),
    records: sorted
  };
}
