/**
 * 三国杀武将私有立绘加载、匹配、IndexedDB 持久化缓存及客户端压缩上传模块。
 * 所有原画均存于私有仓库 Alastair06/family-checkin-data 的 unicorn-study/portraits/ 目录，
 * 不写入公开前端仓库，且仅对已解锁武将触发读取与展示。
 */
export const PORTRAITS_DIR = "unicorn-study/portraits";
const IDB_NAME = "fc_sgs_portraits_cache_v1";
const IDB_STORE = "blobs";

const MIME_MAP = {
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

/**
 * 根据文件名扩展名返回图片 MIME 类型，非支持图片格式返回 null。
 * @param {string} filename
 * @returns {string|null}
 */
export function getPortraitMimeType(filename) {
  const clean = String(filename || "").trim().toLowerCase();
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx < 0) return null;
  return MIME_MAP[clean.slice(dotIdx)] || null;
}

function stripExtension(filename) {
  const clean = String(filename || "").trim();
  const dotIdx = clean.lastIndexOf(".");
  return dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
}

/**
 * 将私有仓库目录文件列表按优先级匹配至武将 ID。
 * 优先级：1. 编号精确匹配（sgs_01.jpg）> 2. 中文名精确匹配（曹操.jpg）> 3. 序号或编号前缀组合匹配（01_曹操.png / 01-曹操.jpg / sgs_01_曹操.jpg）。
 * @param {Array<{name: string, path: string, sha: string, size?: number}>} dirFiles
 * @param {Array<{id: string, name: string, order?: number}>} generals
 * @returns {Map<string, {name: string, path: string, sha: string, mime: string}>}
 */
export function matchPortraitEntries(dirFiles, generals, dirPath = PORTRAITS_DIR) {
  const result = new Map();
  const files = Array.isArray(dirFiles) ? dirFiles : [];
  const list = Array.isArray(generals) ? generals : [];
  if (files.length === 0 || list.length === 0) return result;

  const parsedFiles = files
    .map(f => {
      if (!f || !f.name || !f.sha) return null;
      const mime = getPortraitMimeType(f.name);
      if (!mime) return null;
      const stem = stripExtension(f.name).trim();
      return {
        name: String(f.name),
        path: String(f.path || `${dirPath}/${f.name}`),
        sha: String(f.sha),
        mime,
        stem,
        stemLower: stem.toLowerCase()
      };
    })
    .filter(Boolean);

  if (parsedFiles.length === 0) return result;

  const assignedPriority = new Map();
  const assign = (gid, entry, priority) => {
    const prev = assignedPriority.get(gid);
    if (prev === undefined || priority < prev) {
      assignedPriority.set(gid, priority);
      result.set(gid, {
        name: entry.name,
        path: entry.path,
        sha: entry.sha,
        mime: entry.mime
      });
    }
  };

  for (const g of list) {
    if (!g || !g.id) continue;
    const idLower = String(g.id).toLowerCase();
    const imgIdLower = g.imgId != null ? String(g.imgId).toLowerCase() : "";
    const gName = String(g.name || "").trim();
    const ordPad = g.order != null ? String(g.order).padStart(2, "0") : "";
    const ordRaw = g.order != null ? String(g.order) : "";

    for (const f of parsedFiles) {
      // 1. 编号或图像 ID 精确匹配（如 sgs_01.jpg 或 100250.gif）
      if (f.stemLower === idLower || (imgIdLower && f.stemLower === imgIdLower)) {
        assign(g.id, f, 1);
        continue;
      }
      // 2. 中文名精确匹配
      if (gName && f.stem === gName) {
        assign(g.id, f, 2);
        continue;
      }
      // 3. 序号或编号前缀 + 中文名匹配
      if (gName && (f.stem.endsWith(`_${gName}`) || f.stem.endsWith(`-${gName}`) || f.stem.endsWith(` ${gName}`))) {
        const prefix = f.stem.slice(0, f.stem.length - gName.length - 1).toLowerCase();
        if (prefix === idLower || prefix === ordPad || prefix === ordRaw) {
          assign(g.id, f, 3);
        }
      }
    }
  }

  return result;
}

/**
 * 将 base64 字符串解码为 Blob（兼容浏览器与 Node）。
 * @param {string} base64Str
 * @param {string} mimeType
 * @returns {Blob}
 */
export function base64ToBlob(base64Str, mimeType = "image/jpeg") {
  const clean = String(base64Str || "").replace(/\s+/g, "");
  let bytes;
  if (typeof atob === "function") {
    const binary = atob(clean);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(clean, "base64");
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } else {
    throw new Error("当前环境不支持 base64 解码");
  }
  return new Blob([bytes], { type: mimeType });
}

function openIdb() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined" || !indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function idbGetBlob(key) {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function idbPutBlob(key, blob) {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (_) {
      resolve();
    }
  });
}

