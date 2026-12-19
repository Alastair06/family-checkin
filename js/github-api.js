/**
 * GitHub REST API 客户端（按年分片纯 JSON 读写 + SHA 乐观锁防并发覆盖）。
 */
import { utf8ToBase64, base64ToUtf8 } from "./utils.js";
import { normalizeRecord, buildYearPayload } from "./schema.js";

export class GitHubApiError extends Error {
  /**
   * @param {string} message
   * @param {"AUTH"|"CONFLICT"|"NOT_FOUND"|"NETWORK"|"API"} code
   * @param {number} status
   */
  constructor(message, code, status = 0) {
    super(message);
    this.name = "GitHubApiError";
    this.code = code;
    this.status = status;
  }
}

export class GitHubDataClient {
  /**
   * @param {{owner: string, repo: string, branch: string, folder: string, token: string}} config
   * @param {typeof fetch} [fetchFn]
   */
  constructor(config, fetchFn = null) {
    this.config = {
      owner: (config.owner || "Alastair06").trim(),
      repo: (config.repo || "family-checkin-data").trim(),
      branch: (config.branch || "main").trim(),
      folder: (config.folder || "data").trim().replace(/^\/+|\/+$/g, ""),
      token: (config.token || "").trim()
    };
    this.fetch = fetchFn || ((...args) => globalThis.fetch(...args));
  }

