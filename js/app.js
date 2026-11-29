/**
 * 家庭每日打卡主控制器：串联状态管理、GitHub 私有仓库读写、左右分屏统计与明细钻取。
 */
import { getTodayLocalDate, shiftDateStr, escapeHtml } from "./utils.js";
import {
  L_CORE_SIX,
  L_EXERCISES,
  K_SPORTS,
  DEFAULT_ROPE_RATE,
  createEmptyRecord,
  normalizeRecord,
  cloneRecord,
  isRopeValid,
  isLSportDone,
  isKSportDone,
  isDadAllDone,
  isKimiAllDone
} from "./schema.js";
import { computeDadStats, computeKimiStats, filterDetailList } from "./stats.js";
import { GitHubDataClient, GitHubApiError } from "./github-api.js";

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

function loadStoredConfig() {
  const defaults = {
    owner: "Alastair06",
    repo: "family-checkin-data",
    branch: "main",
    folder: "data",
    token: ""
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch (_) {
    return defaults;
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
    await ensureYearLoaded(year, forceRefresh);
    updateConnectionBadge(true, "已连私有库");
    loadDateIntoForm(currentDate);
    refreshMonthOptions();
    renderStats();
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

function switchTab(tabName) {
  document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".view-section").forEach(sec => sec.classList.toggle("active", sec.id === "view-" + tabName));
  if (tabName === "stats" && config.token && !isLoading) {
    refreshMonthOptions();
    renderStats();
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
const ROPE_CONTROLS = [
  { btnId: "btnLRope", inputId: "lRopeRate", stepAttr: "data-rope-step", doneKey: "l_rope_done", rateKey: "l_rope_rate" },
  { btnId: "btnKRope", inputId: "kRopeRate", stepAttr: "data-k-rope-step", doneKey: "k_rope_done", rateKey: "k_rope_rate" }
];

function setupRopeControl({ btnId, inputId, stepAttr, doneKey, rateKey }) {
  document.getElementById(btnId).addEventListener("click", () => {
    formState[doneKey] = !formState[doneKey];
    if (formState[doneKey] && (!formState[rateKey] || formState[rateKey] <= 0)) {
      formState[rateKey] = DEFAULT_ROPE_RATE;
    }
    syncFormFromState();
  });

  document.querySelectorAll(`[${stepAttr}]`).forEach(btn => {
    btn.addEventListener("click", () => {
      const step = parseInt(btn.getAttribute(stepAttr), 10) || 0;
      const base = Number(formState[rateKey]) || 0;
      const nextVal = Math.max(0, base + step);
      formState[rateKey] = nextVal;
      formState[doneKey] = nextVal > 0;
      syncFormFromState();
    });
  });

  const inputEl = document.getElementById(inputId);
  inputEl.addEventListener("input", (e) => {
    const raw = e.target.value.trim();
    if (raw === "") {
      formState[rateKey] = 0;
      formState[doneKey] = false;
      updateRopeVisual(btnId, doneKey, rateKey);
      updateDerivedBadges();
      updateDirtyUI();
      return;
    }
    const val = Math.max(0, parseInt(raw, 10) || 0);
    formState[rateKey] = val;
    formState[doneKey] = val > 0;
    updateRopeVisual(btnId, doneKey, rateKey);
    updateDerivedBadges();
    updateDirtyUI();
  });

  inputEl.addEventListener("blur", (e) => {
    if (e.target.value.trim() === "") {
      e.target.value = "0";
    }
  });
}

ROPE_CONTROLS.forEach(setupRopeControl);

document.getElementById("btnCoreSelectAll").addEventListener("click", () => {
  const allDone = L_CORE_SIX.every(item => Boolean(formState[item.key]));
  L_CORE_SIX.forEach(item => {
    formState[item.key] = !allDone;
  });
  syncFormFromState();
});

document.querySelectorAll("#lExerciseGrid .exercise-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.lEx;
    formState[key] = !formState[key];
    syncFormFromState();
  });
});

document.querySelectorAll("#kSportGrid .exercise-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const sport = btn.dataset.kSport;
    const idx = formState.k_sports.indexOf(sport);
    if (idx >= 0) formState.k_sports.splice(idx, 1);
    else formState.k_sports.push(sport);
    syncFormFromState();
  });
});

function bindToggle(btnId, key) {
  document.getElementById(btnId).addEventListener("click", () => {
    formState[key] = !formState[key];
    if (key === "l_eng") {
      if (formState.l_eng && formState.l_eng_min === 0) formState.l_eng_min = 15;
      if (!formState.l_eng) formState.l_eng_min = 0;
    }
    syncFormFromState();
  });
}

