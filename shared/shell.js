/* 全站共享工具：统一主题同步（hub_theme）与最近阅读记录（hub_recent） */
(function () {
  const THEME_KEY = "hub_theme";
  const LEGACY_THEME_KEY = "gd_yuwen_theme";
  const RECENT_KEY = "hub_recent";
  const MAX_RECENT = 6;

  function readStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function writeStorage(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (_) {}
  }

  function getTheme() {
    const saved = readStorage(THEME_KEY) || readStorage(LEGACY_THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function setTheme(theme, persist = true) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    document.querySelectorAll(".theme-switch .theme-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-theme") === next);
    });
    if (persist) {
      writeStorage(THEME_KEY, next);
    }
  }

  function bindThemeSwitch(container) {
    const el = typeof container === "string" ? document.getElementById(container) : container;
    setTheme(getTheme(), false);
    if (!el) return;
    el.addEventListener("click", (e) => {
      const btn = e.target.closest(".theme-btn");
      if (!btn) return;
      setTheme(btn.getAttribute("data-theme"), true);
    });
  }

  function getRecent() {
    const raw = readStorage(RECENT_KEY);
    if (!raw) return [];
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function recordRecent(item) {
    if (!item || !item.slug || !item.title || !item.url) return;
    const list = getRecent().filter((r) => r.slug !== item.slug);
    list.unshift({
      slug: item.slug,
      title: item.title,
      url: item.url,
      type: item.type || "app",
      ts: Date.now()
    });
    writeStorage(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  }

  window.addEventListener("storage", (e) => {
    if (e.key === THEME_KEY && (e.newValue === "dark" || e.newValue === "light")) {
      setTheme(e.newValue, false);
    }
  });

  window.HubShell = {
    THEME_KEY,
    getTheme,
    setTheme,
    bindThemeSwitch,
    getRecent,
    recordRecent
  };
})();
