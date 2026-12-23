import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

import {
  formatLocalDate,
  getTodayLocalDate,
  shiftDateStr,
  escapeHtml,
  utf8ToBase64,
  base64ToUtf8
} from "../js/utils.js";

import {
  L_TOGGLE_EXERCISES,
  L_EXERCISES,
  K_SPORTS,
  K_ENG_ITEMS,
  K_RECORD_ITEMS,
  normalizeKRecordItems,
  getKWritingProgress,
  DEFAULT_ROPE_RATE,
  DEFAULT_L_SITUP_COUNT,
  DEFAULT_K_SITUP_COUNT,
  createEmptyRecord,
  normalizeRecord,
  cloneRecord,
  isRopeValid,
  isLSportDone,
  isKSportDone,
  isKEngDone,
  isKRecordDone,
  isKWritingAllDone,
  isLWritingAnyDone,
  isLWritingAllDone,
  isDadAllDone,
  isKimiAllDone,
  buildYearPayload
} from "../js/schema.js";

import {
  calcStreak,
  computeDadStats,
  computeKimiStats,
  filterDetailList
} from "../js/stats.js";

import {
  GitHubApiError,
  GitHubDataClient
} from "../js/github-api.js";

import {
  createDefaultStudyState,
  normalizeStudyState,
  mergeStudyStates,
  getPendingMilestoneGod,
  getNextSgsOffer,
  claimSgsGeneral,
  buildDiaryCoachPrompt,
  runLocalDiaryCheck
} from "../js/study.js";

import {
  PORTRAITS_DIR,
  getPortraitMimeType,
  matchPortraitEntries,
  base64ToBlob
} from "../js/portraits.js";

import {
  STONE_AGE_PORTRAITS_DIR,
  createEmptyStoneAgeProgress,
  mergeStoneAgeProgress,
  getVersionUnlockStatus,
  formatElementsText,
  calcStoneAgeStats,
  formatRange,
  getNextStoneAgeOffer,
  claimStoneAgePet
} from "../js/stone-age.js";

