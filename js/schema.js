/**
 * 纯 JSON 数据契约及衍生状态判定（对齐 docs/facts/database-schema.md）。
 */

export const L_TOGGLE_EXERCISES = [
  { key: "l_leg_raise", label: "仰卧举腿" },
  { key: "l_elbow_touch", label: "仰卧触肘" },
  { key: "l_side_plank", label: "侧平板支撑" },
  { key: "l_plank", label: "平板支撑" },
  { key: "l_bulgarian", label: "保加利亚分腿蹲" },
  { key: "l_run", label: "跑步" }
];

export const L_EXERCISES = [
  { key: "l_situp", label: "仰卧起坐" },
  ...L_TOGGLE_EXERCISES
];

export const K_SPORTS = ["打羽毛球", "打篮球", "跑步", "骑车", "仰卧触肘"];
export const K_ENG_ITEMS = ["背单词", "做练习", "背课文"];
export const K_WRITING_REQUIRED = "写日记";
export const K_WRITING_ELECTIVES = ["看独角兽公众号", "看方法", "写金句"];
export const K_WRITING_ELECTIVE_MIN = 2;
export const K_RECORD_ITEMS = [K_WRITING_REQUIRED, ...K_WRITING_ELECTIVES];

const LEGACY_K_RECORD_MAP = {
  "看独角兽日记": "看独角兽公众号",
  "抄写金句2个": "写金句",
  "看心法": "看方法",
  "抄金句": "写金句"
};

/**
 * 归一化 Kimi 写作记录项（兼容旧命名并去重排序）。
 * @param {unknown} rawItems
 * @returns {string[]}
 */
export function normalizeKRecordItems(rawItems) {
  const arr = Array.isArray(rawItems) ? rawItems : [];
  const mapped = arr
    .map(item => LEGACY_K_RECORD_MAP[item] || item)
    .filter(item => K_RECORD_ITEMS.includes(item));
  const set = new Set(mapped);
  return K_RECORD_ITEMS.filter(item => set.has(item));
}
export const DEFAULT_ROPE_RATE = 150;
export const DEFAULT_L_SITUP_COUNT = 46;
export const DEFAULT_K_SITUP_COUNT = 50;

/**
 * 统一解析开关+数值配对字段（次数归 0 时自动取消勾选）。
 * @param {unknown} rawDone
 * @param {unknown} rawCount
 * @param {number} defaultCount
 * @returns {{done: boolean, count: number}}
 */
function normalizeCountPair(rawDone, rawCount, defaultCount) {
  const count = Math.max(0, Number(rawCount ?? defaultCount) || 0);
  return {
    done: Boolean(rawDone) && count > 0,
    count
  };
}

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
    l_situp_count: DEFAULT_L_SITUP_COUNT,
    l_leg_raise: false,
    l_elbow_touch: false,
    l_side_plank: false,
    l_plank: false,
    l_bulgarian: false,
    l_run: false,
    l_eng: false,
    l_eng_topic: "",
    l_wechat_study: false,
    l_wechat_topic: "",
    l_diary: false,
    k_rope_done: false,
    k_rope_rate: DEFAULT_ROPE_RATE,
    k_situp: false,
    k_situp_count: DEFAULT_K_SITUP_COUNT,
    k_sports: [],
    k_eng_items: [],
    k_math: false,
    k_math_topic: "",
    k_record_items: []
  };
}

/**
 * 规范化并校验单日记录，确保缺省字段补齐及衍生边界一致。
 * 向下兼容历史字段：旧 k_sports 中的 "跳绳" 迁移至 k_rope_done，旧 k_eng 迁移至 k_eng_items，旧 k_study* 迁移至 k_math*。
 * @param {object} raw
 * @param {string} dateStr
 * @returns {object}
 */