bindToggle("btnLEnglish", "l_eng");
bindToggle("btnKEnglish", "k_eng");
bindToggle("btnKMath", "k_math");

const inputMap = [
  ["lEngMin", "l_eng_min", "number", "l_eng"],
  ["lEngTopic", "l_eng_topic", "text", "l_eng"],
  ["kEngTopic", "k_eng_topic", "text", "k_eng"],
  ["kMathTopic", "k_math_topic", "text", "k_math"]
];

inputMap.forEach(([id, key, type, toggleKey]) => {
  document.getElementById(id).addEventListener("input", (e) => {
    const val = e.target.value;
    if (type === "number") {
      const num = Math.max(0, parseInt(val || "0", 10) || 0);
      formState[key] = num;
      if (num > 0 && !formState[toggleKey]) {
        formState[toggleKey] = true;
        updateToggleVisual("btnLEnglish", true);
      }
    } else {
      formState[key] = val;
      if (val.trim().length > 0 && !formState[toggleKey]) {
        formState[toggleKey] = true;
        if (toggleKey === "l_eng") {
          if (formState.l_eng_min === 0) {
            formState.l_eng_min = 15;
            document.getElementById("lEngMin").value = "15";
          }
          updateToggleVisual("btnLEnglish", true);
        }
        if (toggleKey === "k_eng") updateToggleVisual("btnKEnglish", true);
        if (toggleKey === "k_math") updateToggleVisual("btnKMath", true);
      }
    }
    updateDerivedBadges();
    updateDirtyUI();
  });
});

function updateRopeVisual(btnId, doneKey, rateKey) {
  const btn = document.getElementById(btnId);
  const active = isRopeValid(formState, doneKey, rateKey);
  btn.classList.toggle("checked", active);
  btn.innerHTML = active ? CHECK_SVG + "<span>跳绳已打卡</span>" : "<span>跳绳</span>";
}

function updateToggleVisual(btnId, active) {
  const btn = document.getElementById(btnId);
  btn.classList.toggle("checked", active);
  btn.innerHTML = active ? CHECK_SVG + "<span>已打卡</span>" : "<span>点击打卡</span>";
}

function updateDerivedBadges() {
  const lSportDone = isLSportDone(formState);
  const lSportBadge = document.getElementById("lSportBadge");
  lSportBadge.classList.toggle("checked", lSportDone);
  lSportBadge.innerHTML = lSportDone ? CHECK_SVG + "<span>已打卡</span>" : "<span>未打卡</span>";

  const coreAll = L_CORE_SIX.every(item => Boolean(formState[item.key]));
  const coreBtn = document.getElementById("btnCoreSelectAll");
  coreBtn.classList.toggle("all-selected", coreAll);
  coreBtn.innerHTML = coreAll ? CHECK_SVG + "<span>已全选核心6项</span>" : "<span>核心6项全选</span>";

  const kSportDone = isKSportDone(formState);
  const kSportBadge = document.getElementById("kSportBadge");
  kSportBadge.classList.toggle("checked", kSportDone);
  kSportBadge.innerHTML = kSportDone ? CHECK_SVG + "<span>已打卡</span>" : "<span>未打卡</span>";

  const lCount = (lSportDone ? 1 : 0) + (formState.l_eng ? 1 : 0);
  const lPill = document.getElementById("lProgressPill");
  lPill.textContent = `已完成 ${lCount} / 2 项`;
  lPill.classList.toggle("all-done", lCount === 2);

  const kCount = (kSportDone ? 1 : 0) + (formState.k_eng ? 1 : 0) + (formState.k_math ? 1 : 0);
  const kPill = document.getElementById("kProgressPill");
  kPill.textContent = `已完成 ${kCount} / 3 项`;
  kPill.classList.toggle("all-done", kCount === 3);
}

