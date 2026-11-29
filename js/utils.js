/**
 * 日期、HTML 安全转义及 UTF-8 Base64 编解码工具。
 * 严格遵循本地时区计算 YYYY-MM-DD，杜绝 UTC 跨日偏移。
 */

/**
 * 将 Date 对象按本机时区格式化为 YYYY-MM-DD。
 * @param {Date} d
 * @returns {string}
 */
export function formatLocalDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * 获取当前本机日期字符串 YYYY-MM-DD。
 * @returns {string}
 */
export function getTodayLocalDate() {
  return formatLocalDate(new Date());
}

/**
 * 在指定 YYYY-MM-DD 上增减天数并返回本机时区结果。
 * @param {string} dateStr
 * @param {number} delta
 * @returns {string}
 */
export function shiftDateStr(dateStr, delta) {
  const parts = String(dateStr || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    return getTodayLocalDate();
  }
  const d = new Date(parts[0], parts[1] - 1, parts[2] + delta);
  return formatLocalDate(d);
}

/**
 * 对用户输入文本进行 HTML 实体转义，防止 DOM 破版及 XSS。
 * @param {unknown} raw
 * @returns {string}
 */
export function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 将包含中文的 UTF-8 字符串无损编码为 Base64。
 * @param {string} str
 * @returns {string}
 */
export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * 将 GitHub API 返回的 Base64 内容（含换行）无损解码为 UTF-8 字符串。
 * @param {string} b64
 * @returns {string}
 */
export function base64ToUtf8(b64) {
  const cleaned = String(b64 || "").replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}