test("utils: local timezone date formatting and shifting without UTC drift", () => {
  const localMidnight = new Date(2026, 10, 29, 0, 15, 0);
  assert.equal(formatLocalDate(localMidnight), "2026-11-29");
  assert.match(getTodayLocalDate(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(shiftDateStr("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDateStr("2026-11-29", 2), "2026-12-01");
  assert.equal(shiftDateStr("2024-02-29", 1), "2024-03-01");
});

test("utils: escapeHtml sanitizes dangerous markup", () => {
  assert.equal(
    escapeHtml(`<script>alert("x&y'z")</script>`),
    "&lt;script&gt;alert(&quot;x&amp;y&#39;z&quot;)&lt;/script&gt;"
  );
  assert.equal(escapeHtml(null), "");
});

test("utils: utf8ToBase64 and base64ToUtf8 roundtrip Chinese and newlines", () => {
  const sample = JSON.stringify({
    note: "爸爸跳绳 165 个/分，Kimi 打羽毛球 + 数学拓展题",
    symbols: "A&B <test>"
  }, null, 2);
  const b64 = utf8ToBase64(sample);
  const withLineBreaks = b64.slice(0, 12) + "\n" + b64.slice(12, 24) + "\n" + b64.slice(24);
  assert.equal(base64ToUtf8(withLineBreaks), sample);
});

test("schema: defaults, normalizeRecord edge rules, legacy migration, and cloneRecord", () => {
  assert.equal(L_TOGGLE_EXERCISES.length, 6);
  assert.equal(L_EXERCISES.length, 7);
  assert.deepEqual(K_SPORTS, ["打羽毛球", "打篮球", "跑步", "骑车", "仰卧触肘"]);
  assert.deepEqual(K_ENG_ITEMS, ["背单词", "做练习", "背课文"]);
  assert.deepEqual(K_RECORD_ITEMS, ["写日记", "看独角兽公众号", "看方法", "写金句"]);
  assert.equal(DEFAULT_ROPE_RATE, 150);
  assert.equal(DEFAULT_L_SITUP_COUNT, 46);
  assert.equal(DEFAULT_K_SITUP_COUNT, 50);

  const empty = createEmptyRecord("2026-11-29");
  assert.equal(empty.date, "2026-11-29");
  assert.equal(empty.l_rope_rate, 150);
  assert.equal(empty.l_situp_count, 46);
  assert.equal(empty.l_situp, false);
  assert.equal(empty.k_rope_rate, 150);
  assert.equal(empty.k_rope_done, false);
  assert.equal(empty.k_situp_count, 50);
  assert.equal(empty.k_situp, false);
  assert.equal(empty.k_math, false);
  assert.deepEqual(empty.k_sports, []);
  assert.deepEqual(empty.k_eng_items, []);

  // count === 0 forces done = false for both rope and situp
  const zeroRope = normalizeRecord({
    l_rope_done: true,
    l_rope_rate: 0,
    l_situp: true,
    l_situp_count: 0,
    k_rope_done: true,
    k_rope_rate: 0,
    k_situp: true,
    k_situp_count: 0,
    l_eng: true,
    k_sports: ["打篮球", "非法项目", "仰卧触肘", "打篮球"],
    k_eng_items: ["背单词", "无效项", "背单词"]
  }, "2026-11-29");
  assert.equal(zeroRope.l_rope_done, false);
  assert.equal(zeroRope.l_rope_rate, 0);
  assert.equal(zeroRope.l_situp, false);
  assert.equal(zeroRope.l_situp_count, 0);
  assert.equal(zeroRope.k_rope_done, false);
  assert.equal(zeroRope.k_rope_rate, 0);
  assert.equal(zeroRope.k_situp, false);
  assert.equal(zeroRope.k_situp_count, 0);
  assert.equal(zeroRope.l_eng_min, undefined);
  assert.deepEqual(zeroRope.k_sports, ["打篮球", "仰卧触肘"]);
  assert.deepEqual(zeroRope.k_eng_items, ["背单词"]);

  // Legacy migration: l_situp without count defaults to 46; k_sports "跳绳", k_eng*, and k_study*
  const migrated = normalizeRecord({
    l_situp: true,
    k_sports: ["跳绳", "打羽毛球"],
    k_eng: true,
    k_eng_topic: "背课文加练习",
    k_study: true,
    k_study_topic: "口算练习"
  }, "2026-11-28");
  assert.equal(migrated.l_situp, true);
  assert.equal(migrated.l_situp_count, 46);
  assert.equal(migrated.k_rope_done, true);
  assert.equal(migrated.k_rope_rate, 150);
  assert.deepEqual(migrated.k_sports, ["打羽毛球"]);
  assert.deepEqual(migrated.k_eng_items, ["做练习", "背课文"]);
  assert.equal(migrated.k_math, true);
  assert.equal(migrated.k_math_topic, "口算练习");

  // Legacy Kimi writing label migration
  assert.deepEqual(
    normalizeKRecordItems(["看独角兽日记", "看心法", "抄金句", "抄写金句2个", "写日记"]),
    ["写日记", "看独角兽公众号", "看方法", "写金句"]
  );

  const cloned = cloneRecord(zeroRope);
  cloned.k_sports.push("骑车");
  cloned.k_eng_items.push("背课文");
  assert.deepEqual(zeroRope.k_sports, ["打篮球", "仰卧触肘"]);
  assert.deepEqual(zeroRope.k_eng_items, ["背单词"]);
});

test("schema: derived completion flags and buildYearPayload sorting", () => {
  const recDadZero = normalizeRecord({ l_rope_done: true, l_rope_rate: 0, l_situp: true, l_situp_count: 0, l_eng: true, l_diary: true, l_wechat_study: true }, "2026-11-28");
  assert.equal(isLSportDone(recDadZero), false);
  assert.equal(isLWritingAllDone(recDadZero), true);
  assert.equal(isDadAllDone(recDadZero), false);

  const recDadNoDiary = normalizeRecord({ l_situp: true, l_situp_count: 46, l_eng: true, l_wechat_study: true }, "2026-11-29");
  assert.equal(isLWritingAnyDone(recDadNoDiary), true);
  assert.equal(isLWritingAllDone(recDadNoDiary), false);
  assert.equal(isDadAllDone(recDadNoDiary), false);

  const recDadSitup = normalizeRecord({ l_situp: true, l_situp_count: 46, l_eng: true, l_diary: true, l_wechat_study: true }, "2026-11-29");
  assert.equal(isLSportDone(recDadSitup), true);
  assert.equal(isLWritingAllDone(recDadSitup), true);
  assert.equal(isDadAllDone(recDadSitup), true);

  const recKimiRopeZero = normalizeRecord({ k_rope_done: true, k_rope_rate: 0, k_situp: true, k_situp_count: 0, k_eng_items: ["背单词"], k_math: true }, "2026-11-28");
  assert.equal(isRopeValid(recKimiRopeZero, "k_rope_done", "k_rope_rate"), false);
  assert.equal(isKSportDone(recKimiRopeZero), false);
  assert.equal(isKEngDone(recKimiRopeZero), true);
  assert.equal(isKWritingAllDone(recKimiRopeZero), false);
  assert.equal(isKimiAllDone(recKimiRopeZero), false);

  // 新口径：写日记（必做）+ 进阶 3 选 2（运动不卡全勤）
  const recKimiStudy2of3 = normalizeRecord({
    k_eng_items: ["背单词"],
    k_math: true,
    k_record_items: ["写日记", "看独角兽公众号", "写金句"]
  }, "2026-11-29");
  assert.equal(isKSportDone(recKimiStudy2of3), false);
  assert.equal(isKRecordDone(recKimiStudy2of3), true);
  assert.deepEqual(getKWritingProgress(recKimiStudy2of3), {
    hasDiary: true,
    electiveCount: 2,
    electiveRequired: 2,
    totalDone: 3,
    isDone: true
  });
  assert.equal(isKWritingAllDone(recKimiStudy2of3), true);
  assert.equal(isKimiAllDone(recKimiStudy2of3), true);

  // 进阶 3 项全做但缺少写日记 -> 不达标
  const recKimiNoDiary = normalizeRecord({
    k_eng_items: ["背单词"],
    k_math: true,
    k_record_items: ["看独角兽公众号", "看方法", "写金句"]
  }, "2026-11-29");
  assert.equal(getKWritingProgress(recKimiNoDiary).hasDiary, false);
  assert.equal(getKWritingProgress(recKimiNoDiary).electiveCount, 3);
  assert.equal(isKWritingAllDone(recKimiNoDiary), false);
  assert.equal(isKimiAllDone(recKimiNoDiary), false);

  // 写了日记但进阶只做 1/2 -> 不达标
  const recKimiDiaryOneElective = normalizeRecord({
    k_rope_done: true,
    k_rope_rate: 155,
    k_eng_items: ["做练习"],
    k_math: true,
    k_record_items: ["写日记", "写金句"]
  }, "2026-11-29");
  assert.equal(isKRecordDone(recKimiDiaryOneElective), true);
  assert.equal(isKWritingAllDone(recKimiDiaryOneElective), false);
  assert.equal(isKimiAllDone(recKimiDiaryOneElective), false);

  const recKimiPartial = normalizeRecord({ k_sports: ["仰卧触肘"], k_eng_items: [], k_math: true }, "2026-11-29");
  assert.equal(isKSportDone(recKimiPartial), true);
  assert.equal(isKEngDone(recKimiPartial), false);
  assert.equal(isKimiAllDone(recKimiPartial), false);

  // 4 项全做同样达标
  const recKimiFull = normalizeRecord({
    k_rope_done: true,
    k_rope_rate: 155,
    k_eng_items: ["做练习"],
    k_math: true,
    k_record_items: ["写日记", "看独角兽公众号", "看方法", "写金句"]
  }, "2026-11-29");
  assert.equal(isKSportDone(recKimiFull), true);
  assert.equal(isKEngDone(recKimiFull), true);
  assert.equal(isKWritingAllDone(recKimiFull), true);
  assert.equal(isKimiAllDone(recKimiFull), true);

  const payload = buildYearPayload(2026, {
    "2026-11-29": recKimiFull,
    "2026-11-27": createEmptyRecord("2026-11-27")
  });
  assert.equal(payload.schema_version, 1);
  assert.equal(payload.year, 2026);
  assert.deepEqual(Object.keys(payload.records), ["2026-11-27", "2026-11-29"]);
});

test("stats: calcStreak, computeDadStats, computeKimiStats, and filterDetailList", () => {
  const r27 = normalizeRecord({
    l_rope_done: true, l_rope_rate: 150, l_run: true, l_eng: true, l_diary: true, l_wechat_study: true, l_wechat_topic: "牧之野",
    k_rope_done: true, k_rope_rate: 140, k_situp: true, k_situp_count: 50, k_sports: ["跑步", "仰卧触肘"], k_eng_items: ["背单词", "做练习"], k_math: true
  }, "2026-11-27");
  const r28 = normalizeRecord({
    l_situp: true, l_situp_count: 46, l_eng: false,
    k_rope_done: false, k_sports: ["打羽毛球"], k_eng_items: ["背课文"], k_math: false, k_record_items: ["看独角兽公众号", "写金句"]
  }, "2026-11-28");
  const r29 = normalizeRecord({
    l_rope_done: true, l_rope_rate: 170, l_eng: true,
    k_rope_done: true, k_rope_rate: 160, k_sports: [], k_eng_items: ["背单词"], k_math: true,
    k_record_items: ["写日记", "看独角兽公众号", "看方法"]
  }, "2026-11-29");
  const r25 = normalizeRecord({ l_plank: true }, "2026-11-25");

  const allRecords = {
    "2026-11-25": r25,
    "2026-11-27": r27,
    "2026-11-28": r28,
    "2026-11-29": r29
  };
  const list = [r29, r28, r27];

  assert.equal(calcStreak(allRecords, r => isLSportDone(r) || r.l_eng), 3);
  assert.equal(calcStreak({}, () => true), 0);

  const dadStats = computeDadStats(list, allRecords);
  assert.equal(dadStats.totalDays, 3);
  assert.equal(dadStats.sportDays, 3);
  assert.equal(dadStats.ropeCount, 2);
  assert.equal(dadStats.avgRopeRate, 160);
  assert.equal(dadStats.maxRopeRate, 170);
  assert.equal(dadStats.runDays, 1);
  assert.equal(dadStats.engDays, 2);
  assert.equal(dadStats.streak, 3);
  assert.equal(dadStats.diaryDays, 1);
  assert.equal(dadStats.wechatStudyDays, 1);
  assert.equal(dadStats.writingDoneDays, 1);
  assert.equal(dadStats.fullDays, 1);
  assert.equal(dadStats.freqItems.length, 10);
  assert.equal(dadStats.freqItems[8].label, "写日记");
  assert.equal(dadStats.freqItems[8].count, 1);
  assert.equal(dadStats.freqItems[9].label, "公众号研学");
  assert.equal(dadStats.freqItems[9].count, 1);
  assert.equal(dadStats.freqItems[1].filterKey, "l_situp");
  assert.equal(dadStats.freqItems[1].count, 1);

  const kimiStats = computeKimiStats(list, allRecords);
  assert.equal(kimiStats.sportDays, 3);
  assert.equal(kimiStats.ropeCount, 2);
  assert.equal(kimiStats.situpDays, 1);
  assert.equal(kimiStats.avgRopeRate, 150);
  assert.equal(kimiStats.maxRopeRate, 160);
  assert.equal(kimiStats.engDays, 3);
  assert.equal(kimiStats.mathDays, 2);
  assert.equal(kimiStats.recordDays, 2);
  assert.equal(kimiStats.writingDoneDays, 1);
  assert.equal(kimiStats.fullDays, 1);
  assert.equal(kimiStats.streak, 3);
  assert.equal(kimiStats.freqItems.length, 17);
  assert.equal(kimiStats.freqItems[0].filterKey, "k_rope");
  assert.equal(kimiStats.freqItems[1].filterKey, "k_situp");
  assert.equal(kimiStats.freqItems[6].label, "仰卧触肘");
  assert.equal(kimiStats.freqItems[8].label, "背单词");
  assert.equal(kimiStats.freqItems[11].label, "每日数学");
  assert.equal(kimiStats.freqItems[12].label, "独角兽写作");
  assert.equal(kimiStats.freqItems[13].label, "写日记");
  assert.equal(kimiStats.freqItems[14].label, "看独角兽公众号");
  assert.equal(kimiStats.freqItems[15].label, "看方法");
  assert.equal(kimiStats.freqItems[16].label, "写金句");

  assert.equal(filterDetailList(list, "dad", "l_rope").length, 2);
  assert.equal(filterDetailList(list, "dad", "l_situp").length, 1);
  assert.equal(filterDetailList(list, "dad", "l_run").length, 1);
  assert.equal(filterDetailList(list, "dad", "l_eng").length, 2);
  assert.equal(filterDetailList(list, "dad", "l_diary").length, 1);
  assert.equal(filterDetailList(list, "dad", "l_wechat_study").length, 1);
  assert.equal(filterDetailList(list, "kimi", "k_rope").length, 2);
  assert.equal(filterDetailList(list, "kimi", "k_situp").length, 1);
  assert.equal(filterDetailList(list, "kimi", "sport:仰卧触肘").length, 1);
  assert.equal(filterDetailList(list, "kimi", "sport:打羽毛球").length, 1);
  assert.equal(filterDetailList(list, "kimi", "k_eng").length, 3);
  assert.equal(filterDetailList(list, "kimi", "k_eng_item:背单词").length, 2);
  assert.equal(filterDetailList(list, "kimi", "k_eng_item:做练习").length, 1);
  assert.equal(filterDetailList(list, "kimi", "k_eng_item:背课文").length, 1);
  assert.equal(filterDetailList(list, "kimi", "k_math").length, 2);
  assert.equal(filterDetailList(list, "kimi", "k_record").length, 2);
  assert.equal(filterDetailList(list, "kimi", "k_record_item:写日记").length, 1);
  assert.equal(filterDetailList(list, "kimi", "k_record_item:看独角兽公众号").length, 2);
  assert.equal(filterDetailList(list, "kimi", "k_record_item:看方法").length, 1);
  assert.equal(filterDetailList(list, "kimi", "k_record_item:写金句").length, 1);
  assert.equal(filterDetailList(list, "kimi", "ALL").length, 3);
});

test("github-api: testConnection, loadYear (200 & 404), saveYear, 401 AUTH and 409 CONFLICT", async () => {
  const mockJsonResp = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return body;
    }
  });

  // 1. Missing token throws AUTH immediately
  const noTokenClient = new GitHubDataClient({ owner: "Alastair06", repo: "family-checkin-data", branch: "main", folder: "data", token: "" });
  await assert.rejects(
    () => noTokenClient.testConnection(),
    err => err instanceof GitHubApiError && err.code === "AUTH" && err.status === 401
  );

  // 2. testConnection + loadYear 200 + loadYear 404 + saveYear PUT sha
  let lastPutBody = null;
  const mockFetch = async (url, opts) => {
    if (url.endsWith("/repos/Alastair06/family-checkin-data")) {
      return mockJsonResp(200, { full_name: "Alastair06/family-checkin-data", private: true });
    }
    if (url.includes("/contents/data/2025.json")) {
      return mockJsonResp(404, { message: "Not Found" });
    }
    if (url.includes("/contents/data/2026.json") && (!opts.method || opts.method === "GET")) {
      const jsonStr = JSON.stringify({
        schema_version: 1,
        year: 2026,
        records: {
          "2026-11-29": { l_rope_done: true, l_rope_rate: 165, k_sports: ["打篮球"] }
        }
      });
      return mockJsonResp(200, {
        sha: "sha_abc_123",
        content: utf8ToBase64(jsonStr)
      });
    }
    if (url.includes("/contents/data/2026.json") && opts.method === "PUT") {
      lastPutBody = JSON.parse(opts.body);
      return mockJsonResp(200, { content: { sha: "sha_def_456" } });
    }
    return mockJsonResp(500, { message: "Unexpected URL" });
  };

  const client = new GitHubDataClient({
    owner: "Alastair06",
    repo: "family-checkin-data",
    branch: "main",
    folder: "data",
    token: "github_pat_mock"
  }, mockFetch);

  const conn = await client.testConnection();
  assert.deepEqual(conn, { fullName: "Alastair06/family-checkin-data", isPrivate: true });

  const missingYear = await client.loadYear(2025);
  assert.equal(missingYear.missing, true);
  assert.equal(missingYear.sha, null);
  assert.deepEqual(missingYear.records, {});

  const loaded2026 = await client.loadYear(2026);
  assert.equal(loaded2026.missing, false);
  assert.equal(loaded2026.sha, "sha_abc_123");
  assert.equal(loaded2026.records["2026-11-29"].l_rope_rate, 165);
  assert.deepEqual(loaded2026.records["2026-11-29"].k_sports, ["打篮球"]);

  const saved = await client.saveYear(2026, loaded2026.records, loaded2026.sha, "checkin: 2026-11-29");
  assert.equal(saved.sha, "sha_def_456");
  assert.equal(lastPutBody.sha, "sha_abc_123");
  assert.equal(lastPutBody.branch, "main");
  const decodedWritten = JSON.parse(base64ToUtf8(lastPutBody.content));
  assert.equal(decodedWritten.records["2026-11-29"].l_rope_rate, 165);

  // 3. 409 CONFLICT
  const conflictClient = new GitHubDataClient(
    { token: "mock" },
    async () => mockJsonResp(409, { message: "is at sha X but expected sha Y" })
  );
  await assert.rejects(
    () => conflictClient.saveYear(2026, {}, "old_sha", "msg"),
    err => err instanceof GitHubApiError && err.code === "CONFLICT" && err.status === 409
  );

  // 4. 403 AUTH
  const forbiddenClient = new GitHubDataClient(
    { token: "mock" },
    async () => mockJsonResp(403, { message: "Resource not accessible by personal access token" })
  );
  await assert.rejects(
    () => forbiddenClient.testConnection(),
    err => err instanceof GitHubApiError && err.code === "AUTH" && err.status === 403
  );
});

test("github-api: loadJsonFile and saveJsonFile support 200, 404, and 409", async () => {
  const mockJsonResp = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    async json() { return body; }
  });

  let savedBody = null;
  const client = new GitHubDataClient({
    owner: "Alastair06",
    repo: "family-checkin-data",
    branch: "main",
    folder: "data",
    token: "mock_token"
  }, async (url, opts) => {
    if (url.includes("missing.json")) return mockJsonResp(404, { message: "Not Found" });
    if (url.includes("unicorn-study/state.json") && (!opts.method || opts.method === "GET")) {
      return mockJsonResp(200, {
        sha: "sha_s1",
        content: utf8ToBase64(JSON.stringify({ schemaVersion: 2, updatedAt: 100, state: { soundMuted: true } }))
      });
    }
    if (url.includes("unicorn-study/state.json") && opts.method === "PUT") {
      savedBody = JSON.parse(opts.body);
      if (savedBody.sha === "stale_sha") return mockJsonResp(409, { message: "conflict" });
      return mockJsonResp(200, { content: { sha: "sha_s2" } });
    }
    return mockJsonResp(500, {});
  });

  const miss = await client.loadJsonFile("unicorn-study/missing.json");
  assert.equal(miss.missing, true);
  assert.equal(miss.data, null);

  const loaded = await client.loadJsonFile("unicorn-study/state.json");
  assert.equal(loaded.missing, false);
  assert.equal(loaded.sha, "sha_s1");
  assert.equal(loaded.data.state.soundMuted, true);

  const saved = await client.saveJsonFile("unicorn-study/state.json", { schemaVersion: 2, state: { ok: 1 } }, "sha_s1", "sync");
  assert.equal(saved.sha, "sha_s2");
  assert.equal(savedBody.sha, "sha_s1");

  await assert.rejects(
    () => client.saveJsonFile("unicorn-study/state.json", {}, "stale_sha", "sync"),
    err => err instanceof GitHubApiError && err.code === "CONFLICT" && err.status === 409
  );
});