function syncFormFromState() {
  ROPE_CONTROLS.forEach(({ btnId, inputId, doneKey, rateKey }) => {
    updateRopeVisual(btnId, doneKey, rateKey);
    document.getElementById(inputId).value = formState[rateKey] ?? DEFAULT_ROPE_RATE;
  });

  document.querySelectorAll("#lExerciseGrid .exercise-btn").forEach(btn => {
    const key = btn.dataset.lEx;
    const ex = L_EXERCISES.find(item => item.key === key);
    const active = Boolean(formState[key]);
    btn.classList.toggle("checked", active);
    btn.innerHTML = active ? `${CHECK_SVG}<span>${ex.label}</span>` : `<span>${ex.label}</span>`;
  });

  document.querySelectorAll("#kSportGrid .exercise-btn").forEach(btn => {
    const sport = btn.dataset.kSport;
    const active = formState.k_sports.includes(sport);
    btn.classList.toggle("checked", active);
    btn.innerHTML = active ? `${CHECK_SVG}<span>${sport}</span>` : `<span>${sport}</span>`;
  });

  updateToggleVisual("btnLEnglish", Boolean(formState.l_eng));
  updateToggleVisual("btnKEnglish", Boolean(formState.k_eng));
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
      <div class="kpi-sub">占已记录天 ${dad.totalDays ? Math.round((dad.sportDays / dad.totalDays) * 100) : 0}%</div>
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
      <div class="kpi-sub">累计 ${dad.engMins} 分钟</div>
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
      <div class="kpi-sub">三项全勤 ${kimi.fullDays} 天（占 ${kimi.totalDays ? Math.round((kimi.fullDays / kimi.totalDays) * 100) : 0}%）</div>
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
        { key: "l_eng", label: "英语打卡" }
      ]
    : [
        { key: "ALL", label: "全部记录" },
        { key: "k_rope", label: "跳绳" },
        ...K_SPORTS.map(sp => ({ key: `sport:${sp}`, label: sp })),
        { key: "k_eng", label: "每日英语" },
        { key: "k_math", label: "每日数学" }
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
    ? `<tr><th>日期</th><th>跳绳（1分钟）</th><th>力量训练及跑步</th><th>英语打卡</th></tr>`
    : `<tr><th>日期</th><th>跳绳（1分钟）</th><th>运动项目</th><th>每日英语</th><th>每日数学</th></tr>`;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${isDad ? 4 : 5}">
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
      const doneEx = L_EXERCISES.filter(ex => r[ex.key]).map(ex => ex.label);
      const exHtml = doneEx.length > 0
        ? doneEx.map(lbl => `<span class="tag-done">${escapeHtml(lbl)}</span>`).join("")
        : `<span class="tag-miss">未打卡</span>`;
      const engHtml = r.l_eng
        ? `<span class="tag-done">${escapeHtml(r.l_eng_min)} 分钟</span>${r.l_eng_topic ? `<span class="cell-subtext">${escapeHtml(r.l_eng_topic)}</span>` : ""}`
        : `<span class="tag-miss">未打卡</span>`;
      return `
        <tr class="clickable-row" data-date="${escapeHtml(r.date)}">
          <td style="font-weight:700; color:var(--slate-12); white-space:nowrap;">${escapeHtml(r.date)}</td>
          <td style="white-space:nowrap;">${ropeHtml}</td>
          <td>${exHtml}</td>
          <td>${engHtml}</td>
        </tr>
      `;
    }
    const kRopeValid = isRopeValid(r, "k_rope_done", "k_rope_rate");
    const kRopeHtml = kRopeValid
      ? `<span class="tag-blue">${escapeHtml(r.k_rope_rate)} 次/分</span>`
      : `<span class="tag-miss">未跳绳</span>`;
    const sportHtml = Array.isArray(r.k_sports) && r.k_sports.length > 0
      ? r.k_sports.map(sp => `<span class="tag-done">${escapeHtml(sp)}</span>`).join("")
      : `<span class="tag-miss">未打卡</span>`;
    const engHtml = r.k_eng
      ? `<span class="tag-done">已打卡</span>${r.k_eng_topic ? `<span class="cell-subtext">${escapeHtml(r.k_eng_topic)}</span>` : ""}`
      : `<span class="tag-miss">未打卡</span>`;
    const mathHtml = r.k_math
      ? `<span class="tag-done">已打卡</span>${r.k_math_topic ? `<span class="cell-subtext">${escapeHtml(r.k_math_topic)}</span>` : ""}`
      : `<span class="tag-miss">未打卡</span>`;
    return `
      <tr class="clickable-row" data-date="${escapeHtml(r.date)}">
        <td style="font-weight:700; color:var(--slate-12); white-space:nowrap;">${escapeHtml(r.date)}</td>
        <td style="white-space:nowrap;">${kRopeHtml}</td>
        <td>${sportHtml}</td>
        <td>${engHtml}</td>
        <td>${mathHtml}</td>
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
    records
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

// 启动应用
syncSettingsInputs();
bootstrapWorkspace(true);
