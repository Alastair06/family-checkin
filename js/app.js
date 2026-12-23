/**
 * 家庭每日打卡主控制器：串联状态管理、GitHub 私有仓库读写、左右分屏统计与明细钻取。
 */
import { getTodayLocalDate, shiftDateStr, escapeHtml } from "./utils.js";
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
  isLWritingAllDone,
  isDadAllDone,
  isKimiAllDone
} from "./schema.js";
import { computeDadStats, computeKimiStats, filterDetailList } from "./stats.js";
import { GitHubDataClient, GitHubApiError } from "./github-api.js";
import { createStudyController, LEGACY_SYNC_CONFIG_KEY } from "./study.js";

const STORAGE_KEY = "fc_github_config_v1";

const CHECK_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
const CHEVRON_SM = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

// 应用核心状态
let config = loadStoredConfig();
let client = config.token ? new GitHubDataClient(config) : null;
let yearCache = {}; // { [year]: { records: {...}, sha: string|null } }
let currentDate = getTodayLocalDate();
let formState = createEmptyRecord(currentDate);
let savedSnapshot = JSON.stringify(formState);
let isLoading = false;
let isSaving = false;

let statsSelectedMonth = currentDate.slice(0, 7);
let statsViewMode = "overview";
let detailMember = "dad";
let detailItemFilter = "ALL";

let studyCtrl = null;

function loadStoredConfig() {
  const defaults = {
    owner: "Alastair06",
    repo: "family-checkin-data",
    branch: "main",
    folder: "data",
    token: ""
  };
  let cfg = { ...defaults };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) cfg = { ...defaults, ...JSON.parse(raw) };
  } catch (_) {}

  // 同源兜底迁移：若主打卡未配 Token，但旧版独角兽书房存有 Token，则自动复用迁移
  if (!cfg.token) {
    try {
      const legacyRaw = localStorage.getItem(LEGACY_SYNC_CONFIG_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        if (legacy && typeof legacy.token === "string" && legacy.token.trim()) {
          cfg.token = legacy.token.trim();
          if (legacy.owner) cfg.owner = String(legacy.owner).trim();
          if (legacy.repo) cfg.repo = String(legacy.repo).trim();
          if (legacy.branch) cfg.branch = String(legacy.branch).trim();
          localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
        }
      }
    } catch (_) {}
  }
  return cfg;
}

const OFFLINE_TODAY_WRITING_KEY = "fc_offline_today_writing_v1";

function loadOfflineTodayWriting(todayStr) {
  try {
    const raw = localStorage.getItem(OFFLINE_TODAY_WRITING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.date === todayStr && Array.isArray(parsed.items)) {
      return normalizeKRecordItems(parsed.items);
    }
  } catch (_) {}
  return null;
}

function saveOfflineTodayWriting(todayStr, items) {
  try {
    localStorage.setItem(OFFLINE_TODAY_WRITING_KEY, JSON.stringify({
      date: todayStr,
      items: normalizeKRecordItems(items)
    }));
  } catch (_) {}
}

function getTodayLiveRecord() {
  const today = getTodayLocalDate();
  if (client) {
    if (currentDate === today) {
      return formState;
    }
    const yKey = today.slice(0, 4);
    const bucket = yearCache[yKey];
    const existing = bucket && bucket.records ? bucket.records[today] : null;
    return existing ? normalizeRecord(existing, today) : createEmptyRecord(today);
  }
  const yKey = today.slice(0, 4);
  const bucket = yearCache[yKey];
  const existing = bucket && bucket.records ? bucket.records[today] : null;
  const base = existing ? normalizeRecord(existing, today) : createEmptyRecord(today);
  const cachedItems = loadOfflineTodayWriting(today);
  if (cachedItems) base.k_record_items = cachedItems;
  return base;
}

async function saveDateRecordToCloud(targetDate, recObj) {
  if (!client) return;
  const yKey = targetDate.slice(0, 4);
  const bucket = yearCache[yKey] || { records: {}, sha: null };
  const nextRecords = { ...bucket.records, [targetDate]: normalizeRecord(recObj, targetDate) };
  try {
    const res = await client.saveYear(yKey, nextRecords, bucket.sha, `checkin: sync ${targetDate}`);
    yearCache[yKey] = { records: res.payload.records, sha: res.sha };
    if (targetDate === currentDate) {
      formState = cloneRecord(res.payload.records[targetDate]);
      savedSnapshot = JSON.stringify(formState);
      syncFormFromState();
    }
    refreshMonthOptions();
  } catch (err) {
    if (err instanceof GitHubApiError && err.code === "CONFLICT") {
      const latest = await client.loadYear(yKey);
      const merged = { ...latest.records, [targetDate]: normalizeRecord(recObj, targetDate) };
      const retryRes = await client.saveYear(yKey, merged, latest.sha, `checkin: merge ${targetDate}`);
      yearCache[yKey] = { records: retryRes.payload.records, sha: retryRes.sha };
      if (targetDate === currentDate) {
        formState = cloneRecord(retryRes.payload.records[targetDate]);
        savedSnapshot = JSON.stringify(formState);
        syncFormFromState();
      }
      refreshMonthOptions();
    } else {
      showToast(err.message || "自动同步今日打卡失败，请手动保存", "warn", 2600);
    }
  }
}

async function setTodayWritingItem(itemName, done) {
  if (!K_RECORD_ITEMS.includes(itemName)) return;
  const today = getTodayLocalDate();
  const base = cloneRecord(getTodayLiveRecord());
  const set = new Set(Array.isArray(base.k_record_items) ? base.k_record_items : []);
  const had = set.has(itemName);
  if (done) set.add(itemName);
  else set.delete(itemName);
  if (had === done) return;

  base.k_record_items = K_RECORD_ITEMS.filter(it => set.has(it));

  const yKey = today.slice(0, 4);
  if (!yearCache[yKey]) yearCache[yKey] = { records: {}, sha: null };
  yearCache[yKey].records[today] = normalizeRecord(base, today);

  if (currentDate === today) {
    formState = cloneRecord(base);
    syncFormFromState();
  }
  if (client) {
    await saveDateRecordToCloud(today, base);
  } else {
    saveOfflineTodayWriting(today, base.k_record_items);
    showToast(`已本机记录「${itemName}」，授权云端后自动同步`, "default", 2000);
  }
}

