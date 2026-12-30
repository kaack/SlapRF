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
    "waveshare_p4_nano_wifi6_db",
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
      const activeOpt =
        pop.querySelector('[data-board-tab][data-state="selected"]') ||
        pop.querySelector("[data-board-tab]");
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
      try {
        const url = new URL(window.location.href);
        if (
          document.querySelector("[data-doc-board-selector]") ||
          url.searchParams.has("board")
        ) {
          url.searchParams.set("board", clean);
          getTablistsMeta().forEach((meta) => {
            const curVal = url.searchParams.get(meta.paramKey);
            if (curVal && matchTabIndex(meta, curVal) < 0) {
              url.searchParams.delete(meta.paramKey);
            }
          });
          const nextHref = url.pathname + url.search + url.hash;
          const curHref =
            window.location.pathname + window.location.search + window.location.hash;
          if (nextHref !== curHref) {
            history.replaceState(null, "", nextHref);
          }
        }
      } catch (_) {}
      restoreTabsFromUrl({ resetMissing: true, scrollHash: false });
    }
    document.querySelectorAll("[data-board-tab]").forEach((el) => {
      const active = el.getAttribute("data-board-tab") === clean;
      el.setAttribute("data-state", active ? "selected" : "");
      el.setAttribute("aria-selected", active ? "true" : "false");
      el.classList.toggle("is-selected", active);
    });
    requestAnimationFrame(refreshDocTableScrollShells);
  };

  const normalizeTabSlug = (raw) =>
    String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/wi-fi/g, "wifi")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

  const getTabPanelsWrap = (tablist) =>
    tablist && tablist.parentElement ? tablist.parentElement.nextElementSibling : null;

  const findOwningSectionId = (tablist) => {
    let cur = (tablist && tablist.closest(".hextra-scrollbar")) || (tablist && tablist.parentElement);
    while (cur) {
      let prev = cur.previousElementSibling;
      while (prev) {
        if (/^H[1-6]$/.test(prev.tagName)) {
          const searchId = prev.getAttribute("data-hextra-search-id");
          if (searchId) return searchId;
          if (prev.id) return prev.id;
          const innerId = prev.querySelector("[id]");
          if (innerId && innerId.id) return innerId.id;
        }
        prev = prev.previousElementSibling;
      }
      cur = cur.parentElement;
      if (cur && cur.classList && cur.classList.contains("content")) break;
    }
    return "";
  };

  const LINK_DEVICE_KEY = "slaprf.docs.linkDevice";
  const VALID_LINK_DEVICES = new Set(["radio", "mobile"]);

  const getStoredLinkDevice = () => {
    try {
      const qd = new URLSearchParams(window.location.search).get("device");
      if (qd && VALID_LINK_DEVICES.has(qd)) return qd;
      const stored = localStorage.getItem(LINK_DEVICE_KEY);
      if (stored && VALID_LINK_DEVICES.has(stored)) return stored;
    } catch (_) {}
    return "radio";
  };

  const applyLinkDevice = (dev, persist) => {
    const clean = VALID_LINK_DEVICES.has(dev) ? dev : "radio";
    document.documentElement.dataset.docLinkDevice = clean;
    if (persist) {
      try {
        localStorage.setItem(LINK_DEVICE_KEY, clean);
      } catch (_) {}
      try {
        const url = new URL(window.location.href);
        if (
          document.querySelector("[data-doc-link-device-selector]") ||
          url.searchParams.has("device")
        ) {
          url.searchParams.set("device", clean);
          const nextHref = url.pathname + url.search + url.hash;
          const curHref =
            window.location.pathname + window.location.search + window.location.hash;
          if (nextHref !== curHref) {
            history.replaceState(null, "", nextHref);
          }
        }
      } catch (_) {}
      restoreTabsFromUrl({ resetMissing: false, scrollHash: false });
    }
    document.querySelectorAll("[data-link-device-tab]").forEach((el) => {
      const active = el.getAttribute("data-link-device-tab") === clean;
      el.setAttribute("data-state", active ? "selected" : "");
      el.setAttribute("aria-pressed", active ? "true" : "false");
      el.classList.toggle("is-selected", active);
    });
    requestAnimationFrame(refreshDocTableScrollShells);
  };

  const isConditionalBlockActive = (el) => {
    const boardWrap = el && el.closest && el.closest("[data-board-only]");
    if (boardWrap) {
      const activeBoard = document.documentElement.dataset.docBoard || "xiao_c5";
      const allowed = (boardWrap.getAttribute("data-board-only") || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (allowed.length && !allowed.includes(activeBoard)) return false;
    }
    const devWrap = el && el.closest && el.closest("[data-link-device-only]");
    if (devWrap) {
      const activeDev = document.documentElement.dataset.docLinkDevice || "radio";
      const allowedDev = (devWrap.getAttribute("data-link-device-only") || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (allowedDev.length && !allowedDev.includes(activeDev)) return false;
    }
    return true;
  };

  const getTablistsMeta = () => {
    const lists = Array.from(document.querySelectorAll('[role="tablist"]')).filter(
      (el) => el.querySelector(".hextra-tabs-toggle") && isConditionalBlockActive(el)
    );
    const usedKeys = new Map();
    return lists.map((tablist) => {
      const buttons = Array.from(tablist.querySelectorAll(".hextra-tabs-toggle"));
      if (tablist.dataset.docDefaultTab === undefined) {
        const initIdx = buttons.findIndex(
          (b) => b.dataset.state === "selected" || b.getAttribute("aria-selected") === "true"
        );
        tablist.dataset.docDefaultTab = String(initIdx >= 0 ? initIdx : 0);
      }
      const defaultIndex = parseInt(tablist.dataset.docDefaultTab || "0", 10) || 0;
      const slugs = buttons.map((b) => normalizeTabSlug(b.textContent));
      const isModeGroup =
        slugs.length > 0 && slugs.every((slug) => slug.endsWith("-mode"));
      const shortSlugs = slugs.map((s) => {
        const stripped = s.replace(/-mode$/, "");
        return stripped === "poe-network" ? "poe" : stripped;
      });
      const sectionId = findOwningSectionId(tablist);
      const baseKey = sectionId || "tab";
      const count = (usedKeys.get(baseKey) || 0) + 1;
      usedKeys.set(baseKey, count);
      const paramKey = count === 1 ? baseKey : `${baseKey}-${count}`;

      buttons.forEach((btn, idx) => {
        btn.dataset.docTabSlug = slugs[idx] || "";
      });
      return {
        tablist,
        buttons,
        panelsWrap: getTabPanelsWrap(tablist),
        sectionId,
        paramKey,
        defaultIndex,
        isModeGroup,
        slugs,
        shortSlugs,
      };
    });
  };

  const matchTabIndex = (meta, rawVal) => {
    const val = normalizeTabSlug(rawVal);
    if (!val) return -1;
    for (let i = 0; i < meta.buttons.length; i += 1) {
      if (meta.slugs[i] === val || meta.shortSlugs[i] === val) {
        return i;
      }
    }
    const findShort = (candidates) => {
      for (let c = 0; c < candidates.length; c += 1) {
        const idx = meta.shortSlugs.indexOf(candidates[c]);
        if (idx >= 0) return idx;
      }
      return -1;
    };
    if (meta.isModeGroup) {
      if (val === "ble" || val === "bt") return findShort(["bluetooth"]);
      if (val === "wifi-ap" || val === "hotspot" || val === "ap") {
        return findShort(["wifi-hotspot", "wifi"]);
      }
      if (val === "wifi-sta" || val === "station" || val === "network") {
        return findShort(["wifi-network", "wifi"]);
      }
      if (val === "wifi" || val === "wifi-mode") {
        return findShort(["wifi", "wifi-hotspot"]);
      }
      if (
        val === "wifi-hotspot" ||
        val === "wifi-hotspot-mode" ||
        val === "wifi-network" ||
        val === "wifi-network-mode"
      ) {
        return findShort(["wifi"]);
      }
      if (val === "poe" || val === "poe-network" || val === "poe-mode" || val === "poe-network-mode") {
        return findShort(["poe", "usb"]);
      }
    } else {
      if (val === "ios" || val === "ipad" || val === "ipados") {
        return findShort(["ios-ipados"]);
      }
      if (val === "rpi" || val === "pi") {
        return findShort(["raspberry-pi"]);
      }
      if (val === "field-lipo" || val === "lipo") {
        return findShort(["using-field-lipo"]);
      }
      if (val === "power-bank" || val === "powerbank") {
        return findShort(["using-power-bank"]);
      }
    }
    return -1;
  };

  const selectHextraTab = (tablist, index) => {
    const buttons = Array.from(tablist.querySelectorAll(".hextra-tabs-toggle"));
    if (index < 0 || index >= buttons.length) return;
    buttons.forEach((btn, i) => {
      const active = i === index;
      btn.dataset.state = active ? "selected" : "";
      btn.setAttribute("aria-selected", active ? "true" : "false");
      btn.tabIndex = active ? 0 : -1;
    });
    const panelsWrap = getTabPanelsWrap(tablist);
    if (!panelsWrap) return;
    Array.from(panelsWrap.children).forEach((panel, i) => {
      const active = i === index;
      panel.dataset.state = active ? "selected" : "";
      panel.setAttribute("aria-hidden", active ? "false" : "true");
      if (active) {
        panel.tabIndex = 0;
      } else {
        panel.removeAttribute("tabindex");
      }
    });
    requestAnimationFrame(refreshDocTableScrollShells);
  };

  let suppressScrollSpyUntil = window.location.hash ? Date.now() + 700 : 0;
  let scrollSpyRaf = 0;
  let spotlightLayerEl = null;
  let spotlightBoxEl = null;
  let activeSpotlightHeading = null;
  let activeSpotlightEls = [];
  let activeSpotlightTimer = 0;
  let spotlightRectRaf = 0;

  const ensureSpotlightLayer = () => {
    if (spotlightLayerEl && spotlightBoxEl) return;
    const layer = document.createElement("div");
    layer.className = "doc-section-spotlight-layer";
    layer.setAttribute("aria-hidden", "true");
    const box = document.createElement("div");
    box.className = "doc-section-spotlight-box";
    layer.appendChild(box);
    document.body.appendChild(layer);
    spotlightLayerEl = layer;
    spotlightBoxEl = box;
  };

  const collectSectionElements = (heading) => {
    const level = parseInt(heading.tagName.slice(1), 10) || 2;
    const els = [heading];
    let cur = heading.nextElementSibling;
    while (cur) {
      if (cur.classList && cur.classList.contains("doc-pager")) break;
      if (/^H[1-6]$/.test(cur.tagName)) {
        const nextLevel = parseInt(cur.tagName.slice(1), 10) || 6;
        if (nextLevel <= level) break;
      }
      els.push(cur);
      cur = cur.nextElementSibling;
    }
    return els;
  };

  const updateSpotlightRect = () => {
    spotlightRectRaf = 0;
    if (!activeSpotlightHeading || !spotlightBoxEl || !spotlightLayerEl) return;
    const hRect = activeSpotlightHeading.getBoundingClientRect();
    let pt = 0;
    try {
      pt = parseFloat(window.getComputedStyle(activeSpotlightHeading).paddingTop || "0") || 0;
    } catch (_) {}
    let minTop = hRect.top + pt;
    let maxBottom = hRect.bottom;

    for (let i = 1; i < activeSpotlightEls.length; i += 1) {
      const el = activeSpotlightEls[i];
      if (!el || el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.top < minTop) minTop = r.top;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
    }

    const container =
      activeSpotlightHeading.closest(".hextra-tabs-panel, .content") ||
      activeSpotlightHeading.parentElement ||
      activeSpotlightHeading;
    const cRect = container.getBoundingClientRect();

    const padX = 14;
    const padTop = 10;
    const padBottom = 12;
    const left = Math.max(6, cRect.left - padX);
    const right = Math.min(window.innerWidth - 6, cRect.right + padX);
    const width = Math.max(40, right - left);
    const top = minTop - padTop;
    const height = Math.max(36, maxBottom - minTop + padTop + padBottom);

    spotlightBoxEl.style.left = `${left.toFixed(1)}px`;
    spotlightBoxEl.style.top = `${top.toFixed(1)}px`;
    spotlightBoxEl.style.width = `${width.toFixed(1)}px`;
    spotlightBoxEl.style.height = `${height.toFixed(1)}px`;
  };

  const scheduleSpotlightRect = () => {
    if (!activeSpotlightHeading || spotlightRectRaf) return;
    spotlightRectRaf = requestAnimationFrame(updateSpotlightRect);
  };

  const clearSectionSpotlight = () => {
    if (activeSpotlightTimer) {
      clearTimeout(activeSpotlightTimer);
      activeSpotlightTimer = 0;
    }
    if (spotlightRectRaf) {
      cancelAnimationFrame(spotlightRectRaf);
      spotlightRectRaf = 0;
    }
    if (activeSpotlightHeading) {
      activeSpotlightHeading.classList.remove("is-anchor-target");
      delete activeSpotlightHeading.dataset.spotlightActive;
      activeSpotlightHeading = null;
    }
    activeSpotlightEls = [];
    if (spotlightLayerEl) {
      spotlightLayerEl.classList.remove("is-visible");
    }
  };

  const spotlightSection = (rawId) => {
    const id = String(rawId || "").replace(/^#/, "");
    if (!id || id === "open-flasher" || id === "open-flasher-poe") return;
    let decoded = id;
    try {
      decoded = decodeURIComponent(id);
    } catch (_) {}
    const target = document.getElementById(decoded);
    if (!target) return;
    const heading =
      target.closest("h1, h2, h3, h4") ||
      (/^H[1-4]$/.test(target.tagName) ? target : null);
    if (!heading || !heading.closest(".content")) return;

    ensureSpotlightLayer();
    if (activeSpotlightTimer) {
      clearTimeout(activeSpotlightTimer);
      activeSpotlightTimer = 0;
    }
    if (activeSpotlightHeading && activeSpotlightHeading !== heading) {
      activeSpotlightHeading.classList.remove("is-anchor-target");
      delete activeSpotlightHeading.dataset.spotlightActive;
    }

    activeSpotlightHeading = heading;
    activeSpotlightEls = collectSectionElements(heading);
    heading.classList.add("is-anchor-target");
    heading.dataset.spotlightActive = "1";
    updateSpotlightRect();
    spotlightLayerEl.classList.add("is-visible");

    activeSpotlightTimer = setTimeout(() => {
      clearSectionSpotlight();
    }, 2000);
  };

  const copyTextToClipboard = (text) => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).catch(() => {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand("copy");
        } catch (_) {}
        ta.remove();
      });
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch (_) {}
    ta.remove();
    return Promise.resolve();
  };

  const decorateSubheadingAnchors = () => {
    document.querySelectorAll(".content .subheading-anchor").forEach((a) => {
      if (!a.getAttribute("title")) {
        a.setAttribute("title", "Copy link to section");
      }
    });
  };

  const syncTocHighlight = (activeId) => {
    const toc = document.querySelector(".hextra-toc");
    if (!toc) return;
    const targetHref = activeId ? "#" + encodeURIComponent(activeId).toLowerCase() : "";
    toc.querySelectorAll('a[href^="#"]').forEach((a) => {
      const match = Boolean(
        targetHref && (a.getAttribute("href") || "").toLowerCase() === targetHref
      );
      a.classList.toggle("hextra-toc-active", match);
      if (match) {
        a.setAttribute("aria-current", "location");
      } else {
        a.removeAttribute("aria-current");
      }
    });
  };

  // Update this section's `<section-anchor>=<tab-slug>` query parameter (including when the first
  // tab is clicked) and set `#<section-anchor>` to this tab's owning section, while preserving
  // every other section's tab query parameter.
  const syncTablistToUrl = (tablist, selectedIdx) => {
    try {
      const metas = getTablistsMeta();
      const meta = metas.find((m) => m.tablist === tablist);
      if (!meta || selectedIdx < 0 || selectedIdx >= meta.slugs.length) return;
      const url = new URL(window.location.href);
      url.searchParams.delete("mode");
      if (meta.paramKey !== "tab") {
        url.searchParams.delete("tab");
      }
      url.searchParams.set(meta.paramKey, meta.slugs[selectedIdx]);
      if (meta.sectionId) {
        url.hash = "#" + encodeURIComponent(meta.sectionId);
        suppressScrollSpyUntil = Date.now() + 700;
        syncTocHighlight(meta.sectionId);
      }
      const nextHref = url.pathname + url.search + url.hash;
      const curHref =
        window.location.pathname + window.location.search + window.location.hash;
      if (nextHref !== curHref) {
        history.replaceState(null, "", nextHref);
      }
    } catch (_) {}
  };

  const restoreTabsFromUrl = (opts) => {
    const resetMissing = Boolean(opts && opts.resetMissing);
    const preferHash = Boolean(opts && opts.preferHash);
    const scrollHash = Boolean(opts && opts.scrollHash);
    const metas = getTablistsMeta();
    if (!metas.length) return;
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (_) {
      return;
    }

    const rawHash = window.location.hash
      ? decodeURIComponent(window.location.hash.slice(1))
      : "";

    let matchedSectionParam = false;
    metas.forEach((meta) => {
      const raw = params.get(meta.paramKey);
      if (raw) {
        const idx = matchTabIndex(meta, raw);
        if (idx >= 0) {
          matchedSectionParam = true;
          selectHextraTab(meta.tablist, idx);
          return;
        }
      }
      if (resetMissing) {
        selectHextraTab(meta.tablist, meta.defaultIndex);
      }
    });

    // Backwards-compatible fallback for generic `?tab=` or `?mode=` links.
    const legacyTab = !matchedSectionParam ? params.get("tab") || params.get("mode") || "" : "";
    if (legacyTab) {
      const targetMeta =
        (rawHash &&
          metas.find((m) => m.sectionId === rawHash && matchTabIndex(m, legacyTab) >= 0)) ||
        metas.find((m) => matchTabIndex(m, legacyTab) >= 0) ||
        null;
      if (targetMeta) {
        const idx = matchTabIndex(targetMeta, legacyTab);
        if (idx >= 0) selectHextraTab(targetMeta.tablist, idx);
      }
    }

    if (!rawHash) return;

    // If `#anchor` targets a heading inside an inactive tab panel (or a tab slug directly) and no
    // explicit section parameter was set (or user explicitly clicked a hash link), reveal that tab.
    const hashEl = document.getElementById(rawHash);
    if (hashEl) {
      const panel = hashEl.closest(".hextra-tabs-panel");
      if (panel && panel.parentElement) {
        const meta = metas.find((m) => m.panelsWrap === panel.parentElement);
        if (meta && (preferHash || !params.has(meta.paramKey))) {
          const panelIdx = Array.from(meta.panelsWrap.children).indexOf(panel);
          if (panelIdx >= 0) {
            selectHextraTab(meta.tablist, panelIdx);
            if (scrollHash) {
              requestAnimationFrame(() => {
                hashEl.scrollIntoView();
              });
            }
          }
        }
      }
      return;
    }

    for (let i = 0; i < metas.length; i += 1) {
      const meta = metas[i];
      if (!preferHash && params.has(meta.paramKey)) continue;
      const idx = matchTabIndex(meta, rawHash);
      if (idx >= 0) {
        selectHextraTab(meta.tablist, idx);
        if (scrollHash) {
          requestAnimationFrame(() => {
            meta.tablist.scrollIntoView({ block: "nearest" });
          });
        }
        break;
      }
    }
  };

  const getTrackedSectionHeadings = () => {
    const items = [];
    const seen = new Set();
    const tocLinks = Array.from(document.querySelectorAll('.hextra-toc a[href^="#"]'));
    tocLinks.forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (href.length <= 1) return;
      const id = decodeURIComponent(href.slice(1));
      if (!id || seen.has(id)) return;
      const target = document.getElementById(id);
      if (!target) return;
      const heading = target.closest("h1, h2, h3, h4, h5, h6") || target;
      if (heading.closest(".hextra-tabs-panel")) return;
      if (heading.offsetParent === null) return;
      seen.add(id);
      items.push({ id, heading, tocLink: a });
    });
    if (items.length > 0) return items;

    document.querySelectorAll(".content h2, .content h3").forEach((h) => {
      if (h.closest(".hextra-tabs-panel, .not-prose")) return;
      if (h.offsetParent === null) return;
      const id =
        h.getAttribute("data-hextra-search-id") ||
        h.id ||
        (h.querySelector("[id]") && h.querySelector("[id]").id) ||
        "";
      if (!id || seen.has(id)) return;
      seen.add(id);
      items.push({ id, heading: h, tocLink: null });
    });
    return items;
  };

  const updateUrlAnchorFromScroll = () => {
    scrollSpyRaf = 0;
    if (Date.now() < suppressScrollSpyUntil) return;
    if (
      window.location.hash === "#open-flasher" ||
      window.location.hash === "#open-flasher-poe"
    ) {
      return;
    }
    const items = getTrackedSectionHeadings();
    if (!items.length) return;

    const navEl = document.querySelector(".hextra-nav-container");
    const navH = navEl ? navEl.getBoundingClientRect().height : 64;
    const activationY = navH + 48;

    let activeItem = null;
    for (let i = 0; i < items.length; i += 1) {
      const top = items[i].heading.getBoundingClientRect().top;
      if (top <= activationY) {
        activeItem = items[i];
      } else {
        break;
      }
    }

    const docEl = document.documentElement;
    const atBottom =
      window.scrollY > 0 &&
      window.innerHeight + window.scrollY >= docEl.scrollHeight - 12;
    if (atBottom) {
      const last = items[items.length - 1];
      if (last.heading.getBoundingClientRect().top <= window.innerHeight * 0.65) {
        activeItem = last;
      }
    }

    const nextHash = activeItem ? "#" + encodeURIComponent(activeItem.id) : "";
    if (nextHash !== window.location.hash) {
      try {
        const url = new URL(window.location.href);
        const nextHref = url.pathname + url.search + nextHash;
        const curHref =
          window.location.pathname + window.location.search + window.location.hash;
        if (nextHref !== curHref) {
          history.replaceState(null, "", nextHref);
          syncTocHighlight(activeItem ? activeItem.id : "");
          clearSectionSpotlight();
        }
      } catch (_) {}
    }
  };

  const scheduleScrollSpy = () => {
    if (scrollSpyRaf) return;
    scrollSpyRaf = requestAnimationFrame(updateUrlAnchorFromScroll);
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
      clearSectionSpotlight();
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
      if (openDrop) {
        const opts = Array.from(openDrop.querySelectorAll("[data-board-tab]"));
        if (!opts.length) return;
        e.preventDefault();
        const idx = opts.indexOf(document.activeElement);
        const nextIdx =
          e.key === "ArrowDown"
            ? (idx + 1) % opts.length
            : (idx - 1 + opts.length) % opts.length;
        opts[nextIdx].focus({ preventScroll: true });
        return;
      }
    }
    if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown" ||
      e.key === "Home" ||
      e.key === "End"
    ) {
      const tabBtn =
        e.target && e.target.closest && e.target.closest(".hextra-tabs-toggle");
      if (tabBtn) {
        const tablist = tabBtn.closest('[role="tablist"]');
        if (tablist) {
          setTimeout(() => {
            const buttons = Array.from(tablist.querySelectorAll(".hextra-tabs-toggle"));
            const idx = buttons.findIndex((b) => b.dataset.state === "selected");
            if (idx >= 0) syncTablistToUrl(tablist, idx);
          }, 0);
        }
      }
    }
  });

  document.addEventListener("click", (e) => {
    const subheadingAnchor =
      e.target && e.target.closest && e.target.closest(".subheading-anchor");
    if (subheadingAnchor) {
      const href = subheadingAnchor.getAttribute("href") || "";
      if (href.startsWith("#") && href.length > 1) {
        e.preventDefault();
        suppressScrollSpyUntil = Date.now() + 700;
        let decoded = href.slice(1);
        try {
          decoded = decodeURIComponent(decoded);
        } catch (_) {}
        try {
          const url = new URL(window.location.href);
          url.hash = "#" + encodeURIComponent(decoded);
          const nextHref = url.pathname + url.search + url.hash;
          history.replaceState(null, "", nextHref);
          syncTocHighlight(decoded);
          void copyTextToClipboard(window.location.href);
        } catch (_) {}
        subheadingAnchor.classList.add("is-copied");
        if (subheadingAnchor.__copyTimer) {
          clearTimeout(subheadingAnchor.__copyTimer);
        }
        subheadingAnchor.__copyTimer = setTimeout(() => {
          subheadingAnchor.classList.remove("is-copied");
          subheadingAnchor.__copyTimer = 0;
        }, 1800);
        requestAnimationFrame(() => spotlightSection(decoded));
        return;
      }
    }
    const anchorLink =
      e.target && e.target.closest && e.target.closest('a[href^="#"]');
    if (anchorLink) {
      const href = anchorLink.getAttribute("href") || "";
      if (href.length > 1) {
        suppressScrollSpyUntil = Date.now() + 700;
        requestAnimationFrame(() => spotlightSection(href.slice(1)));
      }
    }
    const hextraTabBtn =
      e.target && e.target.closest && e.target.closest(".hextra-tabs-toggle");
    if (hextraTabBtn) {
      const tablist = hextraTabBtn.closest('[role="tablist"]');
      if (tablist) {
        const buttons = Array.from(tablist.querySelectorAll(".hextra-tabs-toggle"));
        const idx = buttons.indexOf(hextraTabBtn);
        if (idx >= 0) {
          selectHextraTab(tablist, idx);
          syncTablistToUrl(tablist, idx);
          scheduleSpotlightRect();
        }
      }
      return;
    }
    const linkDevBtn =
      e.target && e.target.closest && e.target.closest("[data-link-device-tab]");
    if (linkDevBtn) {
      e.preventDefault();
      applyLinkDevice(linkDevBtn.getAttribute("data-link-device-tab") || "radio", true);
      return;
    }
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
    if (e && e.key === LINK_DEVICE_KEY && e.newValue) applyLinkDevice(e.newValue, false);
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

  window.addEventListener(
    "wheel",
    () => {
      suppressScrollSpyUntil = 0;
    },
    { passive: true }
  );

  window.addEventListener(
    "touchmove",
    () => {
      suppressScrollSpyUntil = 0;
    },
    { passive: true }
  );

  let docTableScrollRaf = 0;
  const scheduleDocTableArrowSync = () => {
    if (docTableScrollRaf || !docTableShellUpdaters.length) return;
    docTableScrollRaf = requestAnimationFrame(() => {
      docTableScrollRaf = 0;
      refreshDocTableScrollShells();
    });
  };

  window.addEventListener(
    "scroll",
    () => {
      scheduleScrollSpy();
      scheduleSpotlightRect();
      scheduleDocTableArrowSync();
    },
    { passive: true }
  );

  const docTableShellUpdaters = [];
  let docTableRo = null;

  const docTableLabels = () => {
    const lang = (document.documentElement.getAttribute("lang") || "en")
      .toLowerCase()
      .split("-")[0];
    if (lang === "es") return { left: "Desplazar tabla a la izquierda", right: "Desplazar tabla a la derecha" };
    if (lang === "fr") return { left: "Faire défiler le tableau à gauche", right: "Faire défiler le tableau à droite" };
    if (lang === "de") return { left: "Tabelle nach links scrollen", right: "Tabelle nach rechts scrollen" };
    return { left: "Scroll table left", right: "Scroll table right" };
  };

  const refreshDocTableScrollShells = () => {
    for (let i = 0; i < docTableShellUpdaters.length; i += 1) {
      docTableShellUpdaters[i]();
    }
  };

  const enhanceDocTables = () => {
    const tables = document.querySelectorAll(".content table");
    if (!tables.length) return;
    const labels = docTableLabels();
    if (!docTableRo && typeof ResizeObserver === "function") {
      docTableRo = new ResizeObserver(() => {
        refreshDocTableScrollShells();
      });
    }
    tables.forEach((table) => {
      if (
        table.closest(
          ".doc-table-scroll-shell, .hextra-code-block, .not-prose"
        ) ||
        table.classList.contains("not-prose")
      ) {
        return;
      }
      const parent = table.parentElement;
      if (!parent) return;

      const shell = document.createElement("div");
      shell.className = "doc-table-scroll-shell";
      const viewport = document.createElement("div");
      viewport.className = "doc-table-scroll-viewport";

      parent.insertBefore(shell, table);
      viewport.appendChild(table);
      shell.appendChild(viewport);

      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.className = "doc-table-edge-nav is-left";
      leftBtn.setAttribute("aria-label", labels.left);
      leftBtn.title = labels.left;
      leftBtn.innerHTML =
        '<span class="doc-table-edge-arrow"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M7.5 2.5L4 6L7.5 9.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

      const rightBtn = document.createElement("button");
      rightBtn.type = "button";
      rightBtn.className = "doc-table-edge-nav is-right";
      rightBtn.setAttribute("aria-label", labels.right);
      rightBtn.title = labels.right;
      rightBtn.innerHTML =
        '<span class="doc-table-edge-arrow"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4.5 2.5L8 6L4.5 9.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

      shell.appendChild(leftBtn);
      shell.appendChild(rightBtn);

      const update = () => {
        const maxScroll = viewport.scrollWidth - viewport.clientWidth;
        const hasOverflow = maxScroll > 4;
        const canLeft = hasOverflow && viewport.scrollLeft > 4;
        const canRight = hasOverflow && maxScroll - viewport.scrollLeft > 4;
        shell.classList.toggle("has-overflow", hasOverflow);
        leftBtn.classList.toggle("is-visible", canLeft);
        rightBtn.classList.toggle("is-visible", canRight);
        if (hasOverflow) {
          const rect = shell.getBoundingClientRect();
          if (rect.height > 0) {
            const navEl = document.querySelector(".hextra-nav-container");
            const navBottom = navEl ? Math.max(0, navEl.getBoundingClientRect().bottom) : 64;
            const visTop = Math.max(navBottom + 6, rect.top + 6);
            const visBot = Math.min(window.innerHeight - 6, rect.bottom - 6);
            const rawMid = visBot > visTop ? (visTop + visBot) * 0.5 - rect.top : rect.height * 0.5;
            const pad = Math.min(24, rect.height * 0.5);
            const clampedY = Math.max(pad, Math.min(rect.height - pad, rawMid));
            shell.style.setProperty("--doc-edge-arrow-y", `${clampedY.toFixed(1)}px`);
          }
        }
      };

      const scrollStep = (dir) => {
        const step = Math.max(160, Math.round(viewport.clientWidth * 0.65));
        viewport.scrollBy({ left: dir * step, behavior: "smooth" });
      };

      leftBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        scrollStep(-1);
      });
      rightBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        scrollStep(1);
      });

      leftBtn.style.transition = "none";
      rightBtn.style.transition = "none";

      viewport.addEventListener("scroll", update, { passive: true });
      if (docTableRo) {
        docTableRo.observe(viewport);
        docTableRo.observe(table);
      }
      docTableShellUpdaters.push(update);
      update();
      requestAnimationFrame(() => {
        update();
        requestAnimationFrame(() => {
          leftBtn.style.transition = "";
          rightBtn.style.transition = "";
        });
      });
    });
  };

  window.addEventListener(
    "resize",
    () => {
      scheduleSpotlightRect();
      refreshDocTableScrollShells();
    },
    { passive: true }
  );

  window.addEventListener("popstate", () => {
    suppressScrollSpyUntil = Date.now() + 700;
    applyBoard(getStoredBoard(), false);
    applyLinkDevice(getStoredLinkDevice(), false);
    restoreTabsFromUrl({ resetMissing: true, scrollHash: false });
    if (window.location.hash) {
      requestAnimationFrame(() => spotlightSection(window.location.hash));
    }
  });

  window.addEventListener("hashchange", () => {
    suppressScrollSpyUntil = Date.now() + 700;
    restoreTabsFromUrl({ resetMissing: false, preferHash: true, scrollHash: true });
    if (window.location.hash) {
      requestAnimationFrame(() => spotlightSection(window.location.hash));
    }
  });

  const init = () => {
    applyMode(getStoredMode(), false);
    enhanceDocTables();
    applyBoard(getStoredBoard(), false);
    applyLinkDevice(getStoredLinkDevice(), false);
    refreshDocTableScrollShells();
    decorateSubheadingAnchors();
    restoreTabsFromUrl({ resetMissing: false, scrollHash: true });
    if (window.location.hash) {
      requestAnimationFrame(() => spotlightSection(window.location.hash));
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
    if (document.readyState === "interactive") {
      document.addEventListener(
        "DOMContentLoaded",
        () => restoreTabsFromUrl({ resetMissing: false, scrollHash: false }),
        { once: true }
      );
    }
  }
})();
