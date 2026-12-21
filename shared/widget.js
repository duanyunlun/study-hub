/* 可嵌入任意静态页面的右侧「感悟」浮窗组件（1 行 script 接入，零外部依赖） */
(function () {
  if (window.StudyNotesWidget) return;

  const CFG_KEY = "hub_notes_cfg";
  const scriptEl = document.currentScript;

  function detectHubBase() {
    if (scriptEl && scriptEl.src) {
      try {
        const u = new URL(scriptEl.src, location.href);
        const idx = u.pathname.indexOf("/shared/widget.js");
        if (idx !== -1) {
          return u.origin + u.pathname.slice(0, idx + 1);
        }
        return new URL("../", u).href;
      } catch (_) {}
    }
    return "https://duanyunlun.github.io/study-hub/";
  }

  const HUB_BASE = detectHubBase();
  const NOTES_JS_URL = HUB_BASE + "shared/notes.js";
  const NOTES_PAGE_URL = HUB_BASE + "notes/";

  function attr(name) {
    return scriptEl ? String(scriptEl.getAttribute(name) || "").trim() : "";
  }

  function cleanSlugPath(pathname) {
    return String(pathname || "/")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\/index\.html?$/i, "")
      .replace(/\.html?$/i, "")
      .replace(/[^a-zA-Z0-9_\-./\u4e00-\u9fa5]/g, "-") || "index";
  }

  function deriveInitialContext() {
    const pathSegs = location.pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
    const autoTopic = pathSegs[0] && !/\.html?$/i.test(pathSegs[0]) ? pathSegs[0] : "web";
    const topic = attr("data-topic") || autoTopic;
    const topicTitle = attr("data-topic-title") || topic;
    const rawPath = cleanSlugPath(location.pathname);
    const docKey = attr("data-doc-key") || (topic + "/" + rawPath.replace(new RegExp("^" + topic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\/"), ""));
    const title = attr("data-title") || document.title || docKey;
    const author = attr("data-author") || "";
    const url = attr("data-url") || location.href;
    return { docKey, title, topic, topicTitle, author, url };
  }

  function readLocalConfig() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      return p && typeof p === "object" ? p : null;
    } catch (_) {
      return null;
    }
  }

  function isConfiguredLocal() {
    if (window.HubNotes && typeof window.HubNotes.isConfigured === "function") {
      return window.HubNotes.isConfigured();
    }
    const c = readLocalConfig();
    return Boolean(c && c.owner && c.repo && c.branch && c.token);
  }

  function detectTheme() {
    const docAttr = document.documentElement.getAttribute("data-theme");
    if (docAttr === "dark" || docAttr === "light") return docAttr;
    try {
      const saved = localStorage.getItem("hub_theme") || localStorage.getItem("gd_yuwen_theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch (_) {}
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function injectStyles() {
    if (document.getElementById("snw-styles")) return;
    const style = document.createElement("style");
    style.id = "snw-styles";
    style.textContent = [
      /* Scoped theme tokens */
      '.snw-root, .snw-modal-scope {',
      '  --snw-bg: #EAE6DC;',
      '  --snw-surface: #F6F3EA;',
      '  --snw-soft: #EFECE2;',
      '  --snw-card: #F8F5EE;',
      '  --snw-hover: #E9E4D8;',
      '  --snw-border: #DDD6C8;',
      '  --snw-border-strong: #C9C0AE;',
      '  --snw-text: #26231F;',
      '  --snw-body: #2B2722;',
      '  --snw-sec: #5A5349;',
      '  --snw-muted: #7C7366;',
      '  --snw-primary: #2B5E9C;',
      '  --snw-primary-bg: #E1EAF4;',
      '  --snw-on-primary: #F8FAFC;',
      '  --snw-ok: #1F6B3B;',
      '  --snw-warn-bg: #F5E8D0;',
      '  --snw-warn-fg: #9A4E0B;',
      '  --snw-warn-border: #E5D4B3;',
      '  --snw-shadow: -8px 0 32px rgba(28, 22, 12, 0.16);',
      '  --snw-fab-shadow: -2px 4px 14px rgba(28, 22, 12, 0.14);',
      '  --snw-font: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif;',
      '  font-family: var(--snw-font);',
      '  color: var(--snw-text);',
      '  line-height: 1.5;',
      '}',
      '.snw-root[data-snw-theme="dark"], .snw-modal-scope[data-snw-theme="dark"] {',
      '  --snw-bg: #13161B;',
      '  --snw-surface: #1B1F26;',
      '  --snw-soft: #15191F;',
      '  --snw-card: #20252E;',
      '  --snw-hover: #262C37;',
      '  --snw-border: #2C3340;',
      '  --snw-border-strong: #3C4657;',
      '  --snw-text: #DCE1E8;',
      '  --snw-body: #D7DCE3;',
      '  --snw-sec: #9DA7B5;',
      '  --snw-muted: #7B8696;',
      '  --snw-primary: #6BA6FF;',
      '  --snw-primary-bg: #1F2E44;',
      '  --snw-on-primary: #0F1722;',
      '  --snw-ok: #6FD493;',
      '  --snw-warn-bg: #332718;',
      '  --snw-warn-fg: #F0B66A;',
      '  --snw-warn-border: #4A3B24;',
      '  --snw-shadow: -10px 0 36px rgba(0, 0, 0, 0.45);',
      '  --snw-fab-shadow: -2px 4px 16px rgba(0, 0, 0, 0.35);',
      '}',
      '.snw-root *, .snw-root *::before, .snw-root *::after, .snw-modal-scope *, .snw-modal-scope *::before, .snw-modal-scope *::after { box-sizing: border-box; }',
      /* Right-edge sticky pill button */
      '.snw-fab {',
      '  position: fixed;',
      '  right: 0;',
      '  top: 50%;',
      '  transform: translateY(-50%);',
      '  z-index: 9990;',
      '  display: inline-flex;',
      '  flex-direction: column;',
      '  align-items: center;',
      '  gap: 6px;',
      '  padding: 12px 7px;',
      '  border: 1px solid var(--snw-border-strong);',
      '  border-right: none;',
      '  border-radius: 10px 0 0 10px;',
      '  background: var(--snw-surface);',
      '  color: var(--snw-text);',
      '  font-family: var(--snw-font);',
      '  font-size: 12.5px;',
      '  font-weight: 600;',
      '  letter-spacing: 0.08em;',
      '  cursor: pointer;',
      '  box-shadow: var(--snw-fab-shadow);',
      '  opacity: 0.92;',
      '  transition: padding-right 0.14s ease, opacity 0.14s ease, border-color 0.14s ease, background 0.14s ease;',
      '}',
      '.snw-fab:hover { opacity: 1; padding-right: 11px; border-color: var(--snw-primary); background: var(--snw-card); color: var(--snw-primary); }',
      '.snw-fab-text { writing-mode: vertical-rl; text-orientation: upright; line-height: 1.1; }',
      '.snw-fab-dots { display: flex; flex-direction: column; align-items: center; gap: 4px; }',
      '.snw-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--snw-muted); display: inline-block; flex-shrink: 0; }',
      '.snw-dot.on { background: var(--snw-ok); }',
      '.snw-note-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--snw-primary); display: none; }',
      '.snw-note-dot.has { display: inline-block; }',
      /* Backdrop & Drawer */
      '.snw-backdrop {',
      '  position: fixed;',
      '  inset: 0;',
      '  z-index: 9991;',
      '  background: rgba(10, 12, 16, 0.34);',
      '  opacity: 0;',
      '  pointer-events: none;',
      '  transition: opacity 0.18s ease;',
      '}',
      '.snw-backdrop.open { opacity: 1; pointer-events: auto; }',
      '.snw-drawer {',
      '  position: fixed;',
      '  top: 0;',
      '  right: 0;',
      '  z-index: 9992;',
      '  width: min(440px, 94vw);',
      '  height: 100vh;',
      '  height: 100dvh;',
      '  display: flex;',
      '  flex-direction: column;',
      '  background: var(--snw-surface);',
      '  border-left: 1px solid var(--snw-border);',
      '  box-shadow: var(--snw-shadow);',
      '  transform: translateX(100%);',
      '  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);',
      '}',
      '.snw-drawer.open { transform: translateX(0); }',
      '.snw-head {',
      '  padding: 14px 16px 12px;',
      '  border-bottom: 1px solid var(--snw-border);',
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 10px;',
      '  flex-shrink: 0;',
      '  background: var(--snw-surface);',
      '}',
      '.snw-head-info { min-width: 0; flex: 1; }',
      '.snw-head-top { display: flex; align-items: center; gap: 7px; margin-bottom: 4px; }',
      '.snw-badge { font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 4px; background: var(--snw-primary-bg); color: var(--snw-primary); white-space: nowrap; }',
      '.snw-head-label { font-size: 12px; color: var(--snw-muted); }',
      '.snw-head-title { font-size: 14.5px; font-weight: 700; color: var(--snw-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 0; }',
      '.snw-close {',
      '  border: 1px solid transparent;',
      '  background: transparent;',
      '  color: var(--snw-sec);',
      '  width: 30px;',
      '  height: 30px;',
      '  border-radius: 6px;',
      '  font-size: 19px;',
      '  line-height: 1;',
      '  cursor: pointer;',
      '  flex-shrink: 0;',
      '}',
      '.snw-close:hover { background: var(--snw-hover); color: var(--snw-text); }',
      '.snw-links {',
      '  padding: 8px 16px;',
      '  background: var(--snw-soft);',
      '  border-bottom: 1px solid var(--snw-border);',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: space-between;',
      '  flex-wrap: wrap;',
      '  gap: 8px;',
      '  font-size: 12px;',
      '  flex-shrink: 0;',
      '}',
      '.snw-links-left { display: flex; align-items: center; gap: 10px; }',
      '.snw-link { color: var(--snw-primary); text-decoration: none; font-weight: 500; background: transparent; border: none; padding: 0; font-family: inherit; font-size: 12px; cursor: pointer; }',
      '.snw-link:hover { text-decoration: underline; }',
      '.snw-link-muted { color: var(--snw-sec); }',
      '.snw-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 24px; }',
      '.snw-loading { padding: 32px 12px; text-align: center; font-size: 13px; color: var(--snw-muted); }',
      /* Scoped fallback styles for notes.js mountPanel & modal so standalone external repos need zero extra CSS */
      '.snw-body .note-card.note-journal {',
      '  margin: 0;',
      '  border: 1px solid var(--snw-border);',
      '  border-left: 3.5px solid var(--snw-primary);',
      '  border-radius: 10px;',
      '  background: var(--snw-card);',
      '  padding: 14px 15px;',
      '  box-shadow: 0 1px 2px rgba(0,0,0,0.06);',
      '}',
      '.snw-body .journal-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }',
      '.snw-body .journal-title { font-size: 13.5px; font-weight: 700; color: var(--snw-primary); }',
      '.snw-body .journal-status { font-size: 11.5px; color: var(--snw-muted); }',
      '.snw-body .journal-status.ok { color: var(--snw-ok); }',
      '.snw-body .journal-status.warn { color: var(--snw-warn-fg); }',
      '.snw-body .journal-status.err { color: var(--snw-warn-fg); font-weight: 600; }',
      '.snw-body .journal-disconnected { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; font-size: 13px; color: var(--snw-sec); line-height: 1.65; }',
      '.snw-body .journal-textarea { width: 100%; min-height: 220px; padding: 10px 12px; border: 1px solid var(--snw-border-strong); border-radius: 7px; background: var(--snw-surface); color: var(--snw-body); font-family: inherit; font-size: 14px; line-height: 1.75; resize: vertical; outline: none; }',
      '.snw-body .journal-textarea:focus { border-color: var(--snw-primary); box-shadow: 0 0 0 2px var(--snw-primary-bg); }',
      '.snw-body .journal-meta-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 9px; align-items: center; }',
      '.snw-body .journal-input, .snw-body .journal-select { padding: 6px 9px; border: 1px solid var(--snw-border-strong); border-radius: 6px; background: var(--snw-surface); color: var(--snw-text); font-family: inherit; font-size: 12.5px; outline: none; }',
      '.snw-body .journal-input { flex: 1; min-width: 140px; }',
      '.snw-body .journal-input:focus, .snw-body .journal-select:focus { border-color: var(--snw-primary); }',
      '.snw-body .journal-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 11px; }',
      '.snw-body .journal-actions-left, .snw-body .journal-actions-right { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',
      '.snw-body .journal-alert { margin-top: 9px; padding: 8px 10px; border-radius: 6px; font-size: 12.5px; background: var(--snw-warn-bg); color: var(--snw-warn-fg); border: 1px solid var(--snw-warn-border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
      '.snw-body .hub-btn, .snw-modal-scope .hub-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 6px 12px; border-radius: 6px; border: 1px solid var(--snw-border-strong); background: var(--snw-surface); color: var(--snw-text); font-family: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }',
      '.snw-body .hub-btn:hover:not(:disabled), .snw-modal-scope .hub-btn:hover:not(:disabled) { background: var(--snw-hover); border-color: var(--snw-primary); color: var(--snw-primary); }',
      '.snw-body .hub-btn:disabled, .snw-modal-scope .hub-btn:disabled { opacity: 0.45; cursor: default; }',
      '.snw-body .hub-btn-primary, .snw-modal-scope .hub-btn-primary { background: var(--snw-primary); border-color: var(--snw-primary); color: var(--snw-on-primary); }',
      '.snw-body .hub-btn-primary:hover:not(:disabled), .snw-modal-scope .hub-btn-primary:hover:not(:disabled) { opacity: 0.92; background: var(--snw-primary); border-color: var(--snw-primary); color: var(--snw-on-primary); }',
      '.snw-body .hub-btn-danger, .snw-modal-scope .hub-btn-danger { color: var(--snw-warn-fg); border-color: var(--snw-warn-border); }',
      '.snw-body .hub-btn-danger:hover:not(:disabled), .snw-modal-scope .hub-btn-danger:hover:not(:disabled) { background: var(--snw-warn-bg); border-color: var(--snw-warn-fg); color: var(--snw-warn-fg); }',
      '.snw-body .hub-btn-sm, .snw-modal-scope .hub-btn-sm { padding: 4px 9px; font-size: 12px; }',
      /* Modal scoped styles for external repos without theme.css */
      '.hub-modal-backdrop.snw-modal-scope { position: fixed; inset: 0; z-index: 10000; background: rgba(10, 12, 16, 0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }',
      '.snw-modal-scope .hub-modal { width: 100%; max-width: 480px; max-height: 92vh; overflow-y: auto; background: var(--snw-card); border: 1px solid var(--snw-border); border-radius: 12px; padding: 20px 22px; box-shadow: 0 16px 40px rgba(0, 0, 0, 0.3); color: var(--snw-text); }',
      '.snw-modal-scope .hub-modal h3 { font-size: 16.5px; margin: 0 0 6px; }',
      '.snw-modal-scope .hub-modal-sub { font-size: 12.5px; color: var(--snw-sec); line-height: 1.6; margin: 0 0 14px; }',
      '.snw-modal-scope .hub-field { margin-bottom: 12px; }',
      '.snw-modal-scope .hub-field label { display: block; font-size: 12px; font-weight: 600; color: var(--snw-sec); margin-bottom: 4px; }',
      '.snw-modal-scope .hub-field-row { display: grid; grid-template-columns: 1fr 1fr 0.7fr; gap: 8px; }',
      '.snw-modal-scope .hub-input { width: 100%; padding: 7px 10px; border: 1px solid var(--snw-border-strong); border-radius: 6px; background: var(--snw-surface); color: var(--snw-text); font-family: inherit; font-size: 13px; outline: none; }',
      '.snw-modal-scope .hub-input:focus { border-color: var(--snw-primary); box-shadow: 0 0 0 2px var(--snw-primary-bg); }',
      '.snw-modal-scope .hub-token-wrap { display: flex; gap: 6px; }',
      '.snw-modal-scope .hub-guide { padding: 10px 12px; border-radius: 8px; background: var(--snw-soft); border: 1px solid var(--snw-border); font-size: 12px; line-height: 1.65; color: var(--snw-sec); margin-bottom: 14px; }',
      '.snw-modal-scope .hub-guide a { color: var(--snw-primary); text-decoration: none; }',
      '.snw-modal-scope .hub-guide a:hover { text-decoration: underline; }',
      '.snw-modal-scope .hub-guide ol { margin: 4px 0 0 18px; padding: 0; }',
      '.snw-modal-scope .hub-modal-msg { font-size: 12.5px; margin-bottom: 10px; min-height: 18px; }',
      '.snw-modal-scope .hub-modal-msg.ok { color: var(--snw-ok); }',
      '.snw-modal-scope .hub-modal-msg.err { color: var(--snw-warn-fg); }',
      '.snw-modal-scope .hub-modal-foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-top: 10px; border-top: 1px solid var(--snw-border); }',
      '.snw-modal-scope .hub-modal-foot-right { display: flex; gap: 8px; }',
      /* Ensure modal opened from study-hub pages sits above the drawer too */
      '#hub-notes-modal { z-index: 10000; }',
      '@media (max-width: 520px) { .snw-drawer { width: 100vw; } .snw-modal-scope .hub-field-row { grid-template-columns: 1fr; } }',
      '@media print { .snw-root { display: none !important; } }'
    ].join("\n");
    document.head.appendChild(style);
  }

  let rootEl = null;
  let fabEl = null;
  let dotEl = null;
  let noteDotEl = null;
  let backdropEl = null;
  let drawerEl = null;
  let headTitleEl = null;
  let headBadgeEl = null;
  let bodyEl = null;
  let mountEl = null;

  let currentCtx = deriveInitialContext();
  let isOpen = false;
  let panel = null;
  let notesPromise = null;
  let configUnsub = null;
  let indexLoadedOnce = false;
  const statusListeners = new Set();

  function applyTheme() {
    const t = detectTheme();
    if (rootEl) rootEl.setAttribute("data-snw-theme", t);
    const modal = document.getElementById("hub-notes-modal");
    if (modal && !document.querySelector('link[href*="shared/theme.css"]')) {
      modal.classList.add("snw-modal-scope");
      modal.setAttribute("data-snw-theme", t);
    }
  }

  function updateIndicators() {
    const on = isConfiguredLocal();
    if (dotEl) {
      dotEl.classList.toggle("on", on);
      dotEl.title = on ? "已连接云端感悟库" : "未连接云端感悟库";
    }
    if (noteDotEl) {
      const has = on && window.HubNotes && currentCtx && currentCtx.docKey
        ? window.HubNotes.hasRemoteNote(currentCtx.docKey)
        : false;
      noteDotEl.classList.toggle("has", Boolean(has));
    }
    statusListeners.forEach((fn) => {
      try { fn(on); } catch (_) {}
    });
  }

  function updateHeader() {
    if (!headTitleEl || !headBadgeEl) return;
    if (currentCtx && currentCtx.docKey) {
      headBadgeEl.textContent = currentCtx.topicTitle || currentCtx.topic || "笔记";
      headBadgeEl.style.display = "";
      headTitleEl.textContent = currentCtx.title || currentCtx.docKey;
    } else {
      headBadgeEl.style.display = "none";
      headTitleEl.textContent = "我的感悟";
    }
  }

  function ensureNotesJs() {
    if (window.HubNotes) {
      attachHubNotesHooks();
      return Promise.resolve(window.HubNotes);
    }
    if (notesPromise) return notesPromise;
    notesPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = NOTES_JS_URL;
      s.async = true;
      s.onload = () => {
        if (window.HubNotes) {
          attachHubNotesHooks();
          resolve(window.HubNotes);
        } else {
          notesPromise = null;
          reject(new Error("notes.js 未正确初始化"));
        }
      };
      s.onerror = () => {
        notesPromise = null;
        reject(new Error("无法加载 " + NOTES_JS_URL));
      };
      document.head.appendChild(s);
    });
    return notesPromise;
  }

  function attachHubNotesHooks() {
    if (!window.HubNotes || configUnsub) return;
    configUnsub = window.HubNotes.onConfigChange(() => {
      indexLoadedOnce = false;
      updateIndicators();
      refreshIndicator();
    });
  }

  function ensurePanelMounted() {
    if (panel) return panel;
    if (!window.HubNotes || !mountEl) return null;
    panel = window.HubNotes.mountPanel(mountEl, {
      lazy: true,
      shouldLoad: () => isOpen,
      onOpenConfig: openConfig,
      onNoteChange: () => updateIndicators()
    });
    if (currentCtx) panel.setContext(currentCtx, false);
    return panel;
  }

  async function refreshIndicator() {
    updateIndicators();
    if (!isConfiguredLocal()) return;
    try {
      const hn = await ensureNotesJs();
      await hn.loadIndexKeys(false);
      indexLoadedOnce = true;
      updateIndicators();
    } catch (_) {
      // Quietly ignore indicator refresh failures until user opens drawer
    }
  }

  function decorateModal() {
    if (document.querySelector('link[href*="shared/theme.css"]')) return;
    const modal = document.getElementById("hub-notes-modal");
    if (modal) {
      modal.classList.add("snw-modal-scope");
      modal.setAttribute("data-snw-theme", detectTheme());
    }
  }

  async function open() {
    ensureDom();
    isOpen = true;
    applyTheme();
    updateHeader();
    backdropEl.classList.add("open");
    drawerEl.classList.add("open");
    drawerEl.setAttribute("aria-hidden", "false");
    try {
      await ensureNotesJs();
      const p = ensurePanelMounted();
      if (p) {
        if (currentCtx && currentCtx.docKey) {
          p.setContext(currentCtx, false);
          p.load();
        } else {
          mountEl.innerHTML = '<div class="snw-loading">当前未选中具体篇目，可直接前往感悟集总览查看。</div>';
        }
      }
      if (!indexLoadedOnce && isConfiguredLocal()) {
        refreshIndicator();
      }
    } catch (err) {
      if (mountEl) {
        mountEl.innerHTML = '<div class="snw-loading">加载感悟模块失败：' + String(err && err.message || err) + '</div>';
      }
    }
  }

  function close() {
    if (!drawerEl) return;
    isOpen = false;
    backdropEl.classList.remove("open");
    drawerEl.classList.remove("open");
    drawerEl.setAttribute("aria-hidden", "true");
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  async function openConfig() {
    ensureDom();
    try {
      const hn = await ensureNotesJs();
      hn.openConfigModal(() => {
        indexLoadedOnce = false;
        updateIndicators();
        refreshIndicator();
        if (panel && isOpen && currentCtx && currentCtx.docKey) {
          panel.setContext(currentCtx, true);
        }
      });
      decorateModal();
    } catch (err) {
      alert("无法打开同步设置：" + (err && err.message || err));
    }
  }

  function setContext(ctx) {
    currentCtx = ctx && ctx.docKey ? {
      docKey: String(ctx.docKey),
      title: String(ctx.title || ctx.docKey),
      topic: String(ctx.topic || "general"),
      topicTitle: String(ctx.topicTitle || ctx.topic || ""),
      author: String(ctx.author || ""),
      url: String(ctx.url || location.href)
    } : null;
    updateHeader();
    updateIndicators();
    if (panel) {
      panel.setContext(currentCtx, false);
      if (isOpen && currentCtx) panel.load();
    }
  }

  function ensureDom() {
    if (rootEl) return;
    injectStyles();

    const label = attr("data-label") || "感悟";
    rootEl = document.createElement("div");
    rootEl.className = "snw-root";
    rootEl.setAttribute("data-snw-theme", detectTheme());
    rootEl.innerHTML =
      '<button type="button" class="snw-fab" aria-label="打开云端感悟侧栏" title="打开云端感悟">' +
        '<span class="snw-fab-dots">' +
          '<span class="snw-dot" data-snw-dot></span>' +
          '<span class="snw-note-dot" data-snw-note-dot title="当前页面已有云端感悟"></span>' +
        '</span>' +
        '<span class="snw-fab-text">' + label.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + '</span>' +
      '</button>' +
      '<div class="snw-backdrop" data-snw-backdrop></div>' +
      '<aside class="snw-drawer" aria-hidden="true" aria-label="云端感悟侧栏">' +
        '<div class="snw-head">' +
          '<div class="snw-head-info">' +
            '<div class="snw-head-top">' +
              '<span class="snw-badge" data-snw-badge></span>' +
              '<span class="snw-head-label">云端感悟</span>' +
            '</div>' +
            '<h2 class="snw-head-title" data-snw-title></h2>' +
          '</div>' +
          '<button type="button" class="snw-close" data-snw-close aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="snw-links">' +
          '<div class="snw-links-left">' +
            '<a class="snw-link" href="' + NOTES_PAGE_URL + '">打开感悟集 →</a>' +
            '<a class="snw-link snw-link-muted" href="' + HUB_BASE + '">资料库</a>' +
          '</div>' +
          '<button type="button" class="snw-link snw-link-muted" data-snw-cfg>同步设置</button>' +
        '</div>' +
        '<div class="snw-body">' +
          '<div data-snw-mount><div class="snw-loading">正在准备感悟编辑器…</div></div>' +
        '</div>' +
      '</aside>';

    document.body.appendChild(rootEl);

    fabEl = rootEl.querySelector(".snw-fab");
    dotEl = rootEl.querySelector("[data-snw-dot]");
    noteDotEl = rootEl.querySelector("[data-snw-note-dot]");
    backdropEl = rootEl.querySelector("[data-snw-backdrop]");
    drawerEl = rootEl.querySelector(".snw-drawer");
    headTitleEl = rootEl.querySelector("[data-snw-title]");
    headBadgeEl = rootEl.querySelector("[data-snw-badge]");
    bodyEl = rootEl.querySelector(".snw-body");
    mountEl = rootEl.querySelector("[data-snw-mount]");

    fabEl.addEventListener("click", toggle);
    backdropEl.addEventListener("click", close);
    rootEl.querySelector("[data-snw-close]").addEventListener("click", close);
    rootEl.querySelector("[data-snw-cfg]").addEventListener("click", openConfig);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen && !document.getElementById("hub-notes-modal")) {
        close();
      }
    });

    // Keep widget theme synchronized with host page data-theme or storage updates
    const obs = new MutationObserver(() => applyTheme());
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    window.addEventListener("storage", (e) => {
      if (!e.key || e.key === "hub_theme" || e.key === "gd_yuwen_theme") applyTheme();
      if (!e.key || e.key === CFG_KEY) {
        updateIndicators();
        if (isOpen && panel && currentCtx) panel.setContext(currentCtx, true);
      }
    });

    updateHeader();
    updateIndicators();
    if (isConfiguredLocal()) {
      refreshIndicator();
    }
  }

  function init() {
    ensureDom();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.StudyNotesWidget = {
    hubBase: HUB_BASE,
    setContext,
    open,
    close,
    toggle,
    openConfig,
    refreshIndicator,
    isOpen: () => isOpen,
    isConfigured: isConfiguredLocal,
    onStatusChange(fn) {
      statusListeners.add(fn);
      return () => statusListeners.delete(fn);
    }
  };
})();