async function flushPendingCheckinIfToday() {
  if (!client) return;
  const today = getTodayLocalDate();
  if (currentDate === today && isFormDirty()) {
    await saveDateRecordToCloud(today, formState);
  }
}

function saveStoredConfig(nextCfg) {
  config = nextCfg;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextCfg));
  } catch (_) {}
  client = config.token ? new GitHubDataClient(config) : null;
}

function getAllRecordsMap() {
  const merged = {};
  for (const bucket of Object.values(yearCache)) {
    Object.assign(merged, bucket.records || {});
  }
  return merged;
}

// 通知胶囊
let toastTimer = null;
function showToast(msg, variant = "default", duration = 2400) {
  const el = document.getElementById("notchToast");
  const txt = document.getElementById("notchText");
  el.className = "notch-toast show" + (variant !== "default" ? " " + variant : "");
  txt.textContent = msg;
  clearTimeout(toastTimer);
  if (duration > 0) {
    toastTimer = setTimeout(() => el.classList.remove("show"), duration);
  }
}

function showAlert(msg) {
  const bar = document.getElementById("globalAlertBar");
  document.getElementById("globalAlertText").textContent = msg;
  bar.classList.add("show");
}

function hideAlert() {
  document.getElementById("globalAlertBar").classList.remove("show");
}

function updateConnectionBadge(connected, labelText) {
  const badge = document.getElementById("connBadge");
  badge.classList.toggle("connected", connected);
  badge.classList.toggle("locked", !connected);
  document.getElementById("connBadgeText").textContent = labelText;
}

function updateLockVisibility() {
  const hasToken = Boolean(config.token);
  document.getElementById("checkinLockPane").style.display = hasToken ? "none" : "block";
  document.getElementById("statsLockPane").style.display = hasToken ? "none" : "block";

  if (!hasToken) {
    document.getElementById("checkinSkeleton").classList.remove("show");
    document.getElementById("checkinMainPane").style.display = "none";
    document.getElementById("statsMainPane").style.display = "none";
    updateConnectionBadge(false, "待解锁授权");
    return false;
  }

  document.getElementById("checkinSkeleton").classList.toggle("show", isLoading);
  document.getElementById("checkinMainPane").style.display = isLoading ? "none" : "block";
  document.getElementById("statsMainPane").style.display = isLoading ? "none" : "block";
  return true;
}

async function ensureYearLoaded(year, forceRefresh = false) {
  if (!client) return null;
  const yKey = String(year);
  if (!forceRefresh && yearCache[yKey]) {
    return yearCache[yKey];
  }
  const data = await client.loadYear(yKey);
  yearCache[yKey] = data;
  return data;
}

async function bootstrapWorkspace(forceRefresh = false) {
  if (!updateLockVisibility()) return;
  hideAlert();
  isLoading = true;
  updateLockVisibility();

  try {
    const year = currentDate.slice(0, 4);
    await Promise.all([
      ensureYearLoaded(year, forceRefresh),
      studyCtrl ? studyCtrl.syncFromCloud({ silent: true }) : Promise.resolve()
    ]);
    updateConnectionBadge(true, "已连私有库");
    loadDateIntoForm(currentDate);
    refreshMonthOptions();
    renderStats();
    if (studyCtrl) studyCtrl.onTodayRecordChanged();
  } catch (err) {
    updateConnectionBadge(false, "连接异常");
    if (err instanceof GitHubApiError && err.code === "AUTH") {
      showAlert("Token 鉴权失败，请检查授权设置中的 Fine-grained Token 权限。");
    } else {
      showAlert(err.message || "拉取云端数据失败，请检查网络后重试。");
    }
  } finally {
    isLoading = false;
    updateLockVisibility();
  }
}

// Tab 导航
document.querySelectorAll(".nav-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    if (target === "stats") {
      statsViewMode = "overview";
      detailItemFilter = "ALL";
    }
    switchTab(target);
  });
});

document.getElementById("btnLockToSettings").addEventListener("click", () => switchTab("settings"));
document.getElementById("btnStatsToSettings").addEventListener("click", () => switchTab("settings"));
document.getElementById("btnRetrySync").addEventListener("click", () => bootstrapWorkspace(true));
document.getElementById("btnGoStudyFromCheckin")?.addEventListener("click", () => switchTab("study"));

function switchTab(tabName) {
  document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".view-section").forEach(sec => sec.classList.toggle("active", sec.id === "view-" + tabName));
  if (tabName === "stats" && config.token && !isLoading) {
    refreshMonthOptions();
    renderStats();
  }
  if (tabName === "study" && studyCtrl) {
    studyCtrl.onTodayRecordChanged();
  }
}

// 脏状态与日期切换保护
function isFormDirty() {
  return JSON.stringify(formState) !== savedSnapshot;
}

function updateDirtyUI() {
  const dirty = isFormDirty();
  document.getElementById("dirtyBadge").classList.toggle("show", dirty);
  document.getElementById("saveBtnLabel").textContent = isSaving
    ? "提交保存中..."
    : (dirty ? "保存当日打卡（待提交）" : "保存当日打卡");
}

function confirmDiscardIfDirty() {
  if (!isFormDirty()) return true;
  return window.confirm(`当前 ${currentDate} 有尚未保存的修改，是否放弃这些更改并继续切换？`);
}

