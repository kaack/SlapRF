import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { pushAppHash } from "../core/router";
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

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const backBtn = target.closest<HTMLElement>("[data-tut-back]");
      if (backBtn) {
        this.watchingVideoId = null;
        pushAppHash("#/tutorials");
        this.render();
        return;
      }

      const catBtn = target.closest<HTMLButtonElement>("[data-tut-cat]");
      if (catBtn) {
        const nextCat = catBtn.dataset.tutCat || "all";
        if (this.activeCategory !== nextCat) {
          this.activeCategory = nextCat;
          this.watchingVideoId = null;
          this.render();
        }
        return;
      }

      const cardBtn = target.closest<HTMLElement>("[data-tut-select]");
      if (cardBtn) {
        const vidId = cardBtn.dataset.tutSelect || "";
        if (vidId) {
          this.watchingVideoId = vidId;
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

    this.render();
  }

  public override onActivate(): void {
    this.syncFromHash();
    this.render();
  }

  public override onDeactivate(): void {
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

  private syncFromHash(): void {
    if (typeof window === "undefined") return;
    const raw = (window.location.hash || "").replace(/^#\/?/, "");
    const parts = raw.split("/");
    if (parts[0] === "tutorials" && parts[1]) {
      const decoded = decodeURIComponent(parts[1]);
      if (CATALOG.videos.some((v) => v.id === decoded)) {
        this.watchingVideoId = decoded;
        return;
      }
    }
    this.watchingVideoId = null;
  }

  private filteredVideos(): TutorialVideoItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    return CATALOG.videos.filter((v) => {
      if (this.activeCategory !== "all" && v.category !== this.activeCategory) {
        return false;
      }
      if (!q) return true;
      const hay = `${v.title} ${v.categoryLabel} ${v.summary}`.toLowerCase();
      return hay.includes(q);
    });
  }

  private buildEmbedSrc(video: TutorialVideoItem): string {
    if (!video.youtubeVideoId) return "";
    const params = new URLSearchParams({
      rel: "0",
      modestbranding: "1",
      enablejsapi: "1",
      autoplay: "1",
    });
    if (CATALOG.channel.playlistId) {
      params.set("list", CATALOG.channel.playlistId);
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
          <a class="btn btn-armed btn-sm" href="${esc(CATALOG.channel.url)}" target="_blank" rel="noopener noreferrer">
            ${icons.video(14)}<span>Open ${esc(CATALOG.channel.handle)} on YouTube</span>
          </a>
        </div>`;

    return `
      <div class="tutorials-watch-wrap">
        <div class="tutorials-watch-nav">
          <button type="button" class="btn btn-ghost btn-sm" data-tut-back>
            ${icons.chevronLeft(14)}<span>All Tutorials</span>
          </button>
          <a
            class="btn btn-ghost btn-sm"
            href="${esc(this.buildWatchOnYouTubeUrl(video))}"
            target="_blank"
            rel="noopener noreferrer"
          >
            ${icons.video(14)}<span>Watch on YouTube</span>
          </a>
        </div>
        <article class="card tutorials-player-card" data-tut-player-card="${esc(video.id)}">
          ${mediaHtml}
          <div class="tutorials-player-info">
            <div class="tutorials-player-title-row">
              <h2>${esc(video.title)}</h2>
              <span class="badge mono">${esc(video.durationLabel)}</span>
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
          ? `<img class="tutorials-card-thumb-img" src="https://i.ytimg.com/vi/${encodeURIComponent(v.youtubeVideoId)}/hqdefault.jpg" alt="" loading="lazy" />`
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
          class="races-filter-pill ${this.activeCategory === c.id ? "is-active" : ""}"
          data-tut-cat="${esc(c.id)}"
        >${esc(c.label)}</button>`
      )
      .join("");

    this.el.innerHTML = `
      <div class="tutorials-page" data-tutorials-root>
        <div class="tutorials-toolbar card">
          <div class="tutorials-toolbar-left">
            <div class="races-preset-pills" role="tablist" aria-label="Tutorial categories">
              ${catPillsHtml}
            </div>
          </div>
          <div class="tutorials-toolbar-right">
            <input
              type="search"
              class="input input-sm tutorials-search-input"
              data-tut-search
              placeholder="Search videos..."
              value="${esc(this.searchQuery)}"
              aria-label="Search tutorials"
            />
            ${
              CATALOG.channel.playlistUrl
                ? `<a
                    class="btn btn-ghost btn-sm"
                    href="${esc(CATALOG.channel.playlistUrl)}"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open full SlapRF Tutorials playlist on YouTube"
                  >
                    ${icons.play(14)}<span>Playlist</span>
                  </a>`
                : ""
            }
            <a
              class="btn btn-ghost btn-sm"
              href="${esc(CATALOG.channel.url)}"
              target="_blank"
              rel="noopener noreferrer"
              title="Open official SlapRF YouTube channel"
            >
              ${icons.video(15)}<span>${esc(CATALOG.channel.handle)}</span>
            </a>
          </div>
        </div>

        <div class="tutorials-grid" aria-label="Video catalog" data-tut-catalog-list>
          ${this.renderCatalogCardsHtml(videos)}
        </div>
      </div>`;
  }
}
