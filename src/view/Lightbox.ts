import { App, Modal, setIcon } from "obsidian";
import { CSS_PREFIX } from "../constants";
import { kindDef } from "../media/kinds";
import type { MediaItem } from "../media/types";
import { badgeText, openLabel, sourceUrl } from "./cards";
import { renderCanvas, renderExcalidraw, renderMermaid } from "./diagrams";
import { renderYouTubePlayer } from "./players";

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;

export interface LightboxHandlers {
	onOpenItem: (item: MediaItem) => void;
	/** Called when the user moves to another item, so the gallery can follow. */
	onNavigate?: (item: MediaItem) => void;
}

/**
 * Full-screen viewer. Walks through the list it was opened with (the gallery's current
 * order and filters): ← → to move, click the image to zoom, Escape to close.
 * Videos, audio and YouTube only start when the user presses play.
 */
export class Lightbox extends Modal {
	private index: number;
	private stageEl!: HTMLElement;
	private captionEl!: HTMLElement;
	private counterEl!: HTMLElement;
	private openButton!: HTMLButtonElement;

	constructor(
		app: App,
		private readonly items: readonly MediaItem[],
		start: number,
		private readonly handlers: LightboxHandlers,
	) {
		super(app);
		this.index = Math.min(Math.max(0, start), Math.max(0, items.length - 1));
	}

	override onOpen(): void {
		this.modalEl.addClass(cls("lightbox"));
		this.containerEl.addClass(cls("lightbox-container"));

		const { contentEl } = this;
		this.stageEl = contentEl.createDiv({ cls: cls("lb-stage") });
		this.addSwipe(this.stageEl);
		// Clicking the dark area around the media closes the viewer, like a backdrop.
		this.stageEl.addEventListener("click", (evt) => {
			if (evt.target === this.stageEl) this.close();
		});

		if (this.items.length > 1) {
			this.navButton(contentEl, "prev", "chevron-left", "Previous", -1);
			this.navButton(contentEl, "next", "chevron-right", "Next", 1);
			this.scope.register([], "ArrowLeft", () => {
				this.move(-1);
				return false;
			});
			this.scope.register([], "ArrowRight", () => {
				this.move(1);
				return false;
			});
		}

		const bar = contentEl.createDiv({ cls: cls("lb-bar") });
		this.captionEl = bar.createDiv({ cls: cls("lb-caption") });
		this.counterEl = bar.createDiv({ cls: cls("lb-counter") });
		this.openButton = bar.createEl("button", { cls: cls("lb-open") });
		this.openButton.addEventListener("click", () => {
			const item = this.items[this.index];
			if (!item) return;
			this.close();
			this.handlers.onOpenItem(item);
		});
		// Our own close button lives here, away from the app's window controls at the top.
		const close = bar.createEl("button", { cls: cls("lb-close"), attr: { "aria-label": "Close viewer (Esc)" } });
		setIcon(close.createSpan({ cls: cls("lb-close-icon") }), "x");
		close.createSpan({ text: "Close" });
		close.addEventListener("click", () => this.close());

		this.show();
	}

	override onClose(): void {
		// Removing the elements also stops any video, audio or YouTube player.
		this.contentEl.empty();
	}

	/** Horizontal swipe moves to the previous/next item on touch screens (not while zoomed). */
	private addSwipe(stage: HTMLElement): void {
		let startX = 0;
		let startY = 0;
		stage.addEventListener(
			"touchstart",
			(evt) => {
				const touch = evt.touches[0];
				if (!touch || evt.touches.length > 1) return;
				startX = touch.clientX;
				startY = touch.clientY;
			},
			{ passive: true },
		);
		stage.addEventListener(
			"touchend",
			(evt) => {
				const touch = evt.changedTouches[0];
				if (!touch || this.items.length < 2 || stage.hasClass("is-zoomed")) return;
				const dx = touch.clientX - startX;
				const dy = touch.clientY - startY;
				if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) this.move(dx < 0 ? 1 : -1);
			},
			{ passive: true },
		);
	}

	private navButton(parent: HTMLElement, side: string, icon: string, label: string, step: number): void {
		const button = parent.createEl("button", {
			cls: [cls("lb-nav"), cls(`lb-${side}`)],
			attr: { "aria-label": label },
		});
		setIcon(button, icon);
		button.addEventListener("click", () => this.move(step));
	}

	private move(step: number): void {
		const count = this.items.length;
		this.index = (this.index + step + count) % count;
		this.show();
		const item = this.items[this.index];
		if (item) this.handlers.onNavigate?.(item);
	}

	private show(): void {
		const item = this.items[this.index];
		if (!item) return;
		this.stageEl.empty();
		this.stageEl.removeClass("is-zoomed");
		this.renderMedia(this.stageEl, item);

		this.captionEl.empty();
		this.captionEl.createSpan({ cls: cls("lb-name"), text: item.name });
		this.captionEl.createSpan({ cls: cls("lb-type"), text: badgeText(item) });
		this.counterEl.setText(this.items.length > 1 ? `${this.index + 1} / ${this.items.length}` : "");
		this.openButton.setText(openLabel(item));
	}

	private renderMedia(stage: HTMLElement, item: MediaItem): void {
		if (item.source === "web" && item.provider === "youtube" && item.providerId) {
			renderYouTubePlayer(stage.createDiv({ cls: cls("lb-video") }), item.providerId, item.name);
			return;
		}
		const src = sourceUrl(item, this.app);
		switch (item.kind) {
			case "image":
			case "gif": {
				const img = stage.createEl("img", {
					cls: cls("lb-image"),
					attr: { src, alt: item.name, referrerpolicy: "no-referrer", draggable: "false" },
				});
				img.addEventListener("click", () => stage.toggleClass("is-zoomed", !stage.hasClass("is-zoomed")));
				img.addEventListener("error", () => this.renderUnavailable(stage, item), { once: true });
				return;
			}
			case "video":
				stage.createEl("video", {
					cls: cls("lb-video"),
					attr: { src, controls: "", preload: "metadata", playsinline: "" },
				});
				return;
			case "audio": {
				const box = stage.createDiv({ cls: cls("lb-audio") });
				setIcon(box.createDiv({ cls: cls("lb-glyph") }), kindDef(item.kind).icon);
				box.createEl("audio", { attr: { src, controls: "", preload: "metadata" } });
				return;
			}
			case "canvas":
				if (item.source === "local") renderCanvas(stage.createDiv({ cls: cls("lb-diagram") }), item.file, this.app);
				return;
			case "excalidraw":
				if (item.source === "local") renderExcalidraw(stage.createDiv({ cls: cls("lb-diagram") }), item.file);
				return;
			case "mermaid":
				if (item.source === "note") renderMermaid(stage.createDiv({ cls: cls("lb-diagram") }), item.code, item.name);
				return;
			default:
				this.renderUnavailable(stage, item, "No preview for this type. Use “Open” below.");
		}
	}

	private renderUnavailable(stage: HTMLElement, item: MediaItem, text = "This item could not be loaded."): void {
		stage.empty();
		const box = stage.createDiv({ cls: cls("lb-audio") });
		setIcon(box.createDiv({ cls: cls("lb-glyph") }), kindDef(item.kind).icon);
		box.createDiv({ cls: cls("lb-message"), text });
	}
}