async function selectDateAndLoad(targetDate) {
  if (!targetDate) return;
  const targetYear = targetDate.slice(0, 4);
  if (client && !yearCache[targetYear]) {
    showToast(`正在加载 ${targetYear} 年数据...`, "default", 0);
    try {
      await ensureYearLoaded(targetYear);
      showToast(`${targetYear} 年数据已加载`, "success", 1400);
    } catch (err) {
      showToast(err.message || "加载跨年记录失败", "error", 2800);
      document.getElementById("datePicker").value = currentDate;
      return;
    }
  }
  loadDateIntoForm(targetDate);
}

function loadDateIntoForm(dateStr) {
  currentDate = dateStr;
  const picker = document.getElementById("datePicker");
  picker.value = dateStr;
  document.getElementById("checkinDateTitle").textContent = `${dateStr} 家庭打卡`;

  const yKey = dateStr.slice(0, 4);
  const bucket = yearCache[yKey];
  const existing = bucket && bucket.records ? bucket.records[dateStr] : null;
  formState = existing ? cloneRecord(normalizeRecord(existing, dateStr)) : createEmptyRecord(dateStr);
  savedSnapshot = JSON.stringify(formState);
  syncFormFromState();
}

const datePickerEl = document.getElementById("datePicker");
datePickerEl.addEventListener("change", () => {
  const next = datePickerEl.value;
  if (!next || next === currentDate) return;
  if (!confirmDiscardIfDirty()) {
    datePickerEl.value = currentDate;
    return;
  }
  selectDateAndLoad(next);
});

document.getElementById("todayBtn").addEventListener("click", () => {
  const today = getTodayLocalDate();
  if (today === currentDate) {
    showToast("当前已在今天", "default", 1500);
    return;
  }
  if (!confirmDiscardIfDirty()) return;
  selectDateAndLoad(today);
});

document.getElementById("prevDayBtn").addEventListener("click", () => {
  if (!confirmDiscardIfDirty()) return;
  selectDateAndLoad(shiftDateStr(currentDate, -1));
});

document.getElementById("nextDayBtn").addEventListener("click", () => {
  if (!confirmDiscardIfDirty()) return;
  selectDateAndLoad(shiftDateStr(currentDate, 1));
});

// ==================== 爸爸与 Kimi 交互控制 ====================
const COUNT_CONTROLS = [
  { btnId: "btnLRope", inputId: "lRopeRate", stepAttr: "data-rope-step", doneKey: "l_rope_done", countKey: "l_rope_rate", label: "跳绳", defaultVal: DEFAULT_ROPE_RATE },
  { btnId: "btnLSitup", inputId: "lSitupCount", stepAttr: "data-l-situp-step", doneKey: "l_situp", countKey: "l_situp_count", label: "仰卧起坐", defaultVal: DEFAULT_L_SITUP_COUNT },
  { btnId: "btnKRope", inputId: "kRopeRate", stepAttr: "data-k-rope-step", doneKey: "k_rope_done", countKey: "k_rope_rate", label: "跳绳", defaultVal: DEFAULT_ROPE_RATE },
  { btnId: "btnKSitup", inputId: "kSitupCount", stepAttr: "data-k-situp-step", doneKey: "k_situp", countKey: "k_situp_count", label: "仰卧起坐", defaultVal: DEFAULT_K_SITUP_COUNT }
];

function setupCountControl(ctrl) {
  const { btnId, inputId, stepAttr, doneKey, countKey, defaultVal } = ctrl;
  document.getElementById(btnId).addEventListener("click", () => {
    formState[doneKey] = !formState[doneKey];
    if (formState[doneKey] && (!formState[countKey] || formState[countKey] <= 0)) {
      formState[countKey] = defaultVal;
    }
    syncFormFromState();
  });

  document.querySelectorAll(`[${stepAttr}]`).forEach(btn => {
    btn.addEventListener("click", () => {
      const step = parseInt(btn.getAttribute(stepAttr), 10) || 0;
      const base = Number(formState[countKey]) || 0;
      const nextVal = Math.max(0, base + step);
      formState[countKey] = nextVal;
      formState[doneKey] = nextVal > 0;
      syncFormFromState();
    });
  });

  const inputEl = document.getElementById(inputId);
  inputEl.addEventListener("input", (e) => {
    const raw = e.target.value.trim();
    if (raw === "") {
      formState[countKey] = 0;
      formState[doneKey] = false;
      updateCountVisual(ctrl);
      updateDerivedBadges();
      updateDirtyUI();
      return;
    }
    const val = Math.max(0, parseInt(raw, 10) || 0);
    formState[countKey] = val;
    formState[doneKey] = val > 0;
    updateCountVisual(ctrl);
    updateDerivedBadges();
    updateDirtyUI();
  });

  inputEl.addEventListener("blur", (e) => {
    if (e.target.value.trim() === "") {
      e.target.value = "0";
    }
  });
}

COUNT_CONTROLS.forEach(setupCountControl);

document.querySelectorAll("#lExerciseGrid .exercise-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.lEx;
    formState[key] = !formState[key];
    syncFormFromState();
  });
});

const MULTI_SELECT_GRIDS = [
  { selector: "#kSportGrid .exercise-btn", attr: "data-k-sport", stateKey: "k_sports" },
  { selector: "#kEngGrid .exercise-btn", attr: "data-k-eng", stateKey: "k_eng_items" },
  { selector: "#kRecordGrid .exercise-btn", attr: "data-k-record", stateKey: "k_record_items" }
];

MULTI_SELECT_GRIDS.forEach(({ selector, attr, stateKey }) => {
  document.querySelectorAll(selector).forEach(btn => {
    btn.addEventListener("click", () => {
      const item = btn.getAttribute(attr);
      const list = formState[stateKey];
      const idx = list.indexOf(item);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(item);
      syncFormFromState();
    });
  });
});

