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
  const VALID_BOARDS = new Set([
    "xiao_c5",
    "waveshare_c5_zero",
    "waveshare_c5_mini_kit",
    "waveshare_c5_pico",
    "waveshare_c5_wifi6_kit",
  ]);

  const getStoredBoard = () => {
    try {
      const qb = new URLSearchParams(window.location.search).get("board");
      if (qb && VALID_BOARDS.has(qb)) return qb;
      const stored = localStorage.getItem(BOARD_KEY);
      if (stored && VALID_BOARDS.has(stored)) return stored;
    } catch (_) {}
    return "xiao_c5";
  };

  const closeAllBoardDropdowns = () => {
    document.querySelectorAll("[data-doc-board-dropdown]").forEach((wrap) => {
      wrap.classList.remove("is-open");
      const trig = wrap.querySelector("[data-doc-board-trigger]");
      const pop = wrap.querySelector("[data-doc-board-popover]");
      if (trig) trig.setAttribute("aria-expanded", "false");
      if (pop) pop.hidden = true;
    });
  };

  const toggleBoardDropdown = (wrap) => {
    if (!wrap) return;
    const pop = wrap.querySelector("[data-doc-board-popover]");
    const trig = wrap.querySelector("[data-doc-board-trigger]");
    if (!pop || !trig) return;
    const willOpen = pop.hidden;
    closeAllBoardDropdowns();
    if (willOpen) {
      wrap.classList.add("is-open");
      trig.setAttribute("aria-expanded", "true");
      pop.hidden = false;
      const activeOpt = pop.querySelector('[data-board-tab][data-state="selected"]') || pop.querySelector("[data-board-tab]");
      if (activeOpt && typeof activeOpt.focus === "function") {
        activeOpt.focus({ preventScroll: true });
      }
    }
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
      el.classList.toggle("is-selected", active);
    });
  };

  const isZoomableDocImage = (el) => {
    if (!el || el.tagName !== "IMG") return false;
    if (!el.closest(".content")) return false;
    if (el.closest("a, button, .not-prose, [data-no-lightbox]")) return false;
    return true;
  };

  let lightboxEl = null;
  let lightboxStage = null;
  let lightboxImg = null;
  let lightboxCaption = null;
  let lightboxZoomBtn = null;
  let lightboxZoomed = false;
  let lightboxSourceWrap = null;
  let dragState = null;

  const syncLightboxZoomUi = () => {
    if (!lightboxEl || !lightboxZoomBtn) return;
    lightboxEl.dataset.zoomed = lightboxZoomed ? "true" : "false";
    lightboxZoomBtn.setAttribute("aria-pressed", lightboxZoomed ? "true" : "false");
    lightboxZoomBtn.title = lightboxZoomed ? "Fit to window" : "Zoom in closer";
    lightboxZoomBtn.innerHTML = lightboxZoomed
      ? '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="6"/><line x1="6.5" y1="9" x2="11.5" y2="9"/><line x1="13.5" y1="13.5" x2="17.5" y2="17.5"/></svg><span>Fit</span>'
      : '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="6"/><line x1="9" y1="6.5" x2="9" y2="11.5"/><line x1="6.5" y1="9" x2="11.5" y2="9"/><line x1="13.5" y1="13.5" x2="17.5" y2="17.5"/></svg><span>Zoom</span>';
  };

  const closeLightbox = () => {
    if (!lightboxEl) return;
    lightboxEl.dataset.open = "false";
    lightboxEl.setAttribute("aria-hidden", "true");
    lightboxZoomed = false;
    lightboxSourceWrap = null;
    dragState = null;
    syncLightboxZoomUi();
  };

  const toggleLightboxZoom = (clientX, clientY) => {
    if (!lightboxEl || !lightboxStage || !lightboxImg) return;
    lightboxZoomed = !lightboxZoomed;
    syncLightboxZoomUi();
    if (lightboxZoomed) {
      requestAnimationFrame(() => {
        if (!lightboxStage || !lightboxImg) return;
        const rect = lightboxStage.getBoundingClientRect();
        const rx = typeof clientX === "number" ? (clientX - rect.left) / Math.max(1, rect.width) : 0.5;
        const ry = typeof clientY === "number" ? (clientY - rect.top) / Math.max(1, rect.height) : 0.5;
        lightboxStage.scrollLeft = Math.max(0, (lightboxStage.scrollWidth - lightboxStage.clientWidth) * rx);
        lightboxStage.scrollTop = Math.max(0, (lightboxStage.scrollHeight - lightboxStage.clientHeight) * ry);
      });
    } else {
      lightboxStage.scrollLeft = 0;
      lightboxStage.scrollTop = 0;
    }
  };

  const ensureLightbox = () => {
    if (lightboxEl) return lightboxEl;
    const el = document.createElement("div");
    el.id = "slaprf-doc-lightbox";
    el.className = "doc-img-lightbox";
    el.dataset.open = "false";
    el.dataset.zoomed = "false";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-hidden", "true");
    el.setAttribute("aria-label", "Image viewer");
    el.innerHTML =
      '<div class="doc-img-lightbox-toolbar">' +
      '<button type="button" class="doc-img-lightbox-btn" data-lightbox-zoom="1" aria-label="Toggle zoom"></button>' +
      '<button type="button" class="doc-img-lightbox-btn doc-img-lightbox-close" data-lightbox-close="1" aria-label="Close image viewer" title="Close (Esc)">' +
      '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="5" x2="15" y2="15"/><line x1="15" y1="5" x2="5" y2="15"/></svg>' +
      "</button>" +
      "</div>" +
      '<div class="doc-img-lightbox-stage" data-lightbox-stage="1">' +
      '<img class="doc-img-lightbox-img" alt="" decoding="async" draggable="false" />' +
      "</div>" +
      '<div class="doc-img-lightbox-caption" data-lightbox-caption="1"></div>';
    document.body.appendChild(el);

    lightboxEl = el;
    lightboxStage = el.querySelector("[data-lightbox-stage]");
    lightboxImg = el.querySelector(".doc-img-lightbox-img");
    lightboxCaption = el.querySelector("[data-lightbox-caption]");
    lightboxZoomBtn = el.querySelector("[data-lightbox-zoom]");
    syncLightboxZoomUi();

    el.addEventListener("click", (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;
      if (target.closest("[data-lightbox-close]")) {
        ev.preventDefault();
        closeLightbox();
        return;
      }
      if (target.closest("[data-lightbox-zoom]")) {
        ev.preventDefault();
        toggleLightboxZoom();
        return;
      }
      if (target === lightboxImg) {
        if (dragState && dragState.moved) return;
        ev.preventDefault();
        toggleLightboxZoom(ev.clientX, ev.clientY);
        return;
      }
      if (!target.closest(".doc-img-lightbox-toolbar")) {
        closeLightbox();
      }
    });

    lightboxStage.addEventListener("pointerdown", (ev) => {
      if (!lightboxZoomed || ev.button !== 0) return;
      dragState = {
        startX: ev.clientX,
        startY: ev.clientY,
        scrollLeft: lightboxStage.scrollLeft,
        scrollTop: lightboxStage.scrollTop,
        moved: false,
      };
      lightboxStage.classList.add("is-dragging");
    });

    window.addEventListener("pointermove", (ev) => {
      if (!dragState || !lightboxStage) return;
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragState.moved = true;
      if (dragState.moved) {
        lightboxStage.scrollLeft = dragState.scrollLeft - dx;
        lightboxStage.scrollTop = dragState.scrollTop - dy;
      }
    });

    window.addEventListener("pointerup", () => {
      if (!dragState) return;
      if (lightboxStage) lightboxStage.classList.remove("is-dragging");
      const wasMoved = dragState.moved;
      if (wasMoved) {
        setTimeout(() => {
          dragState = null;
        }, 0);
      } else {
        dragState = null;
      }
    });

    el.addEventListener(
      "wheel",
      (ev) => {
        if (el.dataset.open !== "true") return;
        if (!lightboxZoomed) {
          ev.preventDefault();
        }
      },
      { passive: false }
    );

    document.addEventListener("keydown", (ev) => {
      if (!lightboxEl || lightboxEl.dataset.open !== "true") return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeLightbox();
      }
    });

    return el;
  };

  const openLightboxForImage = (img) => {
    const el = ensureLightbox();
    const wrap = img.closest(".doc-theme-img-wrap");
    lightboxSourceWrap = wrap || null;
    const isDark = document.documentElement.classList.contains("dark");
    const activeImg =
      wrap
        ? wrap.querySelector(isDark ? ".doc-theme-img-dark" : ".doc-theme-img-light") || img
        : img;
    const src = activeImg.currentSrc || activeImg.getAttribute("src") || "";
    if (!src) return;
    const alt = activeImg.getAttribute("alt") || img.getAttribute("alt") || "";
    lightboxZoomed = false;
    syncLightboxZoomUi();
    lightboxImg.src = src;
    lightboxImg.alt = alt;
    if (lightboxCaption) {
      lightboxCaption.textContent = alt;
      lightboxCaption.style.display = alt ? "" : "none";
    }
    if (lightboxStage) {
      lightboxStage.scrollLeft = 0;
      lightboxStage.scrollTop = 0;
    }
    el.dataset.open = "true";
    el.setAttribute("aria-hidden", "false");
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const openDrop = document.querySelector("[data-doc-board-dropdown].is-open");
      if (openDrop) {
        e.preventDefault();
        const trig = openDrop.querySelector("[data-doc-board-trigger]");
        closeAllBoardDropdowns();
        if (trig && typeof trig.focus === "function") trig.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const openDrop = document.querySelector("[data-doc-board-dropdown].is-open");
      if (!openDrop) return;
      const opts = Array.from(openDrop.querySelectorAll("[data-board-tab]"));
      if (!opts.length) return;
      e.preventDefault();
      const idx = opts.indexOf(document.activeElement);
      const nextIdx =
        e.key === "ArrowDown"
          ? (idx + 1) % opts.length
          : (idx - 1 + opts.length) % opts.length;
      opts[nextIdx].focus({ preventScroll: true });
    }
  });

  document.addEventListener("click", (e) => {
    const boardTrigger =
      e.target && e.target.closest && e.target.closest("[data-doc-board-trigger]");
    if (boardTrigger) {
      e.preventDefault();
      toggleBoardDropdown(boardTrigger.closest("[data-doc-board-dropdown]"));
      return;
    }
    const boardBtn =
      e.target && e.target.closest && e.target.closest("[data-board-tab]");
    if (boardBtn) {
      e.preventDefault();
      const wrap = boardBtn.closest("[data-doc-board-dropdown]");
      const trig = wrap ? wrap.querySelector("[data-doc-board-trigger]") : null;
      applyBoard(boardBtn.getAttribute("data-board-tab") || "xiao_c5", true);
      closeAllBoardDropdowns();
      if (trig && typeof trig.focus === "function") trig.focus({ preventScroll: true });
      return;
    }
    if (!e.target || !e.target.closest || !e.target.closest("[data-doc-board-dropdown]")) {
      closeAllBoardDropdowns();
    }
    const imgTarget =
      e.target && e.target.tagName === "IMG" && isZoomableDocImage(e.target)
        ? e.target
        : null;
    if (imgTarget) {
      e.preventDefault();
      openLightboxForImage(imgTarget);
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
    if (lightboxEl && lightboxEl.dataset.open === "true" && lightboxSourceWrap && lightboxImg) {
      const isDark = document.documentElement.classList.contains("dark");
      const swapped = lightboxSourceWrap.querySelector(
        isDark ? ".doc-theme-img-dark" : ".doc-theme-img-light"
      );
      if (swapped) {
        lightboxImg.src = swapped.currentSrc || swapped.getAttribute("src") || lightboxImg.src;
      }
    }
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
