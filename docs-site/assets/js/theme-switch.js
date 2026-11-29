(() => {
  if (window.__slaprfThemeSwitchBound) return;
  window.__slaprfThemeSwitchBound = true;

  const getStoredMode = () => {
    try {
      const stored = localStorage.getItem("color-theme");
      if (stored === "light" || stored === "dark" || stored === "system") {
        return stored;
      }
    } catch (_) {}
    return "system";
  };

  const resolveTheme = (mode) => {
    if (mode === "light" || mode === "dark") return mode;
    return window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  };

  const syncSwitchState = (mode) => {
    document.documentElement.dataset.docThemeMode = mode;
    document.querySelectorAll("[data-doc-theme-option]").forEach((el) => {
      const opt = el.getAttribute("data-doc-theme-option");
      el.setAttribute("aria-checked", opt === mode ? "true" : "false");
    });
  };

  const applyMode = (mode, persist) => {
    const resolved = resolveTheme(mode);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(resolved);
    document.documentElement.style.colorScheme = resolved;
    if (persist) {
      try {
        localStorage.setItem("color-theme", mode);
      } catch (_) {}
    }
    syncSwitchState(mode);
  };

  const BOARD_KEY = "slaprf.flasher.board";
  const VALID_BOARDS = new Set(["xiao_c5", "waveshare_c5_zero"]);

  const getStoredBoard = () => {
    try {
      const qb = new URLSearchParams(window.location.search).get("board");
      if (qb && VALID_BOARDS.has(qb)) return qb;
      const stored = localStorage.getItem(BOARD_KEY);
      if (stored && VALID_BOARDS.has(stored)) return stored;
    } catch (_) {}
    return "xiao_c5";
  };

  const applyBoard = (board, persist) => {
    const clean = VALID_BOARDS.has(board) ? board : "xiao_c5";
    document.documentElement.dataset.docBoard = clean;
    if (persist) {
      try {
        localStorage.setItem(BOARD_KEY, clean);
      } catch (_) {}
    }
    document.querySelectorAll("[data-board-tab]").forEach((el) => {
      const active = el.getAttribute("data-board-tab") === clean;
      el.setAttribute("data-state", active ? "selected" : "");
      el.setAttribute("aria-selected", active ? "true" : "false");
    });
  };

  document.addEventListener("click", (e) => {
    const boardBtn =
      e.target && e.target.closest && e.target.closest("[data-board-tab]");
    if (boardBtn) {
      e.preventDefault();
      applyBoard(boardBtn.getAttribute("data-board-tab") || "xiao_c5", true);
      return;
    }
    const btn =
      e.target &&
      e.target.closest &&
      e.target.closest("[data-doc-theme-option]");
    if (!btn) return;
    e.preventDefault();
    const next = btn.getAttribute("data-doc-theme-option") || "system";
    applyMode(next, true);
  });

  window.addEventListener("slaprf:board-change", (e) => {
    if (e && e.detail) applyBoard(String(e.detail), false);
  });

  window.addEventListener("storage", (e) => {
    if (e && e.key === BOARD_KEY && e.newValue) applyBoard(e.newValue, false);
  });

  if (window.matchMedia) {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      if (getStoredMode() === "system") {
        applyMode("system", false);
      }
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onMediaChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(onMediaChange);
    }
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.update().catch(() => {})))
      .catch(() => {});
  }

  const init = () => {
    applyMode(getStoredMode(), false);
    applyBoard(getStoredBoard(), false);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