export function normalizeRecord(raw, dateStr) {
  const base = createEmptyRecord(dateStr);
  const src = raw && typeof raw === "object" ? raw : {};

  const lRope = normalizeCountPair(src.l_rope_done, src.l_rope_rate, DEFAULT_ROPE_RATE);
  const lSitup = normalizeCountPair(src.l_situp, src.l_situp_count, DEFAULT_L_SITUP_COUNT);

  const rawKSports = Array.isArray(src.k_sports) ? src.k_sports : [];
  const hasLegacyKRope = rawKSports.includes("跳绳");
  const kRope = normalizeCountPair(Boolean(src.k_rope_done) || hasLegacyKRope, src.k_rope_rate, DEFAULT_ROPE_RATE);
  const kSitup = normalizeCountPair(src.k_situp, src.k_situp_count, DEFAULT_K_SITUP_COUNT);

  const validSports = new Set(K_SPORTS);
  const kSports = Array.from(new Set(rawKSports.filter(item => validSports.has(item))));

  const validEngItems = new Set(K_ENG_ITEMS);
  let kEngItems = [];
  if (Array.isArray(src.k_eng_items)) {
    kEngItems = Array.from(new Set(src.k_eng_items.filter(item => validEngItems.has(item))));
  } else if (Boolean(src.k_eng)) {
    const legacyTopic = String(src.k_eng_topic || "");
    const matched = K_ENG_ITEMS.filter(item => legacyTopic.includes(item.slice(1)));
    kEngItems = matched.length > 0 ? matched : ["背单词"];
  }

  const kRecordItems = normalizeKRecordItems(src.k_record_items);

  const result = {
    ...base,
    date: String(src.date || dateStr),
    l_rope_done: lRope.done,
    l_rope_rate: lRope.count,
    l_situp: lSitup.done,
    l_situp_count: lSitup.count,
    l_eng: Boolean(src.l_eng),
    l_eng_topic: String(src.l_eng_topic || ""),
    l_wechat_study: Boolean(src.l_wechat_study),
    l_wechat_topic: String(src.l_wechat_topic || ""),
    l_diary: Boolean(src.l_diary),
    k_rope_done: kRope.done,
    k_rope_rate: kRope.count,
    k_situp: kSitup.done,
    k_situp_count: kSitup.count,
    k_sports: kSports,
    k_eng_items: kEngItems,
    k_math: Boolean(src.k_math ?? src.k_study),
    k_math_topic: String(src.k_math_topic ?? src.k_study_topic ?? ""),
    k_record_items: kRecordItems
  };

  for (const ex of L_TOGGLE_EXERCISES) {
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
 * 判定指定成员的跳绳是否有效打卡（勾选且 1 分钟次数 > 0）。
 * @param {object} rec
 * @param {string} doneKey
 * @param {string} rateKey
 * @returns {boolean}
 */
export function isRopeValid(rec, doneKey, rateKey) {
  return Boolean(rec[doneKey]) && (Number(rec[rateKey]) || 0) > 0;
}

/**
 * 判定爸爸当日运动是否达标（跳绳有效、仰卧起坐有效或其余 6 项训练勾选任一项）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isLSportDone(rec) {
  return (
    isRopeValid(rec, "l_rope_done", "l_rope_rate") ||
    isRopeValid(rec, "l_situp", "l_situp_count") ||
    L_TOGGLE_EXERCISES.some(ex => Boolean(rec[ex.key]))
  );
}

/**
 * 判定 Kimi 当日运动是否达标（跳绳有效、仰卧起坐有效或 5 项运动任选一项）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKSportDone(rec) {
  return (
    isRopeValid(rec, "k_rope_done", "k_rope_rate") ||
    isRopeValid(rec, "k_situp", "k_situp_count") ||
    (Array.isArray(rec.k_sports) && rec.k_sports.length > 0)
  );
}

/**
 * 判定 Kimi 当日每日英语是否达标（三项中任选其一）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKEngDone(rec) {
  return Array.isArray(rec.k_eng_items) && rec.k_eng_items.length > 0;
}

/**
 * 判定爸爸当日每日读写是否至少完成 1 项（写日记或公众号研学）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isLWritingAnyDone(rec) {
  return Boolean(rec.l_diary) || Boolean(rec.l_wechat_study);
}

/**
 * 判定爸爸当日每日读写 2 项是否全部完成（写日记 + 公众号研学）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isLWritingAllDone(rec) {
  return Boolean(rec.l_diary) && Boolean(rec.l_wechat_study);
}

/**
 * 判定爸爸当日是否全达标（方案 A：运动 + 英语 + 写日记 + 公众号研学 4 项全齐）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isDadAllDone(rec) {
  return isLSportDone(rec) && Boolean(rec.l_eng) && isLWritingAllDone(rec);
}

/**
 * 判定 Kimi 当日独角兽写作是否至少完成 1 项。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKRecordDone(rec) {
  return Array.isArray(rec.k_record_items) && rec.k_record_items.length > 0;
}

/**
 * 计算 Kimi 当日独角兽写作进度（必做「写日记」+ 进阶「看独角兽公众号 / 看方法 / 写金句」3 选 2）。
 * @param {object} rec
 * @returns {{hasDiary: boolean, electiveCount: number, electiveRequired: number, totalDone: number, isDone: boolean}}
 */
export function getKWritingProgress(rec) {
  const items = normalizeKRecordItems(rec && rec.k_record_items);
  const hasDiary = items.includes(K_WRITING_REQUIRED);
  const electiveCount = K_WRITING_ELECTIVES.filter(item => items.includes(item)).length;
  return {
    hasDiary,
    electiveCount,
    electiveRequired: K_WRITING_ELECTIVE_MIN,
    totalDone: items.length,
    isDone: hasDiary && electiveCount >= K_WRITING_ELECTIVE_MIN
  };
}

/**
 * 判定 Kimi 当日独角兽写作是否达标（写日记 + 进阶 3 项中至少完成 2 项）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKWritingAllDone(rec) {
  return getKWritingProgress(rec).isDone;
}

/**
 * 判定 Kimi 当日是否三科学习全勤（每日英语 + 每日数学 + 独角兽写作达标，不含运动）。
 * @param {object} rec
 * @returns {boolean}
 */
export function isKimiAllDone(rec) {
  return isKEngDone(rec) && Boolean(rec.k_math) && isKWritingAllDone(rec);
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