test("study: normalize, merge union, Sanguosha offer/milestone/daily-cap, prompt and local check", () => {
  const today = "2026-12-19";
  const local = normalizeStudyState({
    wordbook: [{ id: "w1", wrongWord: "拔涉", correctWord: "跋涉", remembered: true }],
    diaryEntries: [{ id: "d1", date: today, title: "本地日记", originalText: "今天打球很开心", updatedAt: 200 }],
    sgsProgress: { unlockedIds: ["g1", "g2"], lastUnlockDate: "2026-12-18" }
  }, null, today);
  const remote = normalizeStudyState({
    wordbook: [
      { id: "w1", wrongWord: "拔涉", correctWord: "跋涉", remembered: false },
      { id: "w2", wrongWord: "以经", correctWord: "已经", remembered: false }
    ],
    diaryEntries: [
      { id: "d1", date: today, title: "旧日记", originalText: "旧", updatedAt: 100 },
      { id: "d2", date: "2026-12-18", title: "远端日记", originalText: "远端内容", updatedAt: 150 }
    ],
    sgsProgress: { unlockedIds: ["g2", "g3"], lastUnlockDate: "2026-12-17" }
  }, null, today);

  const merged = mergeStudyStates(local, remote, 200, 150, today);
  assert.equal(merged.wordbook.length, 2);
  assert.equal(merged.wordbook.find(w => w.id === "w1").remembered, true);
  assert.equal(merged.diaryEntries.length, 2);
  assert.equal(merged.diaryEntries.find(d => d.id === "d1").title, "本地日记");
  assert.deepEqual(merged.sgsProgress.unlockedIds.sort(), ["g1", "g2", "g3"]);

  // Build synthetic generals pool with 9 regular + 1 god at milestoneAt: 10
  const pool = [
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `r${i + 1}`,
      order: i + 1,
      name: `武将${i + 1}`,
      title: `称号${i + 1}`,
      faction: ["魏", "蜀", "吴", "群"][i % 4],
      isGod: false
    })),
    { id: "god10", order: 101, name: "神关羽", title: "鬼神再临", faction: "神", isGod: true, milestoneAt: 10 }
  ];

  const st = createDefaultStudyState(today);
  const firstOffer = getNextSgsOffer(st, pool, today, () => 0.4);
  assert.equal(firstOffer.mode, "offer");
  assert.equal(firstOffer.offerIds.length, 3);
  assert.equal(firstOffer.changed, true);

  // Repeat call on same day preserves persisted offerIds
  const repeatOffer = getNextSgsOffer(st, pool, today, () => 0.9);
  assert.deepEqual(repeatOffer.offerIds, firstOffer.offerIds);
  assert.equal(repeatOffer.changed, false);

  // Claim 1 general enforces daily limit
  const claim1 = claimSgsGeneral(st, firstOffer.offerIds[0], pool, today);
  assert.equal(claim1.ok, true);
  const claim2 = claimSgsGeneral(st, firstOffer.offerIds[1], pool, today);
  assert.equal(claim2.ok, false);
  assert.equal(claim2.reason, "ALREADY_CLAIMED_TODAY");
  const afterClaim = getNextSgsOffer(st, pool, today);
  assert.equal(afterClaim.mode, "unlocked");
  assert.equal(afterClaim.unlockedToday.id, firstOffer.offerIds[0]);

  // 9 unlocked triggers milestone god at #10 on next day
  st.sgsProgress.unlockedIds = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r9"];
  st.sgsProgress.lastUnlockDate = "2026-12-18";
  st.sgsProgress.todayUnlockedId = "";
  assert.equal(getPendingMilestoneGod(st, pool).id, "god10");
  assert.equal(getNextSgsOffer(st, pool, today).mode, "god");

  // Prompts & local diary check
  const p1 = buildDiaryCoachPrompt("今天我和妈妈去买菜，我很开心。", false);
  assert.match(p1, /绝不代写/);
  assert.match(p1, /今天我和妈妈去买菜/);
  const p2 = buildDiaryCoachPrompt("初稿", true, "上次点评", "修改稿");
  assert.match(p2, /二轮复评/);
  assert.match(p2, /修改稿/);

  const diag = runLocalDiaryCheck("今天和爸爸打羽毛球，我猛地跳起来扣球，真开心！", []);
  assert.equal(diag.ok, true);
  assert.ok(diag.praises.length >= 1);
  assert.ok(diag.magics.some(m => m.includes("绕一绕")));
});