function bindToggle(btnId, key) {
  document.getElementById(btnId).addEventListener("click", () => {
    formState[key] = !formState[key];
    syncFormFromState();
  });
}

bindToggle("btnLEnglish", "l_eng");
bindToggle("btnLDiary", "l_diary");
bindToggle("btnLWechatStudy", "l_wechat_study");
bindToggle("btnKMath", "k_math");

const inputMap = [
  ["lEngTopic", "l_eng_topic", "l_eng", "btnLEnglish"],
  ["lWechatTopic", "l_wechat_topic", "l_wechat_study", "btnLWechatStudy"],
  ["kMathTopic", "k_math_topic", "k_math", "btnKMath"]
];

inputMap.forEach(([id, key, toggleKey, toggleBtnId]) => {
  document.getElementById(id).addEventListener("input", (e) => {
    const val = e.target.value;
    formState[key] = val;
    if (val.trim().length > 0 && !formState[toggleKey]) {
      formState[toggleKey] = true;
      if (toggleBtnId === "btnLWechatStudy") {
        updateExerciseToggleVisual("btnLWechatStudy", true, "公众号研学");
      } else {
        updateToggleVisual(toggleBtnId, true);
      }
    }
    updateDerivedBadges();
    updateDirtyUI();
  });
});

function updateExerciseToggleVisual(btnId, active, label) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.classList.toggle("checked", active);
  btn.innerHTML = active ? `${CHECK_SVG}<span>${label}</span>` : `<span>${label}</span>`;
}

function updateCountVisual({ btnId, doneKey, countKey, label }) {
  const btn = document.getElementById(btnId);
  const active = isRopeValid(formState, doneKey, countKey);
  btn.classList.toggle("checked", active);
  btn.innerHTML = active ? `${CHECK_SVG}<span>${label}已打卡</span>` : `<span>${label}</span>`;
}

function updateToggleVisual(btnId, active) {
  const btn = document.getElementById(btnId);
  btn.classList.toggle("checked", active);
  btn.innerHTML = active ? CHECK_SVG + "<span>已打卡</span>" : "<span>点击打卡</span>";
}

function updateStatusBadge(badgeId, active) {
  const badge = document.getElementById(badgeId);
  badge.classList.toggle("checked", active);
  badge.innerHTML = active ? CHECK_SVG + "<span>已打卡</span>" : "<span>未打卡</span>";
}

function updateDerivedBadges() {
  const lSportDone = isLSportDone(formState);
  updateStatusBadge("lSportBadge", lSportDone);

  const kSportDone = isKSportDone(formState);
  updateStatusBadge("kSportBadge", kSportDone);

  const kEngDone = isKEngDone(formState);
  updateStatusBadge("kEngBadge", kEngDone);

  const wp = getKWritingProgress(formState);
  const kWritingAllDone = wp.isDone;
  const kRecBadge = document.getElementById("kRecordBadge");
  if (kRecBadge) {
    kRecBadge.classList.toggle("checked", kWritingAllDone);
    if (kWritingAllDone) {
      kRecBadge.innerHTML = CHECK_SVG + "<span>已打卡</span>";
    } else if (wp.totalDone > 0) {
      const tip = wp.hasDiary
        ? `进阶 ${wp.electiveCount}/${wp.electiveRequired}`
        : (wp.electiveCount >= wp.electiveRequired ? "差写日记" : `差日记 · 进阶 ${wp.electiveCount}/${wp.electiveRequired}`);
      kRecBadge.innerHTML = `<span>${tip}</span>`;
    } else {
      kRecBadge.innerHTML = "<span>未打卡</span>";
    }
  }

  const lWritingCount = (formState.l_diary ? 1 : 0) + (formState.l_wechat_study ? 1 : 0);
  const lWritingAllDone = isLWritingAllDone(formState);
  const lWritingBadge = document.getElementById("lWritingBadge");
  if (lWritingBadge) {
    lWritingBadge.classList.toggle("checked", lWritingAllDone);
    if (lWritingAllDone) {
      lWritingBadge.innerHTML = CHECK_SVG + "<span>已打卡</span>";
    } else if (lWritingCount > 0) {
      lWritingBadge.innerHTML = `<span>已完成 ${lWritingCount}/2</span>`;
    } else {
      lWritingBadge.innerHTML = "<span>未打卡</span>";
    }
  }

  const lCount = (lSportDone ? 1 : 0) + (formState.l_eng ? 1 : 0) + (lWritingAllDone ? 1 : 0);
  const lPill = document.getElementById("lProgressPill");
  lPill.textContent = `已完成 ${lCount} / 3 项`;
  lPill.classList.toggle("all-done", lCount === 3);

  // Kimi 顶部进度反映三科学习全勤口径（英语 / 数学 / 独角兽写作达标）
  const kCount = (kEngDone ? 1 : 0) + (formState.k_math ? 1 : 0) + (kWritingAllDone ? 1 : 0);
  const kPill = document.getElementById("kProgressPill");
  kPill.textContent = `三科已完成 ${kCount} / 3 项`;
  kPill.classList.toggle("all-done", kCount === 3);

  if (studyCtrl) {
    studyCtrl.onTodayRecordChanged();
  }
}

