import { isIosHostApp } from "../core/android_bridge";
import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import {
  onSectionAnchorChange,
  onTutorialsTopBarCommand,
  pushAppHash,
  setTutorialsTopBarContext,
} from "../core/router";
import rawCatalog from "../data/tutorials.json";

export interface TutorialVideoItem {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  summary: string;
  youtubeVideoId: string;
  durationSec: number;
  durationLabel: string;
}

interface TutorialCatalogManifest {
  channel: {
    name: string;
    handle: string;
    url: string;
    playlistId?: string;
    playlistUrl?: string;
    tagline: string;
  };
  categories: Array<{ id: string; label: string }>;
  videos: TutorialVideoItem[];
}

const CATALOG = rawCatalog as TutorialCatalogManifest;

export class TutorialsView extends Component {
  private activeCategory = "all";
  private searchQuery = "";
  private watchingVideoId: string | null = null;

  constructor(el: HTMLElement) {
    super(el);

    this.syncFromHash();

    this.onDispose(
      onTutorialsTopBarCommand((cmd) => {
        if (cmd.type === "back-to-catalog") {
          this.unloadActiveIframe();
          this.watchingVideoId = null;
          this.publishTopBarContext();
          pushAppHash("#/tutorials");
          this.render();
        }
      })
    );

    this.onDispose(
      onSectionAnchorChange((_anchor, route) => {
        if (route !== "tutorials") return;
        const prevWatching = this.watchingVideoId;
        this.syncFromHash();
        if (prevWatching !== this.watchingVideoId) {
          this.unloadActiveIframe();
          this.render();
        }
      })
    );

    const handleThumbFallback = (ev: Event) => {
      const img = ev.target;
      if (!(img instanceof HTMLImageElement) || !img.hasAttribute("data-tut-thumb-img")) return;
      const vid = img.dataset.tutThumbImg || "";
      if (!vid || img.dataset.fallbackApplied === "1") return;
      if (ev.type === "error" || (ev.type === "load" && img.naturalWidth > 0 && img.naturalWidth <= 120)) {
        img.dataset.fallbackApplied = "1";
        img.src = `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;
      }
    };
    el.addEventListener("error", handleThumbFallback, true);
    el.addEventListener("load", handleThumbFallback, true);
    this.onDispose(() => {
      el.removeEventListener("error", handleThumbFallback, true);
      el.removeEventListener("load", handleThumbFallback, true);
    });

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const catBtn = target.closest<HTMLButtonElement>("[data-tut-cat]");
      if (catBtn) {
        const nextCat = catBtn.dataset.tutCat || "all";
        if (this.activeCategory !== nextCat) {
          this.activeCategory = nextCat;
          this.watchingVideoId = null;
          this.publishTopBarContext();
          this.render();
        }
        return;
      }

      const cardBtn = target.closest<HTMLElement>("[data-tut-select]");
      if (cardBtn) {
        const vidId = cardBtn.dataset.tutSelect || "";
        if (vidId) {
          this.watchingVideoId = vidId;
          this.publishTopBarContext();
          pushAppHash(`#/tutorials/${encodeURIComponent(vidId)}`);
          this.render();
        }
      }
    });

    this.listen(el, "input", (e) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-tut-search")) {
        this.searchQuery = target.value;
        this.refreshCatalogGridDom();
      }
    });

    this.listen(el, "keydown", (e) => {
      const target = e.target as HTMLElement | null;
      if (
        e instanceof KeyboardEvent &&
        e.key === "Escape" &&
        target instanceof HTMLInputElement &&
        target.hasAttribute("data-tut-search") &&
        this.searchQuery
      ) {
        e.preventDefault();
        this.searchQuery = "";
        target.value = "";
        this.refreshCatalogGridDom();
      }
    });

    this.onDispose(() => {
      setTutorialsTopBarContext({ watching: false, videoId: "", videoTitle: "" });
    });

    this.render();
  }

  public override onActivate(): void {
    const prevWatching = this.watchingVideoId;
    this.syncFromHash();
    if (
      prevWatching &&
      prevWatching === this.watchingVideoId &&
      this.el.querySelector(`[data-tut-player-card="${CSS.escape(prevWatching)}"]`)
    ) {
      return;
    }
    this.render();
  }

  public override onDeactivate(): void {
    this.pauseActiveIframe();
  }

  private pauseActiveIframe(): void {
    const iframe = this.el.querySelector<HTMLIFrameElement>("iframe[data-tut-iframe]");
    if (iframe?.contentWindow) {
      try {
        iframe.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "pauseVideo", args: [] }),
          "*"
        );
      } catch {
        // Ignore cross-origin postMessage restrictions
      }
    }
  }

  private unloadActiveIframe(): void {
    const iframe = this.el.querySelector<HTMLIFrameElement>("iframe[data-tut-iframe]");
    if (!iframe) return;
    if (iframe.contentWindow) {
      try {
        iframe.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "stopVideo", args: [] }),
          "*"
        );
      } catch {
        // Ignore cross-origin postMessage restrictions
      }
    }
    try {
      iframe.src = "about:blank";
      iframe.remove();
    } catch {
      // Ignore DOM teardown errors
    }
  }

  private publishTopBarContext(): void {
    const watching = this.watchingVideoId
      ? CATALOG.videos.find((v) => v.id === this.watchingVideoId)
      : undefined;
    if (watching) {
      setTutorialsTopBarContext({
        watching: true,
        videoId: watching.id,
        videoTitle: watching.title,
      });
    } else {
      setTutorialsTopBarContext({ watching: false, videoId: "", videoTitle: "" });
    }
  }

  private syncFromHash(): void {
    if (typeof window === "undefined") return;
    const raw = (window.location.hash || "").replace(/^#\/?/, "");
    const parts = raw.split("/");
    if (parts[0] === "tutorials" && parts[1]) {
      const decoded = decodeURIComponent(parts[1]);
      if (CATALOG.videos.some((v) => v.id === decoded)) {
        this.watchingVideoId = decoded;
        this.publishTopBarContext();
        return;
      }
    }
    this.watchingVideoId = null;
    this.publishTopBarContext();
  }

  private isCompactMobileViewport(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(
      "(max-width: 900px), (max-height: 540px) and (orientation: landscape) and (max-width: 1024px)"
    ).matches;
  }

  private filteredVideos(): TutorialVideoItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    const enforceCat = !this.isCompactMobileViewport();
    return CATALOG.videos.filter((v) => {
      if (enforceCat && this.activeCategory !== "all" && v.category !== this.activeCategory) {
        return false;
      }
      if (!q) return true;
      const hay = `${v.title} ${v.categoryLabel} ${v.summary}`.toLowerCase();
      return hay.includes(q);
    });
  }

  private isAppleTouchWebKit(): boolean {
    if (isIosHostApp()) return true;
    if (typeof navigator === "undefined") return false;
    const ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/i.test(ua)) return true;
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }

  private buildEmbedSrc(video: TutorialVideoItem): string {
    if (!video.youtubeVideoId) return "";
    const params = new URLSearchParams({
      rel: "0",
      modestbranding: "1",
      playsinline: "1",
      enablejsapi: "1",
    });
    // WebKit on iOS/iPadOS blocks unmuted cross-origin iframe autoplay after the first media
    // frame, which causes YouTube to fall back to silent muted autoplay with auto-captions enabled.
    // Leaving autoplay off on iOS/iPadOS lets a single direct tap inside the player start full-volume audio every time.
    if (!this.isAppleTouchWebKit()) {
      params.set("autoplay", "1");
    }
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtubeVideoId)}?${params.toString()}`;
  }

  private buildWatchOnYouTubeUrl(video: TutorialVideoItem): string {
    if (!video.youtubeVideoId) {
      return CATALOG.channel.playlistUrl || CATALOG.channel.url;
    }
    const params = new URLSearchParams({ v: video.youtubeVideoId });
    if (CATALOG.channel.playlistId) {
      params.set("list", CATALOG.channel.playlistId);
    }
    return `https://www.youtube.com/watch?${params.toString()}`;
  }

  private renderWatchViewHtml(video: TutorialVideoItem): string {
    const embedSrc = this.buildEmbedSrc(video);
    const mediaHtml = embedSrc
      ? `<div class="tutorials-video-frame-wrap">
          <iframe
            data-tut-iframe
            src="${esc(embedSrc)}"
            title="${esc(video.title)}"
            referrerpolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowfullscreen
          ></iframe>
        </div>`
      : `<div class="tutorials-video-placeholder" data-tut-placeholder>
          <div class="tutorials-video-placeholder-icon">${icons.play(26)}</div>
          <div class="tutorials-video-placeholder-copy">
            <strong>${esc(video.title)}</strong>
            <p class="note">Watch on the official ${esc(CATALOG.channel.handle)} YouTube channel.</p>
          </div>
          <a class="btn btn-armed btn-sm" href="${esc(CATALOG.channel.playlistUrl || CATALOG.channel.url)}" target="_blank" rel="noopener noreferrer">
            ${icons.youtube(18)}<span>Open ${esc(CATALOG.channel.handle)} on YouTube</span>
          </a>
        </div>`;

    return `
      <div class="tutorials-watch-wrap">
        <article class="card tutorials-player-card" data-tut-player-card="${esc(video.id)}">
          ${mediaHtml}
          <div class="tutorials-player-info">
            <div class="tutorials-player-title-row">
              <h2>${esc(video.title)}</h2>
              <div class="tutorials-player-meta-actions">
                <span class="badge mono">${esc(video.durationLabel)}</span>
                <a
                  class="btn btn-ghost tutorials-yt-btn"
                  data-tut-watch-youtube
                  href="${esc(this.buildWatchOnYouTubeUrl(video))}"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Watch on YouTube"
                  aria-label="Watch on YouTube"
                >${icons.youtube(20)}</a>
              </div>
            </div>
            <p class="note">${esc(video.summary)}</p>
          </div>
        </article>
      </div>`;
  }

  private renderCatalogCardsHtml(videos: TutorialVideoItem[]): string {
    if (videos.length === 0) {
      return `<div class="card tutorials-empty-card"><p class="note">No tutorials match "${esc(this.searchQuery)}".</p></div>`;
    }
    return videos
      .map((v) => {
        const thumbHtml = v.youtubeVideoId
          ? `<img class="tutorials-card-thumb-img" data-tut-thumb-img="${esc(v.youtubeVideoId)}" src="https://i.ytimg.com/vi/${encodeURIComponent(v.youtubeVideoId)}/maxresdefault.jpg" alt="" loading="lazy" />`
          : `<div class="tutorials-card-thumb-art" aria-hidden="true">
              <span class="tutorials-card-thumb-brand">SlapRF</span>
              <strong class="tutorials-card-thumb-art-title">${esc(v.title)}</strong>
            </div>`;
        return `
          <button
            type="button"
            class="card tutorials-grid-card"
            data-tut-select="${esc(v.id)}"
          >
            <div class="tutorials-card-thumb">
              ${thumbHtml}
              <span class="tutorials-card-play" aria-hidden="true">${icons.play(20)}</span>
              <span class="tutorials-card-duration mono">${esc(v.durationLabel)}</span>
            </div>
            <div class="tutorials-card-body">
              <strong class="tutorials-catalog-card-title">${esc(v.title)}</strong>
              <p class="note tutorials-catalog-card-desc">${esc(v.summary)}</p>
            </div>
          </button>`;
      })
      .join("");
  }

  private refreshCatalogGridDom(): void {
    const gridEl = this.el.querySelector<HTMLElement>("[data-tut-catalog-list]");
    if (gridEl) {
      gridEl.innerHTML = this.renderCatalogCardsHtml(this.filteredVideos());
    }
  }

  private render(): void {
    this.unloadActiveIframe();
    const watching = this.watchingVideoId
      ? CATALOG.videos.find((v) => v.id === this.watchingVideoId)
      : undefined;

    if (watching) {
      this.el.innerHTML = `
        <div class="tutorials-page" data-tutorials-root>
          ${this.renderWatchViewHtml(watching)}
        </div>`;
      return;
    }

    const videos = this.filteredVideos();
    const populatedCatIds = new Set(CATALOG.videos.map((v) => v.category));
    const visibleCategories = CATALOG.categories.filter(
      (c) => c.id === "all" || populatedCatIds.has(c.id)
    );
    const catPillsHtml = visibleCategories
      .map(
        (c) => `
        <button
          type="button"
          class="tutorials-filter-pill ${this.activeCategory === c.id ? "is-active" : ""}"
          data-tut-cat="${esc(c.id)}"
        >${esc(c.label)}</button>`
      )
      .join("");

    const playlistHref = CATALOG.channel.playlistUrl || CATALOG.channel.url;

    this.el.innerHTML = `
      <div class="tutorials-page" data-tutorials-root>
        <div class="tutorials-toolbar card">
          <div class="tutorials-toolbar-search">
            <div class="tutorials-search-row">
              ${icons.search(17)}
              <input
                type="search"
                class="input tutorials-search-input"
                data-tut-search
                placeholder="Search videos..."
                value="${esc(this.searchQuery)}"
                autocomplete="off"
                aria-label="Search tutorials"
              />
            </div>
          </div>
          <div class="tutorials-toolbar-right">
            <div class="tutorials-cat-pills" role="tablist" aria-label="Tutorial categories">
              ${catPillsHtml}
            </div>
            <a
              class="btn btn-ghost tutorials-yt-btn"
              data-tut-playlist-link
              href="${esc(playlistHref)}"
              target="_blank"
              rel="noopener noreferrer"
              title="Open SlapRF Tutorials playlist on YouTube"
              aria-label="Open SlapRF Tutorials playlist on YouTube"
            >
              ${icons.youtube(22)}
            </a>
          </div>
        </div>

        <div class="tutorials-grid" aria-label="Video catalog" data-tut-catalog-list>
          ${this.renderCatalogCardsHtml(videos)}
        </div>
      </div>`;
  }
}