test("github-api: listDirectory (200 & 404), loadBlobBase64, and saveBinaryFileBase64", async () => {
  const mockJsonResp = (status, body) => ({
    status,
    ok: status >= 200 && status < 300,
    async json() { return body; }
  });
  let lastPut = null;
  const client = new GitHubDataClient({
    owner: "Alastair06",
    repo: "family-checkin-data",
    branch: "main",
    folder: "data",
    token: "mock_token"
  }, async (url, opts) => {
    if (url.includes("/contents/unicorn-study/empty")) {
      return mockJsonResp(404, { message: "Not Found" });
    }
    if (url.includes("/contents/unicorn-study/portraits") && (!opts.method || opts.method === "GET")) {
      return mockJsonResp(200, [
        { type: "file", name: "sgs_01.jpg", path: "unicorn-study/portraits/sgs_01.jpg", sha: "sha_1", size: 1024 },
        { type: "dir", name: "backup", path: "unicorn-study/portraits/backup", sha: "sha_dir", size: 0 }
      ]);
    }
    if (url.includes("/git/blobs/sha_1")) {
      return mockJsonResp(200, { content: "YWJj\n", encoding: "base64", size: 3 });
    }
    if (url.includes("/contents/unicorn-study/portraits/sgs_01.jpg") && opts.method === "PUT") {
      lastPut = JSON.parse(opts.body);
      return mockJsonResp(200, { content: { sha: "sha_new" } });
    }
    return mockJsonResp(500, {});
  });

  const empty = await client.listDirectory("unicorn-study/empty");
  assert.deepEqual(empty, []);

  const list = await client.listDirectory(PORTRAITS_DIR);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "sgs_01.jpg");

  const blobRes = await client.loadBlobBase64("sha_1");
  assert.equal(blobRes.encoding, "base64");
  assert.equal(blobRes.size, 3);

  const saved = await client.saveBinaryFileBase64("unicorn-study/portraits/sgs_01.jpg", "YWJj", "sha_1", "upload");
  assert.equal(saved.sha, "sha_new");
  assert.equal(lastPut.sha, "sha_1");
  assert.equal(lastPut.content, "YWJj");
});