function syncFormFromState() {
  COUNT_CONTROLS.forEach((ctrl) => {
    updateCountVisual(ctrl);
    document.getElementById(ctrl.inputId).value = formState[ctrl.countKey] ?? ctrl.defaultVal;
  });

  document.querySelectorAll("#lExerciseGrid .exercise-btn").forEach(btn => {
    const key = btn.dataset.lEx;
    const ex = L_TOGGLE_EXERCISES.find(item => item.key === key);
    if (!ex) return;
    const active = Boolean(formState[key]);
    btn.classList.toggle("checked", active);
    btn.innerHTML = active ? `${CHECK_SVG}<span>${ex.label}</span>` : `<span>${ex.label}</span>`;
  });

  MULTI_SELECT_GRIDS.forEach(({ selector, attr, stateKey }) => {
    const selected = Array.isArray(formState[stateKey]) ? formState[stateKey] : [];
    document.querySelectorAll(selector).forEach(btn => {
      const label = btn.getAttribute(attr);
      const active = selected.includes(label);
      btn.classList.toggle("checked", active);
      btn.innerHTML = active ? `${CHECK_SVG}<span>${label}</span>` : `<span>${label}</span>`;
    });
  });

  updateToggleVisual("btnLEnglish", Boolean(formState.l_eng));
  updateExerciseToggleVisual("btnLDiary", Boolean(formState.l_diary), "写日记");
  updateExerciseToggleVisual("btnLWechatStudy", Boolean(formState.l_wechat_study), "公众号研学");
  updateToggleVisual("btnKMath", Boolean(formState.k_math));

  inputMap.forEach(([id, key]) => {
    document.getElementById(id).value = formState[key] ?? "";
  });

  updateDerivedBadges();
  updateDirtyUI();
}

// ==================== 提交保存至私有库（含 409 冲突自动拉取合并恢复） ====================
document.getElementById("saveCheckinBtn").addEventListener("click", async () => {
  if (!client || isSaving) return;

  const yKey = currentDate.slice(0, 4);
  const saveBtn = document.getElementById("saveCheckinBtn");
  isSaving = true;
  saveBtn.disabled = true;
  updateDirtyUI();
  showToast(`正在同步 ${currentDate} 至私有仓库...`, "default", 0);

  try {
    const bucket = yearCache[yKey] || { records: {}, sha: null };
    const nextRecords = { ...bucket.records, [currentDate]: normalizeRecord(formState, currentDate) };
    const res = await client.saveYear(yKey, nextRecords, bucket.sha, `checkin: ${currentDate}`);
    yearCache[yKey] = { records: res.payload.records, sha: res.sha };
    formState = cloneRecord(res.payload.records[currentDate]);
    savedSnapshot = JSON.stringify(formState);
    hideAlert();
    refreshMonthOptions();
    showToast(`${currentDate} 已保存并提交私有仓库`, "success", 2600);
  } catch (err) {
    if (err instanceof GitHubApiError && err.code === "CONFLICT") {
      // 自动拉取最新远端版本并仅合并当前编辑日期，询问后重提交或提示
      showToast("检测到云端更新，正在拉取最新数据合并...", "warn", 0);
      try {
        const latest = await client.loadYear(yKey);
        const mergedRecords = { ...latest.records, [currentDate]: normalizeRecord(formState, currentDate) };
        const retryRes = await client.saveYear(yKey, mergedRecords, latest.sha, `checkin: merge ${currentDate}`);
        yearCache[yKey] = { records: retryRes.payload.records, sha: retryRes.sha };
        formState = cloneRecord(retryRes.payload.records[currentDate]);
        savedSnapshot = JSON.stringify(formState);
        hideAlert();
        refreshMonthOptions();
        showToast(`${currentDate} 已自动合并远端改动并保存成功`, "success", 2800);
      } catch (retryErr) {
        showAlert(retryErr.message || "并发冲突自动合并失败，请刷新同步后重试。");
        showToast("保存失败，请查看顶部提醒", "error", 2800);
      }
    } else {
      showAlert(err.message || "保存失败，请检查网络连接或 Token 权限。");
      showToast("保存失败，请检查设置或网络", "error", 2800);
    }
  } finally {
    isSaving = false;
    saveBtn.disabled = false;
    updateDirtyUI();
  }
});

// ==================== 统计看板渲染 ====================
function refreshMonthOptions() {
  const allRecords = getAllRecordsMap();
  const months = new Set([getTodayLocalDate().slice(0, 7)]);
  Object.keys(allRecords).forEach(d => {
    if (d.length >= 7) months.add(d.slice(0, 7));
  });
  const sorted = Array.from(months).sort((a, b) => b.localeCompare(a));
  if (statsSelectedMonth !== "ALL" && !months.has(statsSelectedMonth)) {
    statsSelectedMonth = sorted[0] || "ALL";
  }

  const optsHtml = `<option value="ALL">全部月份</option>` + sorted.map(m => {
    const [y, mm] = m.split("-");
    return `<option value="${escapeHtml(m)}">${escapeHtml(y)}年${parseInt(mm, 10)}月</option>`;
  }).join("");

  const s1 = document.getElementById("monthFilter");
  const s2 = document.getElementById("detailMonthFilter");
  s1.innerHTML = optsHtml;
  s2.innerHTML = optsHtml;
  s1.value = statsSelectedMonth;
  s2.value = statsSelectedMonth;
}

document.getElementById("monthFilter").addEventListener("change", (e) => {
  handleMonthChange(e.target.value);
});

document.getElementById("detailMonthFilter").addEventListener("change", (e) => {
  handleMonthChange(e.target.value);
});

async function handleMonthChange(nextMonth) {
  statsSelectedMonth = nextMonth;
  document.getElementById("monthFilter").value = nextMonth;
  document.getElementById("detailMonthFilter").value = nextMonth;

  if (nextMonth !== "ALL") {
    const yKey = nextMonth.slice(0, 4);
    if (client && !yearCache[yKey]) {
      try {
        await ensureYearLoaded(yKey);
      } catch (err) {
        showToast(err.message || "加载年份数据失败", "error", 2400);
      }
    }
  }
  renderStats();
}

