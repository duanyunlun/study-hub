/* 跨设备实时云端「感悟集」引擎（直连 GitHub 私有仓库 Contents API，零本地笔记孤岛） */
(function () {
  const CFG_KEY = "hub_notes_cfg";
  const DEFAULT_CFG = {
    owner: "duanyunlun",
    repo: "study-notes",
    branch: "main",
    token: ""
  };
  const INDEX_PATH = "index.json";
  const listeners = new Set();
  const indexCache = {
    loaded: false,
    keys: new Set(),
    inflight: null,
    gen: 0
  };

  function resetIndexCache() {
    indexCache.loaded = false;
    indexCache.keys = new Set();
    indexCache.inflight = null;
    indexCache.gen++;
  }

  function getConfig() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return { ...DEFAULT_CFG };
      const parsed = JSON.parse(raw);
      return {
        owner: String(parsed.owner || DEFAULT_CFG.owner).trim(),
        repo: String(parsed.repo || DEFAULT_CFG.repo).trim(),
        branch: String(parsed.branch || DEFAULT_CFG.branch).trim(),
        token: String(parsed.token || "").trim()
      };
    } catch (_) {
      return { ...DEFAULT_CFG };
    }
  }

  function saveConfig(cfg) {
    const clean = {
      owner: String(cfg.owner || DEFAULT_CFG.owner).trim(),
      repo: String(cfg.repo || DEFAULT_CFG.repo).trim(),
      branch: String(cfg.branch || DEFAULT_CFG.branch).trim(),
      token: String(cfg.token || "").trim()
    };
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(clean));
    } catch (_) {}
    emitConfigChange();
    return clean;
  }

  function clearConfig() {
    try {
      localStorage.removeItem(CFG_KEY);
    } catch (_) {}
    emitConfigChange();
  }

  function isConfigured(cfg) {
    const c = cfg || getConfig();
    return Boolean(c.owner && c.repo && c.branch && c.token);
  }

  function onConfigChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function emitConfigChange() {
    resetIndexCache();
    const cfg = getConfig();
    listeners.forEach((fn) => {
      try { fn(cfg); } catch (_) {}
    });
  }

  // UTF-8 safe Base64 helpers (do NOT use raw btoa/atob on Chinese strings)
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function notePath(docKey) {
    const clean = String(docKey || "")
      .replace(/^\/+/, "")
      .replace(/\.md$/i, "");
    if (!clean || clean.includes("..") || clean.includes("\\")) {
      throw new Error("非法的笔记键: " + docKey);
    }
    return "notes/" + clean + ".md";
  }

  function encodeGitHubPath(p) {
    return p.split("/").map((s) => encodeURIComponent(s)).join("/");
  }

  function apiBase(cfg) {
    return "https://api.github.com/repos/" + encodeURIComponent(cfg.owner) + "/" + encodeURIComponent(cfg.repo) + "/contents/";
  }

  function apiHeaders(cfg) {
    return {
      Authorization: "Bearer " + cfg.token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
  }

  function formatApiError(status, bodyText) {
    let msg = "";
    try {
      const j = JSON.parse(bodyText);
      if (j && j.message) msg = j.message;
    } catch (_) {}
    if (status === 401) return "Token 无效或已过期（401）";
    if (status === 403) return "权限不足或触发速率限制（403）：请确认已授予该私有库 Contents 读写权限";
    if (status === 404) return "仓库或文件不存在（404）：请核对 owner/repo 与 Token 授权仓库";
    if (status === 409) return "云端版本已更新（409 冲突）";
    return "GitHub API 错误（" + status + "）" + (msg ? "：" + msg : "");
  }

  async function ghGetFile(path, cfgOverride) {
    const cfg = cfgOverride || getConfig();
    if (!isConfigured(cfg)) {
      const err = new Error("尚未配置私有笔记库 Token");
      err.code = "NO_CONFIG";
      throw err;
    }
    const url = apiBase(cfg) + encodeGitHubPath(path) + "?ref=" + encodeURIComponent(cfg.branch) + "&t=" + Date.now();
    const resp = await fetch(url, {
      method: "GET",
      headers: apiHeaders(cfg),
      cache: "no-store"
    });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      const err = new Error(formatApiError(resp.status, txt));
      err.status = resp.status;
      throw err;
    }
    const data = await resp.json();
    return {
      sha: data.sha,
      content: base64ToUtf8(data.content || "")
    };
  }

  async function ghPutFile(path, content, message, sha, cfgOverride) {
    const cfg = cfgOverride || getConfig();
    if (!isConfigured(cfg)) {
      const err = new Error("尚未配置私有笔记库 Token");
      err.code = "NO_CONFIG";
      throw err;
    }
    const payload = {
      message,
      content: utf8ToBase64(content),
      branch: cfg.branch
    };
    if (sha) payload.sha = sha;
    const resp = await fetch(apiBase(cfg) + encodeGitHubPath(path), {
      method: "PUT",
      headers: {
        ...apiHeaders(cfg),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      cache: "no-store"
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      const err = new Error(formatApiError(resp.status, txt));
      err.status = resp.status;
      throw err;
    }
    const data = await resp.json();
    return {
      sha: data && data.content ? data.content.sha : undefined
    };
  }

  async function ghDeleteFile(path, message, sha, cfgOverride) {
    const cfg = cfgOverride || getConfig();
    if (!isConfigured(cfg)) {
      const err = new Error("尚未配置私有笔记库 Token");
      err.code = "NO_CONFIG";
      throw err;
    }
    const resp = await fetch(apiBase(cfg) + encodeGitHubPath(path), {
      method: "DELETE",
      headers: {
        ...apiHeaders(cfg),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ message, sha, branch: cfg.branch }),
      cache: "no-store"
    });
    if (resp.status === 404) return true;
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      const err = new Error(formatApiError(resp.status, txt));
      err.status = resp.status;
      throw err;
    }
    return true;
  }

  // YAML Frontmatter helpers (Obsidian-compatible)
  function yamlStr(val) {
    return JSON.stringify(String(val == null ? "" : val));
  }

  function parseTags(raw) {
    if (Array.isArray(raw)) {
      return raw.map((t) => String(t).trim()).filter(Boolean);
    }
    return String(raw || "")
      .split(/[,，、\s]+/)
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean);
  }

  function serializeNote(meta, body) {
    const tags = parseTags(meta.tags);
    const lines = [
      "---",
      "docKey: " + yamlStr(meta.docKey || ""),
      "title: " + yamlStr(meta.title || ""),
      "topic: " + yamlStr(meta.topic || ""),
      "topicTitle: " + yamlStr(meta.topicTitle || ""),
      "author: " + yamlStr(meta.author || ""),
      "status: " + yamlStr(meta.status || ""),
      "tags: [" + tags.map((t) => yamlStr(t)).join(", ") + "]",
      "url: " + yamlStr(meta.url || ""),
      "updatedAt: " + yamlStr(meta.updatedAt || nowIso()),
      "---",
      ""
    ];
    return lines.join("\n") + String(body || "").replace(/\r\n/g, "\n").trim() + "\n";
  }

  function parseNote(rawMd) {
    const text = String(rawMd || "").replace(/\r\n/g, "\n");
    const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) {
      return { meta: { tags: [] }, body: text.trim() };
    }
    const meta = { tags: [] };
    m[1].split("\n").forEach((line) => {
      const idx = line.indexOf(":");
      if (idx === -1) return;
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (key === "tags") {
        try {
          const arr = JSON.parse(val);
          if (Array.isArray(arr)) {
            meta.tags = arr.map((x) => String(x).trim()).filter(Boolean);
            return;
          }
        } catch (_) {}
        meta.tags = parseTags(val.replace(/^\[|\]$/g, ""));
      } else {
        try {
          if (val.startsWith('"') && val.endsWith('"')) {
            meta[key] = JSON.parse(val);
            return;
          }
        } catch (_) {}
        meta[key] = val.replace(/^['"]|['"]$/g, "");
      }
    });
    return { meta, body: m[2].trim() };
  }

  function nowIso() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
    );
  }

  function makeExcerpt(body) {
    const flat = String(body || "")
      .replace(/\s+/g, " ")
      .replace(/[#>*_`]/g, "")
      .trim();
    return flat.length > 110 ? flat.slice(0, 110) + "…" : flat;
  }

  async function testConnection(cfgOverride) {
    const cfg = cfgOverride || getConfig();
    if (!cfg.owner || !cfg.repo || !cfg.branch || !cfg.token) {
      throw new Error("请完整填写 owner、repo、branch 与 Token");
    }
    const repoResp = await fetch(
      "https://api.github.com/repos/" + encodeURIComponent(cfg.owner) + "/" + encodeURIComponent(cfg.repo),
      { method: "GET", headers: apiHeaders(cfg), cache: "no-store" }
    );
    if (!repoResp.ok) {
      const txt = await repoResp.text().catch(() => "");
      throw new Error(formatApiError(repoResp.status, txt));
    }
    const repoInfo = await repoResp.json();
    const idxFile = await ghGetFile(INDEX_PATH, cfg);
    return {
      fullName: repoInfo.full_name || cfg.owner + "/" + cfg.repo,
      isPrivate: Boolean(repoInfo.private),
      hasIndex: Boolean(idxFile)
    };
  }

  async function fetchIndex() {
    const myGen = indexCache.gen;
    const file = await ghGetFile(INDEX_PATH);
    if (!file) {
      if (myGen === indexCache.gen) {
        indexCache.loaded = true;
        indexCache.keys = new Set();
      }
      return { sha: undefined, notes: {} };
    }
    let obj;
    try {
      obj = JSON.parse(file.content);
    } catch (_) {
      throw new Error("云端索引 index.json 格式损坏，已中止读写以防数据丢失");
    }
    const notes = obj && typeof obj.notes === "object" && obj.notes ? obj.notes : {};
    if (myGen === indexCache.gen) {
      indexCache.loaded = true;
      indexCache.keys = new Set(Object.keys(notes));
    }
    return {
      sha: file.sha,
      notes
    };
  }

  async function loadIndexKeys(force) {
    if (!isConfigured()) {
      resetIndexCache();
      return new Set();
    }
    if (indexCache.loaded && !force) return indexCache.keys;
    if (indexCache.inflight && !force) return indexCache.inflight;
    const myGen = indexCache.gen;
    const p = fetchIndex()
      .then((res) => {
        if (myGen === indexCache.gen) {
          indexCache.inflight = null;
          return indexCache.keys;
        }
        return new Set(Object.keys(res.notes || {}));
      })
      .catch((err) => {
        if (myGen === indexCache.gen) indexCache.inflight = null;
        throw err;
      });
    indexCache.inflight = p;
    return p;
  }

  function hasRemoteNote(docKey) {
    if (!docKey || !indexCache.loaded) return false;
    return indexCache.keys.has(docKey);
  }

  async function updateIndexEntry(docKey, entryOrNull, retryLeft = 1) {
    const idx = await fetchIndex();
    const nextNotes = { ...idx.notes };
    if (entryOrNull) {
      nextNotes[docKey] = entryOrNull;
    } else {
      delete nextNotes[docKey];
    }
    const content = JSON.stringify({ version: 1, notes: nextNotes }, null, 2) + "\n";
    const msg = entryOrNull ? "note index: update " + docKey : "note index: remove " + docKey;
    try {
      await ghPutFile(INDEX_PATH, content, msg, idx.sha);
    } catch (err) {
      if (err && err.status === 409 && retryLeft > 0) {
        return updateIndexEntry(docKey, entryOrNull, retryLeft - 1);
      }
      throw err;
    }
  }

  async function fetchNote(docKey) {
    const file = await ghGetFile(notePath(docKey));
    if (!file) return null;
    const parsed = parseNote(file.content);
    return {
      sha: file.sha,
      meta: parsed.meta,
      body: parsed.body
    };
  }

  async function saveNote({ docKey, title, topic, topicTitle, author, url, tags, status, body, sha }) {
    const cleanTags = parseTags(tags);
    const updatedAt = nowIso();
    const meta = {
      docKey,
      title: title || docKey,
      topic: topic || "general",
      topicTitle: topicTitle || "",
      author: author || "",
      status: status || "",
      tags: cleanTags,
      url: url || "",
      updatedAt
    };
    const md = serializeNote(meta, body);
    const putRes = await ghPutFile(
      notePath(docKey),
      md,
      "note: " + (title || docKey),
      sha || undefined
    );

    const cleanBody = String(body || "").replace(/\r\n/g, "\n").trim();
    const indexEntry = {
      docKey,
      title: meta.title,
      topic: meta.topic,
      topicTitle: meta.topicTitle,
      author: meta.author,
      status: meta.status,
      tags: cleanTags,
      url: meta.url,
      excerpt: makeExcerpt(cleanBody),
      updatedAt
    };
    try {
      await updateIndexEntry(docKey, indexEntry);
      if (indexCache.loaded) indexCache.keys.add(docKey);
    } catch (err) {
      if (indexCache.loaded) indexCache.keys.add(docKey);
      const wrapped = err instanceof Error ? err : new Error(String(err || "索引同步失败"));
      wrapped.savedSha = putRes.sha;
      wrapped.savedBody = cleanBody;
      wrapped.savedMeta = meta;
      wrapped.indexSyncFailed = true;
      throw wrapped;
    }
    return {
      sha: putRes.sha,
      meta,
      body: cleanBody
    };
  }

  async function removeIndexEntry(docKey) {
    await updateIndexEntry(docKey, null);
    if (indexCache.loaded) indexCache.keys.delete(docKey);
    return true;
  }

  async function deleteNote(docKey, sha) {
    await ghDeleteFile(notePath(docKey), "note: delete " + docKey, sha);
    try {
      await updateIndexEntry(docKey, null);
      if (indexCache.loaded) indexCache.keys.delete(docKey);
    } catch (err) {
      if (indexCache.loaded) indexCache.keys.delete(docKey);
      const wrapped = err instanceof Error ? err : new Error(String(err || "索引更新失败"));
      wrapped.deletedFile = true;
      throw wrapped;
    }
    return true;
  }

  // Modal: GitHub private notes repo config
  function openConfigModal(onSaved) {
    const old = document.getElementById("hub-notes-modal");
    if (old) old.remove();

    const cfg = getConfig();
    const backdrop = document.createElement("div");
    backdrop.id = "hub-notes-modal";
    backdrop.className = "hub-modal-backdrop";
    backdrop.innerHTML =
      '<div class="hub-modal" role="dialog" aria-modal="true" aria-label="云端感悟库同步设置">' +
        '<h3>云端感悟库同步设置</h3>' +
        '<p class="hub-modal-sub">所有感悟均实时读写到你自己的 <strong>GitHub 私有仓库</strong>（标准 Markdown，兼容 Obsidian），公开站不存任何密钥或隐私内容。Token 仅保存在当前浏览器本地。</p>' +
        '<div class="hub-guide">' +
          '<strong>首次配置只需 3 步（Fine-grained Token 最小权限）：</strong>' +
          '<ol>' +
            '<li>打开 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub 创建 Token 页面</a>（名称如 <code>study-notes-sync</code>，过期时间按需选）。</li>' +
            '<li><strong>Repository access</strong> 选择 <code>Only select repositories</code> → 仅勾选 <code>' + esc(cfg.owner + "/" + cfg.repo) + '</code>。</li>' +
            '<li><strong>Repository permissions</strong> → 将 <code>Contents</code> 设为 <strong>Read and write</strong>，生成后粘贴到下方。</li>' +
          '</ol>' +
        '</div>' +
        '<div class="hub-field-row">' +
          '<div class="hub-field"><label>Owner</label><input class="hub-input" id="hn-owner" value="' + esc(cfg.owner) + '"></div>' +
          '<div class="hub-field"><label>私有仓库名</label><input class="hub-input" id="hn-repo" value="' + esc(cfg.repo) + '"></div>' +
          '<div class="hub-field"><label>分支</label><input class="hub-input" id="hn-branch" value="' + esc(cfg.branch) + '"></div>' +
        '</div>' +
        '<div class="hub-field">' +
          '<label>GitHub Token（仅限本私有库读写）</label>' +
          '<div class="hub-token-wrap">' +
            '<input class="hub-input" id="hn-token" type="password" placeholder="github_pat_..." value="' + esc(cfg.token) + '" autocomplete="off">' +
            '<button type="button" class="hub-btn hub-btn-sm" id="hn-toggle-vis">显示</button>' +
          '</div>' +
        '</div>' +
        '<div class="hub-modal-msg" id="hn-msg"></div>' +
        '<div class="hub-modal-foot">' +
          '<button type="button" class="hub-btn hub-btn-danger hub-btn-sm" id="hn-clear"' + (cfg.token ? "" : " disabled") + '>断开并清除本机 Token</button>' +
          '<div class="hub-modal-foot-right">' +
            '<button type="button" class="hub-btn" id="hn-cancel">取消</button>' +
            '<button type="button" class="hub-btn hub-btn-primary" id="hn-save">测试并保存</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(backdrop);

    const tokenInput = backdrop.querySelector("#hn-token");
    const msgEl = backdrop.querySelector("#hn-msg");
    const saveBtn = backdrop.querySelector("#hn-save");
    const close = () => {
      document.removeEventListener("keydown", onEsc);
      backdrop.remove();
    };
    const onEsc = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onEsc);

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    backdrop.querySelector("#hn-cancel").addEventListener("click", close);
    backdrop.querySelector("#hn-toggle-vis").addEventListener("click", (e) => {
      const isPwd = tokenInput.type === "password";
      tokenInput.type = isPwd ? "text" : "password";
      e.currentTarget.textContent = isPwd ? "隐藏" : "显示";
    });
    backdrop.querySelector("#hn-clear").addEventListener("click", () => {
      clearConfig();
      close();
      if (typeof onSaved === "function") onSaved(getConfig());
    });
    saveBtn.addEventListener("click", async () => {
      const next = {
        owner: backdrop.querySelector("#hn-owner").value.trim(),
        repo: backdrop.querySelector("#hn-repo").value.trim(),
        branch: backdrop.querySelector("#hn-branch").value.trim() || "main",
        token: tokenInput.value.trim()
      };
      msgEl.className = "hub-modal-msg";
      msgEl.textContent = "正在验证云端私有仓库连接…";
      saveBtn.disabled = true;
      try {
        const info = await testConnection(next);
        saveConfig(next);
        msgEl.className = "hub-modal-msg ok";
        msgEl.textContent = "连接成功：" + info.fullName + (info.isPrivate ? "（私有库）" : "（注意：当前为公开库）");
        setTimeout(() => {
          close();
          if (typeof onSaved === "function") onSaved(next);
        }, 450);
      } catch (err) {
        msgEl.className = "hub-modal-msg err";
        msgEl.textContent = err.message || "连接失败";
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  // Reusable journal panel mounted inside reader pages or right-edge drawer
  function mountPanel(container, options) {
    const el = typeof container === "string" ? document.getElementById(container) : container;
    if (!el) return null;
    const opts = options || {};
    const isLazy = Boolean(opts.lazy);

    let currentCtx = null;
    let currentSha = undefined;
    let dirty = false;
    let reqSeq = 0;
    let isSaving = false;
    let inFlightKey = "";
    let loadedKey = "";

    function notifyNoteChange(docKey, exists) {
      if (typeof opts.onNoteChange === "function") {
        try { opts.onNoteChange(docKey, exists); } catch (_) {}
      }
    }

    function renderDisconnected() {
      el.innerHTML =
        '<section class="note-card note-journal">' +
          '<div class="journal-head">' +
            '<span class="journal-title">我的感悟</span>' +
            '<span class="journal-status">未连接云端</span>' +
          '</div>' +
          '<div class="journal-disconnected">' +
            '<span>连接私有 GitHub 笔记库后，可随时写感悟、打标签并跨设备实时同步。</span>' +
            '<button type="button" class="hub-btn hub-btn-primary hub-btn-sm" data-j="cfg">连接私有笔记库</button>' +
          '</div>' +
        '</section>';
    }

    function renderEditor(stateText, stateCls, noteObj, alertHtml, loading) {
      const body = noteObj ? noteObj.body : "";
      const tags = noteObj && noteObj.meta && Array.isArray(noteObj.meta.tags) ? noteObj.meta.tags.join(" ") : "";
      const status = noteObj && noteObj.meta ? (noteObj.meta.status || "") : "";
      const hasRemote = Boolean(currentSha);
      const dis = loading ? " disabled" : "";
      el.innerHTML =
        '<section class="note-card note-journal">' +
          '<div class="journal-head">' +
            '<span class="journal-title">我的感悟</span>' +
            '<span class="journal-status ' + (stateCls || "") + '" data-j-status>' + esc(stateText) + '</span>' +
          '</div>' +
          '<textarea class="journal-textarea" data-j-body placeholder="记下此刻的想法、摘句或理解（支持 Markdown，Ctrl+S 直接保存到云端）…"' + dis + '>' + esc(body) + '</textarea>' +
          '<div class="journal-meta-row">' +
            '<input class="journal-input" data-j-tags placeholder="标签（空格或逗号分隔，如：金句 启发）" value="' + esc(tags) + '"' + dis + '>' +
            '<select class="journal-select" data-j-mark aria-label="阅读状态"' + dis + '>' +
              '<option value=""' + (status === "" ? " selected" : "") + '>未标记</option>' +
              '<option value="已读"' + (status === "已读" ? " selected" : "") + '>已读</option>' +
              '<option value="重点收藏"' + (status === "重点收藏" ? " selected" : "") + '>重点收藏</option>' +
            '</select>' +
          '</div>' +
          (alertHtml || "") +
          '<div class="journal-actions">' +
            '<div class="journal-actions-left">' +
              '<button type="button" class="hub-btn hub-btn-sm" data-j="refresh"' + dis + '>刷新云端</button>' +
              '<button type="button" class="hub-btn hub-btn-sm" data-j="cfg">同步设置</button>' +
              (hasRemote ? '<button type="button" class="hub-btn hub-btn-danger hub-btn-sm" data-j="del"' + dis + '>删除</button>' : '') +
            '</div>' +
            '<div class="journal-actions-right">' +
              '<button type="button" class="hub-btn hub-btn-primary hub-btn-sm" data-j="save"' + dis + '>保存到云端</button>' +
            '</div>' +
          '</div>' +
        '</section>';
    }

    function setStatus(text, cls) {
      const s = el.querySelector("[data-j-status]");
      if (s) {
        s.className = "journal-status " + (cls || "");
        s.textContent = text;
      }
    }

    async function loadFromCloud(ctx, force) {
      if (!ctx || !ctx.docKey) {
        reqSeq++;
        inFlightKey = "";
        loadedKey = "";
        currentSha = undefined;
        dirty = false;
        isSaving = false;
        el.innerHTML = "";
        return;
      }
      if (!isConfigured()) {
        reqSeq++;
        inFlightKey = "";
        loadedKey = "";
        currentSha = undefined;
        dirty = false;
        isSaving = false;
        renderDisconnected();
        return;
      }
      if (!force && inFlightKey === ctx.docKey) return;
      const mySeq = ++reqSeq;
      inFlightKey = ctx.docKey;
      loadedKey = "";
      currentSha = undefined;
      dirty = false;
      isSaving = false;
      renderEditor("正在拉取云端…", "", null, "", true);
      try {
        const res = await fetchNote(ctx.docKey);
        if (mySeq !== reqSeq) return;
        inFlightKey = "";
        loadedKey = ctx.docKey;
        currentSha = res ? res.sha : undefined;
        if (indexCache.loaded) {
          if (res) indexCache.keys.add(ctx.docKey);
          else indexCache.keys.delete(ctx.docKey);
        }
        notifyNoteChange(ctx.docKey, Boolean(res));
        const statusMsg = res && res.meta && res.meta.updatedAt
          ? "云端已同步 · " + res.meta.updatedAt
          : "云端暂无感悟，可直接记录";
        renderEditor(statusMsg, res ? "ok" : "", res);
      } catch (err) {
        if (mySeq !== reqSeq) return;
        inFlightKey = "";
        renderEditor("加载失败", "err", null, '<div class="journal-alert"><span>' + esc(err.message || "无法读取云端") + '</span><button type="button" class="hub-btn hub-btn-sm" data-j="refresh">重试</button></div>');
      }
    }

    async function doSave(forceOverwrite) {
      if (isSaving || !currentCtx || !isConfigured()) return;
      if (inFlightKey === currentCtx.docKey || loadedKey !== currentCtx.docKey) return;
      const bodyEl = el.querySelector("[data-j-body]");
      const tagsEl = el.querySelector("[data-j-tags]");
      const markEl = el.querySelector("[data-j-mark]");
      const saveBtn = el.querySelector('[data-j="save"]');
      if (!bodyEl || !saveBtn || saveBtn.disabled) return;

      const body = bodyEl.value.trim();
      const tags = tagsEl ? tagsEl.value : "";
      const status = markEl ? markEl.value : "";
      if (!body && !status && !parseTags(tags).length) {
        setStatus("请先写点感悟或选择标记", "warn");
        return;
      }

      const saveCtx = { ...currentCtx };
      const saveSeq = reqSeq;
      const stillActive = () => saveSeq === reqSeq && currentCtx && currentCtx.docKey === saveCtx.docKey;

      isSaving = true;
      saveBtn.disabled = true;
      setStatus("正在保存到云端…", "");
      try {
        let shaToUse = currentSha;
        if (forceOverwrite) {
          const latest = await fetchNote(saveCtx.docKey);
          shaToUse = latest ? latest.sha : undefined;
        }
        const saved = await saveNote({
          ...saveCtx,
          tags,
          status,
          body,
          sha: shaToUse
        });
        notifyNoteChange(saveCtx.docKey, true);
        if (!stillActive()) return;
        currentSha = saved.sha;
        loadedKey = saveCtx.docKey;
        dirty = false;
        isSaving = false;
        renderEditor("已实时同步 · " + saved.meta.updatedAt, "ok", saved);
      } catch (err) {
        if (err && err.indexSyncFailed && err.savedSha) {
          notifyNoteChange(saveCtx.docKey, true);
        }
        if (!stillActive()) return;
        isSaving = false;
        if (err && err.indexSyncFailed && err.savedSha) {
          currentSha = err.savedSha;
          loadedKey = saveCtx.docKey;
          dirty = false;
          const snapshot = { body, meta: err.savedMeta || { tags: parseTags(tags), status } };
          renderEditor(
            "正文已保存，索引待重试",
            "warn",
            snapshot,
            '<div class="journal-alert">' +
              '<span>正文已写入云端私有库，但索引更新失败：' + esc(err.message || "网络错误") + '</span>' +
              '<button type="button" class="hub-btn hub-btn-primary hub-btn-sm" data-j="save">重试同步索引</button>' +
            '</div>'
          );
        } else if (err && err.status === 409) {
          const snapshot = { body, meta: { tags: parseTags(tags), status } };
          renderEditor(
            "云端有更新（冲突）",
            "warn",
            snapshot,
            '<div class="journal-alert">' +
              '<span>另一台设备刚更新了本篇感悟。</span>' +
              '<span><button type="button" class="hub-btn hub-btn-sm" data-j="refresh">拉取最新</button> ' +
              '<button type="button" class="hub-btn hub-btn-primary hub-btn-sm" data-j="force-save">用当前内容覆盖</button></span>' +
            '</div>'
          );
        } else {
          setStatus("保存失败：" + (err.message || "网络错误"), "err");
          const curSaveBtn = el.querySelector('[data-j="save"]');
          if (curSaveBtn) curSaveBtn.disabled = false;
        }
      }
    }

    async function doDelete() {
      if (isSaving || !currentCtx || !currentSha) return;
      if (!confirm("确定从云端私有库删除《" + (currentCtx.title || "") + "》的这条感悟吗？")) return;
      const delCtx = { ...currentCtx };
      const delSeq = reqSeq;
      const stillActive = () => delSeq === reqSeq && currentCtx && currentCtx.docKey === delCtx.docKey;
      isSaving = true;
      setStatus("正在删除…", "");
      try {
        await deleteNote(delCtx.docKey, currentSha);
        notifyNoteChange(delCtx.docKey, false);
        if (!stillActive()) return;
        currentSha = undefined;
        dirty = false;
        isSaving = false;
        renderEditor("已从云端删除", "", null);
      } catch (err) {
        if (err && err.deletedFile) notifyNoteChange(delCtx.docKey, false);
        if (!stillActive()) return;
        isSaving = false;
        if (err && err.deletedFile) {
          currentSha = undefined;
          dirty = false;
          renderEditor("正文已删除，索引待刷新", "warn", null, '<div class="journal-alert"><span>正文已移除，但索引更新失败：' + esc(err.message || "网络错误") + '</span><button type="button" class="hub-btn hub-btn-sm" data-j="refresh">刷新</button></div>');
        } else {
          setStatus("删除失败：" + (err.message || "网络错误"), "err");
        }
      }
    }

    el.addEventListener("input", () => {
      if (!isConfigured() || (currentCtx && inFlightKey === currentCtx.docKey)) return;
      dirty = true;
      setStatus("未保存（Ctrl+S 保存）", "warn");
    });

    el.addEventListener("change", (e) => {
      if (e.target && e.target.matches("[data-j-mark]")) {
        if (!isConfigured() || (currentCtx && inFlightKey === currentCtx.docKey)) return;
        dirty = true;
        setStatus("未保存（Ctrl+S 保存）", "warn");
      }
    });

    el.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        const saveBtn = el.querySelector('[data-j="save"]');
        if (el.querySelector("[data-j-body]") && saveBtn && !saveBtn.disabled && !isSaving && (!currentCtx || inFlightKey !== currentCtx.docKey)) {
          e.preventDefault();
          doSave(false);
        }
      }
    });

    el.addEventListener("click", (e) => {
      const act = e.target.closest("[data-j]");
      if (!act) return;
      const cmd = act.getAttribute("data-j");
      if (cmd === "cfg") {
        if (typeof opts.onOpenConfig === "function") {
          opts.onOpenConfig();
        } else {
          openConfigModal(() => loadFromCloud(currentCtx, true));
        }
      } else if (cmd === "refresh") {
        loadFromCloud(currentCtx, true);
      } else if (cmd === "save") {
        doSave(false);
      } else if (cmd === "force-save") {
        doSave(true);
      } else if (cmd === "del") {
        doDelete();
      }
    });

    const unsub = onConfigChange(() => {
      loadedKey = "";
      inFlightKey = "";
      if (currentCtx && (!isLazy || opts.shouldLoad === undefined || opts.shouldLoad())) {
        loadFromCloud(currentCtx, true);
      } else if (currentCtx && !isConfigured()) {
        renderDisconnected();
      }
    });

    return {
      setContext(ctx, forceLoad) {
        const nextKey = ctx ? ctx.docKey : "";
        const prevKey = currentCtx ? currentCtx.docKey : "";
        currentCtx = ctx;
        if (!nextKey) {
          loadFromCloud(null, false);
          return;
        }
        if (isLazy && !forceLoad) {
          if (nextKey !== prevKey) {
            loadedKey = "";
            inFlightKey = "";
            dirty = false;
            reqSeq++;
            isSaving = false;
          }
          return;
        }
        if (nextKey === prevKey && (inFlightKey === nextKey || (loadedKey === nextKey && !forceLoad) || (dirty && !forceLoad))) {
          return;
        }
        loadFromCloud(ctx, Boolean(forceLoad));
      },
      load() {
        if (!currentCtx) return;
        if (loadedKey === currentCtx.docKey && isConfigured()) return;
        loadFromCloud(currentCtx, false);
      },
      reload() {
        if (currentCtx) loadFromCloud(currentCtx, true);
      },
      isDirty() {
        return dirty;
      },
      destroy: unsub
    };
  }

  window.HubNotes = {
    getConfig,
    saveConfig,
    clearConfig,
    isConfigured,
    onConfigChange,
    testConnection,
    fetchIndex,
    loadIndexKeys,
    hasRemoteNote,
    fetchNote,
    saveNote,
    deleteNote,
    removeIndexEntry,
    parseTags,
    openConfigModal,
    mountPanel
  };
})();