test("portraits: getPortraitMimeType, matchPortraitEntries priority, and base64ToBlob", () => {
  assert.equal(getPortraitMimeType("sgs_01.JPG"), "image/jpeg");
  assert.equal(getPortraitMimeType("曹操.jpeg"), "image/jpeg");
  assert.equal(getPortraitMimeType("神关羽.png"), "image/png");
  assert.equal(getPortraitMimeType("zhaoyun.webp"), "image/webp");
  assert.equal(getPortraitMimeType("notes.txt"), null);
  assert.equal(getPortraitMimeType(".gitkeep"), null);

  const generals = [
    { id: "sgs_01", order: 1, name: "曹操" },
    { id: "sgs_02", order: 2, name: "司马懿" },
    { id: "sgs_03", order: 3, name: "夏侯惇" },
    { id: "sgs_god_10", order: 101, name: "神关羽" }
  ];
  const files = [
    { name: "曹操.png", path: "unicorn-study/portraits/曹操.png", sha: "sha_name" },
    { name: "sgs_01.jpg", path: "unicorn-study/portraits/sgs_01.jpg", sha: "sha_id" },
    { name: "02_司马懿.webp", path: "unicorn-study/portraits/02_司马懿.webp", sha: "sha_prefix" },
    { name: "神关羽.JPG", path: "unicorn-study/portraits/神关羽.JPG", sha: "sha_god" },
    { name: "README.md", path: "unicorn-study/portraits/README.md", sha: "sha_md" },
    { name: "不存在武将.png", path: "unicorn-study/portraits/不存在武将.png", sha: "sha_x" }
  ];

  const matched = matchPortraitEntries(files, generals);
  assert.equal(matched.size, 3);
  // id match takes priority over Chinese name match
  assert.equal(matched.get("sgs_01").sha, "sha_id");
  assert.equal(matched.get("sgs_01").mime, "image/jpeg");
  // prefix + name match
  assert.equal(matched.get("sgs_02").sha, "sha_prefix");
  assert.equal(matched.get("sgs_02").mime, "image/webp");
  // exact Chinese name match
  assert.equal(matched.get("sgs_god_10").sha, "sha_god");
  assert.equal(matched.has("sgs_03"), false);

  const blob = base64ToBlob("YWJj", "image/jpeg");
  assert.equal(blob.size, 3);
  assert.equal(blob.type, "image/jpeg");

  // GIF + imgId matching for Stone Age pets
  assert.equal(getPortraitMimeType("100250.GIF"), "image/gif");
  const saMatched = matchPortraitEntries(
    [{ name: "100250.gif", path: `${STONE_AGE_PORTRAITS_DIR}/100250.gif`, sha: "sha_gif_1" }],
    [{ id: "sa_001", name: "乌力", imgId: 100250 }],
    STONE_AGE_PORTRAITS_DIR
  );
  assert.equal(saMatched.get("sa_001").mime, "image/gif");
  assert.equal(saMatched.get("sa_001").sha, "sha_gif_1");
});