function openDetailView(member, filterItem = "ALL") {
  detailMember = member;
  detailItemFilter = filterItem;
  statsViewMode = "detail";
  renderStats();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.getElementById("btnOpenDadDetail").addEventListener("click", () => openDetailView("dad", "ALL"));
document.getElementById("btnOpenKimiDetail").addEventListener("click", () => openDetailView("kimi", "ALL"));
document.getElementById("btnBackToOverview").addEventListener("click", () => {
  statsViewMode = "overview";
  detailItemFilter = "ALL";
  renderStats();
});
document.getElementById("btnSwitchMemberDetail").addEventListener("click", () => {
  openDetailView(detailMember === "dad" ? "kimi" : "dad", "ALL");
});

function renderStats() {
  if (!config.token) return;

  const overviewEl = document.getElementById("statsOverviewPane");
  const detailEl = document.getElementById("statsDetailPane");
  overviewEl.style.display = statsViewMode === "overview" ? "block" : "none";
  detailEl.classList.toggle("active", statsViewMode === "detail");

  const allRecords = getAllRecordsMap();
  const list = Object.values(allRecords)
    .filter(r => statsSelectedMonth === "ALL" || r.date.startsWith(statsSelectedMonth))
    .sort((a, b) => b.date.localeCompare(a.date));

  if (statsViewMode === "overview") {
    renderStatsOverview(list, allRecords);
  } else {
    renderStatsDetail(list);
  }
}

function renderStatsOverview(list, allRecords) {
  const totalDays = list.length;
  const bothFullDays = list.filter(r => isDadAllDone(r) && isKimiAllDone(r)).length;
  document.getElementById("familySyncSummary").textContent = `已记录 ${totalDays} 天 · 父子双人全达标 ${bothFullDays} 天`;

  const dad = computeDadStats(list, allRecords);
  document.getElementById("dadStreakPill").textContent = `连续打卡 ${dad.streak} 天`;
  document.getElementById("dadKpiStrip").innerHTML = `
    <div class="kpi-cell">
      <div class="kpi-label">运动达标天数</div>
      <div class="kpi-val">${dad.sportDays} 天</div>
      <div class="kpi-sub">四项全勤 ${dad.fullDays} 天（占 ${dad.totalDays ? Math.round((dad.fullDays / dad.totalDays) * 100) : 0}%）</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">1分钟跳绳均速</div>
      <div class="kpi-val">${dad.avgRopeRate} 次/分</div>
      <div class="kpi-sub">最高 ${dad.maxRopeRate} 次/分（${dad.ropeCount} 次）</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">跑步完成次数</div>
      <div class="kpi-val">${dad.runDays} 次</div>
      <div class="kpi-sub">周期内有氧跑步</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">英语开口打卡</div>
      <div class="kpi-val">${dad.engDays} 天</div>
      <div class="kpi-sub">占已记录天 ${dad.totalDays ? Math.round((dad.engDays / dad.totalDays) * 100) : 0}%</div>
    </div>
  `;

  document.getElementById("dadFreqGrid").innerHTML = dad.freqItems.map(item => {
    const pct = dad.totalDays ? Math.round((item.count / dad.totalDays) * 100) : 0;
    return `
      <button type="button" class="freq-btn" data-jump-member="dad" data-jump-filter="${escapeHtml(item.filterKey)}">
        <div class="freq-top">
          <span class="freq-name">${escapeHtml(item.label)}</span>
          <span class="freq-count">${item.count} 次 ${CHEVRON_SM}</span>
        </div>
        <div class="freq-bar-track">
          <div class="freq-bar-fill-dad" style="width:${pct}%;"></div>
        </div>
      </button>
    `;
  }).join("");

  const kimi = computeKimiStats(list, allRecords);
  document.getElementById("kimiStreakPill").textContent = `连续打卡 ${kimi.streak} 天`;
  document.getElementById("kimiKpiStrip").innerHTML = `
    <div class="kpi-cell">
      <div class="kpi-label">运动打卡天数</div>
      <div class="kpi-val">${kimi.sportDays} 天</div>
      <div class="kpi-sub">三科全勤 ${kimi.fullDays} 天（占 ${kimi.totalDays ? Math.round((kimi.fullDays / kimi.totalDays) * 100) : 0}%）</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">1分钟跳绳均速</div>
      <div class="kpi-val">${kimi.avgRopeRate} 次/分</div>
      <div class="kpi-sub">最高 ${kimi.maxRopeRate} 次/分（${kimi.ropeCount} 次）</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">每日英语天数</div>
      <div class="kpi-val">${kimi.engDays} 天</div>
      <div class="kpi-sub">占已记录天 ${kimi.totalDays ? Math.round((kimi.engDays / kimi.totalDays) * 100) : 0}%</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">每日数学天数</div>
      <div class="kpi-val">${kimi.mathDays} 天</div>
      <div class="kpi-sub">占已记录天 ${kimi.totalDays ? Math.round((kimi.mathDays / kimi.totalDays) * 100) : 0}%</div>
    </div>
  `;

  document.getElementById("kimiFreqGrid").innerHTML = kimi.freqItems.map(item => {
    const pct = kimi.totalDays ? Math.round((item.count / kimi.totalDays) * 100) : 0;
    return `
      <button type="button" class="freq-btn freq-btn-kimi" data-jump-member="kimi" data-jump-filter="${escapeHtml(item.filterKey)}">
        <div class="freq-top">
          <span class="freq-name">${escapeHtml(item.label)}</span>
          <span class="freq-count">${item.count} 次 ${CHEVRON_SM}</span>
        </div>
        <div class="freq-bar-track">
          <div class="freq-bar-fill-kimi" style="width:${pct}%;"></div>
        </div>
      </button>
    `;
  }).join("");

  document.querySelectorAll("[data-jump-member]").forEach(btn => {
    btn.addEventListener("click", () => {
      openDetailView(btn.dataset.jumpMember, btn.dataset.jumpFilter);
    });
  });
}

function renderStatsDetail(list) {
  const isDad = detailMember === "dad";
  document.getElementById("detailPageTitle").textContent = isDad ? "爸爸每日明细" : "Kimi 每日明细";
  document.getElementById("btnSwitchMemberDetail").textContent = isDad ? "切换看 Kimi 明细" : "切换看爸爸明细";

  const chips = isDad
    ? [
        { key: "ALL", label: "全部记录" },
        { key: "l_rope", label: "跳绳" },
        ...L_EXERCISES.map(ex => ({ key: ex.key, label: ex.label })),
        { key: "l_eng", label: "英语打卡" },
        { key: "l_diary", label: "写日记" },
        { key: "l_wechat_study", label: "公众号研学" }
      ]
    : [
        { key: "ALL", label: "全部记录" },
        { key: "k_rope", label: "跳绳" },
        { key: "k_situp", label: "仰卧起坐" },
        ...K_SPORTS.map(sp => ({ key: `sport:${sp}`, label: sp })),
        { key: "k_eng", label: "每日英语" },
        ...K_ENG_ITEMS.map(item => ({ key: `k_eng_item:${item}`, label: item })),
        { key: "k_math", label: "每日数学" },
        { key: "k_record", label: "独角兽写作" },
        ...K_RECORD_ITEMS.map(item => ({ key: `k_record_item:${item}`, label: item }))
      ];

  const chipBox = document.getElementById("detailFilterChips");
  chipBox.innerHTML = chips.map(ch => {
    const activeCls = detailItemFilter === ch.key ? (isDad ? " active" : " active-kimi") : "";
    return `<button type="button" class="filter-chip${activeCls}" data-detail-filter="${escapeHtml(ch.key)}">${escapeHtml(ch.label)}</button>`;
  }).join("");

  chipBox.querySelectorAll(".filter-chip").forEach(btn => {
    btn.addEventListener("click", () => {
      detailItemFilter = btn.dataset.detailFilter;
      renderStatsDetail(list);
    });
  });

  const filtered = filterDetailList(list, detailMember, detailItemFilter);
  const activeLabel = (chips.find(c => c.key === detailItemFilter) || { label: "全部记录" }).label;
  document.getElementById("detailPageSub").textContent =
    `当前筛选「${activeLabel}」，共 ${filtered.length} 条记录；点击任意日期行即可回看或补卡`;

  const thead = document.getElementById("detailTableHead");
  const tbody = document.getElementById("detailTableBody");

  thead.innerHTML = isDad
    ? `<tr><th>日期</th><th>跳绳（1分钟）</th><th>力量训练及跑步</th><th>英语打卡</th><th>每日读写</th></tr>`
    : `<tr><th>日期</th><th>跳绳（1分钟）</th><th>运动项目</th><th>每日英语</th><th>每日数学</th><th>独角兽写作</th></tr>`;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${isDad ? 5 : 6}">
          <div class="empty-state">
            <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
            <div class="empty-title">当前条件下暂无打卡记录</div>
            <div class="empty-desc">可以清除筛选条件查看全月记录，或直接返回今日打卡记一笔</div>
            <div style="display:inline-flex; gap:10px; flex-wrap:wrap; justify-content:center;">
              ${detailItemFilter !== "ALL" ? '<button type="button" class="btn-secondary" id="btnResetDetailFilter">查看全部记录</button>' : ""}
              <button type="button" class="btn-primary" id="btnEmptyGoCheckin" style="height:40px; padding:0 16px; font-size:15px;">去今日打卡</button>
            </div>
          </div>
        </td>
      </tr>
    `;
    const resetBtn = document.getElementById("btnResetDetailFilter");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        detailItemFilter = "ALL";
        renderStatsDetail(list);
      });
    }
    document.getElementById("btnEmptyGoCheckin").addEventListener("click", () => switchTab("checkin"));
    return;
  }

  tbody.innerHTML = filtered.map(r => {
    if (isDad) {
      const ropeValid = r.l_rope_done && (Number(r.l_rope_rate) || 0) > 0;
      const ropeHtml = ropeValid
        ? `<span class="tag-blue">${escapeHtml(r.l_rope_rate)} 次/分</span>`
        : `<span class="tag-miss">未跳绳</span>`;
      const doneEx = [];
      if (isRopeValid(r, "l_situp", "l_situp_count")) {
        doneEx.push(`仰卧起坐 ${r.l_situp_count} 个`);
      }
      L_TOGGLE_EXERCISES.filter(ex => r[ex.key]).forEach(ex => doneEx.push(ex.label));
      const exHtml = doneEx.length > 0
        ? doneEx.map(lbl => `<span class="tag-done">${escapeHtml(lbl)}</span>`).join("")
        : `<span class="tag-miss">未打卡</span>`;
      const engHtml = r.l_eng
        ? `<span class="tag-done">已打卡</span>${r.l_eng_topic ? `<span class="cell-subtext">${escapeHtml(r.l_eng_topic)}</span>` : ""}`
        : `<span class="tag-miss">未打卡</span>`;
      const dadWritingTags = [];
      if (r.l_diary) dadWritingTags.push(`<span class="tag-done">写日记</span>`);
      if (r.l_wechat_study) dadWritingTags.push(`<span class="tag-done">公众号研学</span>`);
      const wechatHtml = dadWritingTags.length > 0
        ? `${dadWritingTags.join("")}${r.l_wechat_topic ? `<span class="cell-subtext">${escapeHtml(r.l_wechat_topic)}</span>` : ""}`
        : `<span class="tag-miss">未打卡</span>`;
      return `
        <tr class="clickable-row" data-date="${escapeHtml(r.date)}">
          <td style="font-weight:700; color:var(--slate-12); white-space:nowrap;">${escapeHtml(r.date)}</td>
          <td style="white-space:nowrap;">${ropeHtml}</td>
          <td>${exHtml}</td>
          <td>${engHtml}</td>
          <td>${wechatHtml}</td>
        </tr>
      `;
    }
    const kRopeValid = isRopeValid(r, "k_rope_done", "k_rope_rate");
    const kRopeHtml = kRopeValid
      ? `<span class="tag-blue">${escapeHtml(r.k_rope_rate)} 次/分</span>`
      : `<span class="tag-miss">未跳绳</span>`;
    const kSportTags = [];
    if (isRopeValid(r, "k_situp", "k_situp_count")) {
      kSportTags.push(`仰卧起坐 ${r.k_situp_count} 个`);
    }
    if (Array.isArray(r.k_sports)) {
      r.k_sports.forEach(sp => kSportTags.push(sp));
    }
    const sportHtml = kSportTags.length > 0
      ? kSportTags.map(sp => `<span class="tag-done">${escapeHtml(sp)}</span>`).join("")
      : `<span class="tag-miss">未打卡</span>`;
    const engHtml = isKEngDone(r)
      ? r.k_eng_items.map(it => `<span class="tag-done">${escapeHtml(it)}</span>`).join("")
      : `<span class="tag-miss">未打卡</span>`;
    const mathHtml = r.k_math
      ? `<span class="tag-done">已打卡</span>${r.k_math_topic ? `<span class="cell-subtext">${escapeHtml(r.k_math_topic)}</span>` : ""}`
      : `<span class="tag-miss">未打卡</span>`;
    const recordHtml = isKRecordDone(r)
      ? r.k_record_items.map(it => `<span class="tag-done">${escapeHtml(it)}</span>`).join("")
      : `<span class="tag-miss">未打卡</span>`;
    return `
      <tr class="clickable-row" data-date="${escapeHtml(r.date)}">
        <td style="font-weight:700; color:var(--slate-12); white-space:nowrap;">${escapeHtml(r.date)}</td>
        <td style="white-space:nowrap;">${kRopeHtml}</td>
        <td>${sportHtml}</td>
        <td>${engHtml}</td>
        <td>${mathHtml}</td>
        <td>${recordHtml}</td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("tr.clickable-row").forEach(tr => {
    tr.addEventListener("click", () => {
      const targetDate = tr.dataset.date;
      if (targetDate !== currentDate && !confirmDiscardIfDirty()) return;
      selectDateAndLoad(targetDate);
      switchTab("checkin");
      showToast(`已切换至 ${targetDate} 记录`, "default", 1800);
    });
  });
}

// ==================== 授权设置与导出备份 ====================
function syncSettingsInputs() {
  document.getElementById("cfgOwner").value = config.owner;
  document.getElementById("cfgRepo").value = config.repo;
  document.getElementById("cfgBranch").value = config.branch;
  document.getElementById("cfgFolder").value = config.folder;
  document.getElementById("cfgToken").value = config.token;
}

document.getElementById("testConnBtn").addEventListener("click", async () => {
  const nextCfg = {
    owner: document.getElementById("cfgOwner").value.trim() || "Alastair06",
    repo: document.getElementById("cfgRepo").value.trim() || "family-checkin-data",
    branch: document.getElementById("cfgBranch").value.trim() || "main",
    folder: document.getElementById("cfgFolder").value.trim() || "data",
    token: document.getElementById("cfgToken").value.trim()
  };

  if (!nextCfg.token) {
    showToast("请先填入 Fine-grained Token", "warn", 2400);
    return;
  }

  saveStoredConfig(nextCfg);
  yearCache = {};
  showToast("正在校验私有仓库连接权限...", "default", 0);

  try {
    const info = await client.testConnection();
    showToast(`已成功连接私有库 ${info.fullName}`, "success", 2400);
    await bootstrapWorkspace(true);
    switchTab("checkin");
  } catch (err) {
    updateConnectionBadge(false, "授权失败");
    showToast(err.message || "连接失败，请核对仓库名称及 Token", "error", 3200);
  }
});

document.getElementById("exportJsonBtn").addEventListener("click", () => {
  const records = getAllRecordsMap();
  const payload = {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    records,
    studyState: studyCtrl ? studyCtrl.getState() : null
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `family-checkin-backup-${getTodayLocalDate()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast("已导出当前已加载记录的 JSON 备份", "success", 2200);
});

const clearBtn = document.getElementById("clearTokenBtn");
const holdFill = document.getElementById("holdFill");
const clearLabel = document.getElementById("clearBtnLabel");
let holdTimer = null;
let holdStart = 0;

function startHold() {
  holdStart = Date.now();
  clearInterval(holdTimer);
  holdTimer = setInterval(() => {
    const pct = Math.min(100, ((Date.now() - holdStart) / 1000) * 100);
    holdFill.style.width = pct + "%";
    if (pct >= 100) {
      clearInterval(holdTimer);
      holdFill.style.width = "0%";
      saveStoredConfig({ ...config, token: "" });
      yearCache = {};
      document.getElementById("cfgToken").value = "";
      clearLabel.textContent = "已清空本机凭证";
      updateLockVisibility();
      if (studyCtrl) studyCtrl.onAuthChanged();
      hideAlert();
      showToast("已安全清空当前设备本地 Token", "warn", 2200);
      setTimeout(() => { clearLabel.textContent = "长按 1 秒清空本机凭证"; }, 1800);
    }
  }, 30);
}

function cancelHold() {
  clearInterval(holdTimer);
  holdFill.style.width = "0%";
}

clearBtn.addEventListener("mousedown", startHold);
clearBtn.addEventListener("touchstart", startHold, { passive: true });
clearBtn.addEventListener("mouseup", cancelHold);
clearBtn.addEventListener("mouseleave", cancelHold);
clearBtn.addEventListener("touchend", cancelHold);

// 初始化独角兽书房控制器（支持未授权离线使用，及 #study Hash 直达）
studyCtrl = createStudyController({
  getClient: () => client,
  getTodayRecord: getTodayLiveRecord,
  setTodayWritingItem,
  flushPendingCheckinIfToday,
  showToast,
  navigateToTab: switchTab
});

// 启动应用
syncSettingsInputs();
if (window.location.hash === "#study") {
  switchTab("study");
}
bootstrapWorkspace(true);