/**
 * 使用浏览器 Canvas 将选中的图片等比缩放至最长边 <= maxDim，输出 JPEG base64 与 Blob。
 * @param {File|Blob} file
 * @param {number} [maxDim=720]
 * @param {number} [quality=0.85]
 * @returns {Promise<{base64: string, blob: Blob, mime: string}>}
 */
export async function compressImageFileToJpeg(file, maxDim = 720, quality = 0.85) {
  if (!file || (file.type && !file.type.startsWith("image/"))) {
    throw new Error("请选择有效的图片文件");
  }
  const srcUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("无法读取该图片，请换一张重试"));
      el.src = srcUrl;
    });
    const natW = img.naturalWidth || img.width || maxDim;
    const natH = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前浏览器不支持图片压缩");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const commaIdx = dataUrl.indexOf(",");
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const blob = base64ToBlob(base64, "image/jpeg");
    return { base64, blob, mime: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

/**
 * 创建私有立绘仓库管理器（内存 URL 池 + IndexedDB 持久化 + 单次目录索引）。
 * @param {() => import("./github-api.js").GitHubDataClient|null} getClient
 * @param {Array<{id: string, name: string, order?: number}>} generals
 */
export function createPortraitStore(getClient, generals, dirPath = PORTRAITS_DIR) {
  let indexMap = new Map();
  const objectUrlMap = new Map();
  const inFlightMap = new Map();
  let indexLoaded = false;

  function cacheKey(meta) {
    return `${meta.path}@${meta.sha}`;
  }

  function clearMemoryUrls() {
    for (const url of objectUrlMap.values()) {
      try {
        if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(url);
        }
      } catch (_) {}
    }
    objectUrlMap.clear();
    inFlightMap.clear();
    indexMap = new Map();
    indexLoaded = false;
  }

  async function refreshIndex() {
    const client = getClient();
    if (!client) {
      clearMemoryUrls();
      return indexMap;
    }
    try {
      const files = await client.listDirectory(dirPath);
      indexMap = matchPortraitEntries(files, generals, dirPath);
      indexLoaded = true;
    } catch (_) {
      // 网络失败时保留现有索引，不影响印章卡降级显示
    }
    return indexMap;
  }

  function hasPortrait(generalId) {
    return indexMap.has(generalId);
  }

  function getPortraitCount() {
    return indexMap.size;
  }

  function isIndexLoaded() {
    return indexLoaded;
  }

  async function getPortraitUrl(generalId) {
    const meta = indexMap.get(generalId);
    if (!meta) return null;
    const key = cacheKey(meta);
    if (objectUrlMap.has(key)) {
      return objectUrlMap.get(key);
    }
    if (inFlightMap.has(key)) {
      return inFlightMap.get(key);
    }

    const promise = (async () => {
      let blob = await idbGetBlob(key);
      if (!blob) {
        const client = getClient();
        if (!client) return null;
        const blobRes = await client.loadBlobBase64(meta.sha);
        if (!blobRes || !blobRes.content) return null;
        blob = base64ToBlob(blobRes.content, meta.mime);
        await idbPutBlob(key, blob);
      }
      const url = URL.createObjectURL(blob);
      objectUrlMap.set(key, url);
      return url;
    })().catch(() => null).finally(() => {
      inFlightMap.delete(key);
    });

    inFlightMap.set(key, promise);
    return promise;
  }

  async function uploadPortrait(generalId, file) {
    const client = getClient();
    if (!client) {
      throw new Error("请先在授权设置中填写 GitHub Token");
    }
    const g = (Array.isArray(generals) ? generals : []).find(item => item.id === generalId);
    const labelName = g ? g.name : generalId;
    const { base64, blob, mime } = await compressImageFileToJpeg(file, 720, 0.85);
    const targetPath = `${dirPath}/${generalId}.jpg`;

    const existing = indexMap.get(generalId);
    const shaToReplace = existing && existing.path === targetPath ? existing.sha : null;
    const saved = await client.saveBinaryFileBase64(
      targetPath,
      base64,
      shaToReplace,
      `portraits: upload ${labelName} (${generalId})`
    );
    const newSha = saved.sha || `${Date.now()}`;
    const meta = {
      name: `${generalId}.jpg`,
      path: targetPath,
      sha: newSha,
      mime
    };
    indexMap.set(generalId, meta);
    const key = cacheKey(meta);
    await idbPutBlob(key, blob);
    const url = URL.createObjectURL(blob);
    objectUrlMap.set(key, url);
    return url;
  }

  return {
    refreshIndex,
    hasPortrait,
    getPortraitCount,
    isIndexLoaded,
    getPortraitUrl,
    uploadPortrait,
    clearMemoryUrls
  };
}