test("stone-age: staged version unlocks, 3-pick offer, milestone guarantee, daily cap, and merge", () => {
  const versions = [
    { id: "v25", name: "2.5 精灵王传说", shortName: "2.5 经典", unlockNextAt: 15 },
    { id: "v30", name: "3.0 伊甸新大陆", shortName: "3.0 伊甸", unlockNextAt: 15 },
    { id: "v40", name: "4.0 新九大家族", shortName: "4.0 家族", unlockNextAt: 8 },
    { id: "v50", name: "5.0 宠物进化史", shortName: "5.0 融合", unlockNextAt: 0 }
  ];
  const makePets = (ver, count) => Array.from({ length: count }, (_, i) => ({
    id: `${ver}_${i + 1}`,
    order: i + 1,
    name: `${ver}宠${i + 1}`,
    version: ver,
    raceId: i % 5,
    raceName: `系${i % 5}`,
    isHighlight: i === count - 1,
    source: `${ver} 测试来源`,
    elements: { earth: 50, water: 50, fire: 0, wind: 0 }
  }));
  const pets = [...makePets("v25", 16), ...makePets("v30", 16), ...makePets("v40", 9), ...makePets("v50", 5)];
  const today = "2026-12-20";

  const prog = createEmptyStoneAgeProgress();
  let st = getVersionUnlockStatus(prog, pets, versions);
  assert.equal(st[0].isOpen, true);
  assert.equal(st[1].isOpen, false);
  assert.equal(st[1].prevMissing, 15);

  // Unlock 15 in v25 opens v30, but keeps v40 locked
  prog.unlockedIds = makePets("v25", 15).map(p => p.id);
  st = getVersionUnlockStatus(prog, pets, versions);
  assert.equal(st[1].isOpen, true);
  assert.equal(st[2].isOpen, false);

  // Test offer & daily cap
  const offer = getNextStoneAgeOffer(prog, pets, versions, today, () => 0.3);
  assert.equal(offer.mode, "offer");
  assert.ok(offer.offerIds.length >= 1);
  const c1 = claimStoneAgePet(prog, offer.offerIds[0], pets, today);
  assert.equal(c1.ok, true);
  const c2 = claimStoneAgePet(prog, offer.offerIds[0], pets, today);
  assert.equal(c2.ok, false);
  assert.equal(c2.reason, "ALREADY_CLAIMED_TODAY");
  assert.equal(getNextStoneAgeOffer(prog, pets, versions, today).mode, "unlocked");

  // 10th catch silently guarantees a highlight pet when available
  const mileProg = createEmptyStoneAgeProgress();
  mileProg.unlockedIds = makePets("v25", 9).map(p => p.id);
  const mileOffer = getNextStoneAgeOffer(mileProg, pets, versions, today, () => 0.5);
  assert.ok(mileOffer.offerIds.some(id => Boolean(pets.find(p => p.id === id).isHighlight)));

  // Format elements
  assert.equal(formatElementsText({ earth: 0, water: 100, fire: 0, wind: 0 }), "纯水 100");
  assert.equal(formatElementsText({ earth: 0, water: 0, fire: 80, wind: 20 }), "火 80 · 风 20");

  // Union merge
  const merged = mergeStoneAgeProgress(
    { unlockedIds: ["v25_1", "v25_2"], lastUnlockDate: "2026-12-20", activeVersion: "v30" },
    { unlockedIds: ["v25_2", "v25_3"], lastUnlockDate: "2026-12-19", activeVersion: "v25" },
    true
  );
  assert.deepEqual(merged.unlockedIds.sort(), ["v25_1", "v25_2", "v25_3"]);
  assert.equal(merged.activeVersion, "v30");
});