  _headers() {
    if (!this.config.token) {
      throw new GitHubApiError("尚未填写 GitHub Token", "AUTH", 401);
    }
    return {
      Authorization: `Bearer ${this.config.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }

  _filePath(year) {
    return this.config.folder ? `${this.config.folder}/${year}.json` : `${year}.json`;
  }

  async _request(url, options = {}) {
    const headers = {
      ...this._headers(),
      ...(options.headers || {})
    };
    let resp;
    try {
      resp = await this.fetch(url, {
        ...options,
        cache: "no-store",
        headers
      });
    } catch (err) {
      throw new GitHubApiError(`网络连接异常：${err.message || "无法访问 GitHub API"}`, "NETWORK", 0);
    }

    if (resp.status === 401 || resp.status === 403) {
      throw new GitHubApiError("Token 无效或缺少私有仓库 Contents 读写权限", "AUTH", resp.status);
    }
    if (resp.status === 409) {
      throw new GitHubApiError("云端数据已被其他设备更新，请先拉取最新记录再保存", "CONFLICT", 409);
    }
    if (resp.status === 404) {
      throw new GitHubApiError("目标资源不存在", "NOT_FOUND", 404);
    }
    if (!resp.ok) {
      let msg = `GitHub API 错误 (${resp.status})`;
      try {
        const body = await resp.json();
        if (body && body.message) msg = `${msg}：${body.message}`;
      } catch (_) {}
      throw new GitHubApiError(msg, "API", resp.status);
    }

    return resp.json();
  }

  /**
   * 测试私有仓库连通性及 Token 权限。
   * @returns {Promise<{fullName: string, isPrivate: boolean}>}
   */
  async testConnection() {
    const { owner, repo } = this.config;
    const data = await this._request(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
    return {
      fullName: data.full_name,
      isPrivate: Boolean(data.private)
    };
  }

  /**
   * 拉取指定年份的纯 JSON 记录字典及文件 sha。
   * 若年份文件或目录不存在（404），返回空字典与 sha=null。
   * @param {number|string} year
   * @returns {Promise<{records: Record<string, object>, sha: string|null, missing: boolean}>}
   */
  async loadYear(year) {
    const { owner, repo, branch } = this.config;
    const path = this._filePath(year);
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}`;

    try {
      const data = await this._request(url);
      const rawText = base64ToUtf8(data.content || "");
      const parsed = rawText.trim() ? JSON.parse(rawText) : {};
      const rawRecords = parsed.records && typeof parsed.records === "object" ? parsed.records : {};
      const normalized = {};
      for (const [dateKey, rec] of Object.entries(rawRecords)) {
        normalized[dateKey] = normalizeRecord(rec, dateKey);
      }
      return {
        records: normalized,
        sha: data.sha || null,
        missing: false
      };
    } catch (err) {
      if (err instanceof GitHubApiError && err.code === "NOT_FOUND") {
        return { records: {}, sha: null, missing: true };
      }
      throw err;
    }
  }

  /**
   * 原子写入指定年份的完整 JSON 数据（带 sha 防覆盖）。
   * @param {number|string} year
   * @param {Record<string, object>} recordsMap
   * @param {string|null} sha
   * @param {string} commitMsg
   * @returns {Promise<{sha: string, payload: object}>}
   */
  async saveYear(year, recordsMap, sha, commitMsg) {
    const { owner, repo, branch } = this.config;
    const path = this._filePath(year);
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;

    const payload = buildYearPayload(year, recordsMap);
    const jsonText = JSON.stringify(payload, null, 2) + "\n";

    const body = {
      message: commitMsg || `checkin: update ${year}`,
      content: utf8ToBase64(jsonText),
      branch
    };
    if (sha) {
      body.sha = sha;
    }

    const res = await this._request(url, {
      method: "PUT",
      body: JSON.stringify(body)
    });

    return {
      sha: res && res.content ? res.content.sha : null,
      payload
    };
  }

  /**
   * 通用拉取私有仓库内任意 JSON 文件及 sha（如 unicorn-study/state.json）。
   * 若文件不存在（404），返回 { data: null, sha: null, missing: true }。
   * @param {string} filePath
   * @returns {Promise<{data: object|null, sha: string|null, missing: boolean}>}
   */
  async loadJsonFile(filePath) {
    const { owner, repo, branch } = this.config;
    const cleanPath = String(filePath || "").trim().replace(/^\/+|\/+$/g, "");
    const encodedPath = cleanPath.split("/").map(encodeURIComponent).join("/");
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

    try {
      const respData = await this._request(url);
      const rawText = base64ToUtf8(respData.content || "");
      const parsed = rawText.trim() ? JSON.parse(rawText) : {};
      return {
        data: parsed,
        sha: respData.sha || null,
        missing: false
      };
    } catch (err) {
      if (err instanceof GitHubApiError && err.code === "NOT_FOUND") {
        return { data: null, sha: null, missing: true };
      }
      throw err;
    }
  }

  /**
   * 通用原子写入私有仓库内任意 JSON 文件（带 sha 乐观锁防并发覆盖）。
   * @param {string} filePath
   * @param {object} payloadObj
   * @param {string|null} sha
   * @param {string} commitMsg
   * @returns {Promise<{sha: string|null, payload: object}>}
   */
  async saveJsonFile(filePath, payloadObj, sha, commitMsg) {
    const { owner, repo, branch } = this.config;
    const cleanPath = String(filePath || "").trim().replace(/^\/+|\/+$/g, "");
    const encodedPath = cleanPath.split("/").map(encodeURIComponent).join("/");
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
    const jsonText = JSON.stringify(payloadObj, null, 2) + "\n";

    const body = {
      message: commitMsg || `data: update ${cleanPath}`,
      content: utf8ToBase64(jsonText),
      branch
    };
    if (sha) {
      body.sha = sha;
    }

    const res = await this._request(url, {
      method: "PUT",
      body: JSON.stringify(body)
    });

    return {
      sha: res && res.content ? res.content.sha : null,
      payload: payloadObj
    };
  }

  /**
   * 列出私有仓库指定目录下的文件清单（单次请求，404 返回空数组）。
   * @param {string} dirPath
   * @returns {Promise<Array<{name: string, path: string, sha: string, size: number}>>}
   */
  async listDirectory(dirPath) {
    const { owner, repo, branch } = this.config;
    const cleanDir = String(dirPath || "").trim().replace(/^\/+|\/+$/g, "");
    const encodedDir = cleanDir ? cleanDir.split("/").map(encodeURIComponent).join("/") : "";
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedDir}?ref=${encodeURIComponent(branch)}`;

    try {
      const data = await this._request(url);
      if (!Array.isArray(data)) return [];
      return data
        .filter(item => item && item.type === "file" && item.name && item.sha)
        .map(item => ({
          name: String(item.name),
          path: String(item.path || `${cleanDir}/${item.name}`),
          sha: String(item.sha),
          size: Number(item.size) || 0
        }));
    } catch (err) {
      if (err instanceof GitHubApiError && err.code === "NOT_FOUND") {
        return [];
      }
      throw err;
    }
  }

  /**
   * 通过 Git Blobs API 拉取文件 base64 内容（支持大于 1 MB 的图片二进制）。
   * @param {string} sha
   * @returns {Promise<{content: string, encoding: string, size: number}>}
   */
  async loadBlobBase64(sha) {
    const { owner, repo } = this.config;
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(sha)}`;
    const data = await this._request(url);
    return {
      content: String((data && data.content) || ""),
      encoding: String((data && data.encoding) || "base64"),
      size: Number(data && data.size) || 0
    };
  }

  /**
   * 上传或替换私有仓库中的二进制文件（传入已编码 base64 字符串）。
   * @param {string} filePath
   * @param {string} base64Content
   * @param {string|null} sha
   * @param {string} commitMsg
   * @returns {Promise<{sha: string|null, path: string}>}
   */
  async saveBinaryFileBase64(filePath, base64Content, sha, commitMsg) {
    const { owner, repo, branch } = this.config;
    const cleanPath = String(filePath || "").trim().replace(/^\/+|\/+$/g, "");
    const encodedPath = cleanPath.split("/").map(encodeURIComponent).join("/");
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
    const body = {
      message: commitMsg || `portraits: update ${cleanPath}`,
      content: String(base64Content || "").replace(/\s+/g, ""),
      branch
    };
    if (sha) {
      body.sha = sha;
    }
    const res = await this._request(url, {
      method: "PUT",
      body: JSON.stringify(body)
    });
    return {
      sha: res && res.content ? res.content.sha : null,
      path: cleanPath
    };
  }
}