test("stone-age: authentic gmsv formula and stone_age_pets.js integrity (SPEC-011)", () => {
  // Exact benchmark checks
  const redDragon = calcStoneAgeStats(24, 38, 16, 20, 26);
  assert.deepEqual(redDragon.growth.total, [4.53, 5.25]);
  assert.deepEqual(redDragon.lv1.hp, [43, 54]);
  assert.deepEqual(redDragon.lv1.atk, [10, 13]);

  const mechaRex = calcStoneAgeStats(23, 35, 25, 21, 28);
  assert.deepEqual(mechaRex.growth.total, [4.72, 5.42]);
  assert.deepEqual(mechaRex.lv1.hp, [47, 59]);

  const whiteTiger = calcStoneAgeStats(27, 43, 19, 28, 30);
  assert.deepEqual(whiteTiger.growth.total, [5.25, 5.95]);
  assert.deepEqual(whiteTiger.lv1.hp, [58, 71]);

  assert.equal(formatRange([4.53, 5.25], 2), "4.53 ~ 5.25");
  assert.equal(formatRange([43, 54], 0), "43 ~ 54");

  // Full dataset audit
  const dataPath = new URL("../data/stone_age_pets.js", import.meta.url);
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(dataPath, "utf8"), ctx);
  const races = ctx.window.UNICORN_DATA.stoneAgeRaces;
  const allPets = ctx.window.UNICORN_DATA.stoneAgePets;

  assert.equal(allPets.length, 389);
  for (const r of Object.values(races)) {
    assert.equal(r.skills, undefined, `race ${r.name} should not contain fabricated skills`);
  }

  for (const p of allPets) {
    assert.equal(p.tier, undefined, `${p.id} should not retain legacy tier field`);
    assert.equal(p.obtainType, undefined, `${p.id} should not retain legacy obtainType field`);
    assert.equal(p.origin, undefined, `${p.id} should not retain legacy origin field`);
    assert.ok(typeof p.source === "string" && p.source.trim().length > 0, `${p.id} missing concrete source`);
    assert.ok(typeof p.initnum === "number" && p.initnum > 0, `${p.id} missing valid initnum`);
    for (const k of ["total", "hp", "atk", "def", "agi"]) {
      assert.ok(Array.isArray(p.growth[k]) && p.growth[k][0] <= p.growth[k][1], `${p.id} invalid growth.${k}`);
    }
    for (const k of ["hp", "atk", "def", "agi"]) {
      assert.ok(Array.isArray(p.lv1[k]) && p.lv1[k][0] <= p.lv1[k][1], `${p.id} invalid lv1.${k}`);
    }
  }

  // Verified alias & concrete source checks
  const byId = new Map(allPets.map(p => [p.id, p]));
  assert.equal(byId.get("sa_157").alias, "绿人龙");
  assert.equal(byId.get("sa_158").alias, "蓝人龙");
  assert.equal(byId.get("sa_198").alias, "水暴龙");
  assert.equal(byId.get("sa_270").alias, "地年兽");
  assert.equal(byId.get("sa_271").alias, "水年兽");
  assert.equal(byId.get("sa_272").alias, "火年兽");
  assert.equal(byId.get("sa_273").alias, "风年兽");
  assert.equal(byId.get("sa_194").exclusiveSkill.name, "一击必杀改（T 字技）");
  assert.equal(byId.get("sa_160").exclusiveSkill, undefined);
  assert.match(byId.get("sa_001").source, /萨伊那斯/);
  assert.match(byId.get("sa_160").source, /吉鲁岛/);
  assert.match(byId.get("sa_194").source, /五转/);
  assert.match(byId.get("sa_269").source, /白虎/);
  assert.match(byId.get("sa_270").source, /四大年兽/);
  assert.match(byId.get("sa_349").source, /融合/);
});
