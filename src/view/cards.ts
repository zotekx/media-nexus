import { App, setIcon } from "obsidian";
import { CSS_PREFIX } from "../constants";
import { kindDef, MediaKind } from "../media/kinds";
import type { MediaItem } from "../media/types";
import { folderLabel, formatBytes } from "../util/format";
import { renderCanvas, renderExcalidraw, renderMermaid } from "./diagrams";

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;

/** Display options that affect how thumbnails are drawn. */
export interface ThumbOptions {
	/** Load web media in the grid (off: icon until opened). */
	loadWebPreviews: boolean;
	/** Paint the first frame of videos (off: icon). */
	videoThumbnails: boolean;
	/** Draw Canvas / Excalidraw / Mermaid thumbnails (off: icon). */
	diagramPreviews: boolean;
}

/** Used by the details panel and the viewer: the user asked to see this item, so draw it. */
const ALL_PREVIEWS: ThumbOptions = { loadWebPreviews: true, videoThumbnails: true, diagramPreviews: true };

/** Draws the preview area of a card. One renderer per media kind. */
type ThumbRenderer = (thumb: HTMLElement, item: MediaItem, app: App, options: ThumbOptions) => void;

/** URL the browser loads for an item: a vault resource path, or the web link itself. */
export function sourceUrl(item: MediaItem, app: App): string {
	switch (item.source) {
		case "local":
			return app.vault.getResourcePath(item.file);
		case "web":
			return item.url;
		case "note":
			return "";
	}
}

/** Fallback for kinds without a visual preview. */
function renderIconThumb(thumb: HTMLElement, item: MediaItem): void {
	thumb.empty();
	thumb.addClass(cls("thumb-icon"));
	setIcon(thumb.createDiv({ cls: cls("thumb-glyph") }), kindDef(item.kind).icon);
}

/**
 * Shown when a preview fails to load: a missing local file, or a web link that is offline,
 * blocked, or (for guessed kinds) not an image after all. It still reads as a link.
 */
function renderFailedThumb(thumb: HTMLElement, item: MediaItem): void {
	if (item.source !== "web") {
		renderIconThumb(thumb, item);
		return;
	}
	thumb.empty();
	thumb.addClass(cls("thumb-icon"), cls("thumb-failed"));
	setIcon(thumb.createDiv({ cls: cls("thumb-glyph") }), item.guessed ? "link" : kindDef(item.kind).icon);
	thumb.createDiv({ cls: cls("thumb-note"), text: "Not loaded" });
}

function loadImage(thumb: HTMLElement, item: MediaItem, src: string): HTMLImageElement {
	const img = thumb.createEl("img", {
		attr: {
			src,
			alt: item.name,
			loading: "lazy",
			decoding: "async",
			draggable: "false",
			// Do not tell external sites which page loaded the image.
			referrerpolicy: "no-referrer",
		},
	});
	img.addEventListener("error", () => renderFailedThumb(thumb, item), { once: true });
	return img;
}

function addPlayOverlay(thumb: HTMLElement): void {
	setIcon(thumb.createDiv({ cls: cls("thumb-play") }), "play");
}

const renderImageThumb: ThumbRenderer = (thumb, item, app) => {
	loadImage(thumb, item, sourceUrl(item, app));
};

const renderVideoThumb: ThumbRenderer = (thumb, item, app, options) => {
	if (item.source === "web" && item.provider === "youtube" && item.providerId) {
		loadImage(thumb, item, `https://i.ytimg.com/vi/${encodeURIComponent(item.providerId)}/hqdefault.jpg`);
		addPlayOverlay(thumb);
		return;
	}
	if (!options.videoThumbnails) {
		renderIconThumb(thumb, item);
		addPlayOverlay(thumb);
		return;
	}
	// "#t=0.1" makes the browser paint the first frame; "metadata" avoids loading the whole file.
	const video = thumb.createEl("video", {
		attr: { src: `${sourceUrl(item, app)}#t=0.1`, preload: "metadata", muted: "", playsinline: "" },
	});
	video.addEventListener("error", () => renderFailedThumb(thumb, item), { once: true });
	addPlayOverlay(thumb);
};

const THUMB_RENDERERS: Record<MediaKind, ThumbRenderer> = {
	image: renderImageThumb,
	gif: renderImageThumb,
	video: renderVideoThumb,
	audio: (thumb, item) => renderIconThumb(thumb, item),
	pdf: (thumb, item) => renderIconThumb(thumb, item),
	canvas: (thumb, item, app) => {
		if (item.source === "local") renderCanvas(diagramBox(thumb), item.file, app);
	},
	excalidraw: (thumb, item) => {
		if (item.source === "local") renderExcalidraw(diagramBox(thumb), item.file);
	},
	mermaid: (thumb, item) => {
		if (item.source === "note") renderMermaid(diagramBox(thumb), item.code, item.name);
	},
};

/** Diagrams are shown whole ("contain") on a neutral background, unlike cropped photos. */
function diagramBox(thumb: HTMLElement): HTMLElement {
	thumb.addClass(cls("thumb-diagram"));
	return thumb.createDiv({ cls: cls("diagram-box") });
}

/** Draws the thumbnail for any item into a container. */
export function renderThumb(thumb: HTMLElement, item: MediaItem, app: App, options: ThumbOptions = ALL_PREVIEWS): void {
	if (item.source === "web" && !options.loadWebPreviews) {
		// Nothing is requested from the web; the item still reads as a link.
		renderIconThumb(thumb, item);
		return;
	}
	if (!options.diagramPreviews && kindDef(item.kind).group === "diagram") {
		renderIconThumb(thumb, item);
		return;
	}
	THUMB_RENDERERS[item.kind](thumb, item, app, options);
}

export function badgeText(item: MediaItem): string {
	if (item.source === "web" && item.provider === "youtube") return "YOUTUBE";
	if (kindDef(item.kind).group === "diagram") return item.kind.toUpperCase();
	return item.extension ? item.extension.toUpperCase() : "WEB";
}

/** Second line of a card: size and folder, site, or the note a diagram lives in. */
function detailsLine(item: MediaItem): string {
	switch (item.source) {
		case "local":
			return `${formatBytes(item.size)} · ${folderLabel(item.folder)}`;
		case "web":
			return item.host;
		case "note":
			return `In ${item.note.basename}`;
	}
}

/** Label of the main "open" action for an item. */
export function openLabel(item: MediaItem): string {
	return item.source === "local" ? "Open file" : item.source === "web" ? "Open link" : "Open in note";
}

export function notesLabel(count: number): string {
	return `${count} ${count === 1 ? "note" : "notes"}`;
}

/** Card display settings. */
export interface CardOptions extends ThumbOptions {
	showNames: boolean;
	showDetails: boolean;
	showUsage: boolean;
}

export interface CardHandlers {
	/** Single click: select and show details. */
	onSelect: (item: MediaItem) => void;
	/** Double click or Enter: open the full-screen viewer. */
	onView: (item: MediaItem) => void;
	isSelected: (item: MediaItem) => boolean;
	/** Right click: actions menu. */
	onContextMenu: (item: MediaItem, evt: MouseEvent) => void;
	/** Multi-selection checkbox; shift-click selects a range. */
	isChecked: (item: MediaItem) => boolean;
	onToggleCheck: (item: MediaItem, range: boolean) => void;
	/** Tags shown under the name. */
	getTags: (item: MediaItem) => readonly string[];
	options: () => CardOptions;
}

/** Builds a gallery card. Sizing and position are set by the grid. */
export function createCard(app: App, item: MediaItem, handlers: CardHandlers): HTMLElement {
	const card = createDiv({
		cls: cls("card"),
		attr: { tabindex: "0", "aria-label": item.name, "data-id": item.id },
	});
	card.toggleClass("is-selected", handlers.isSelected(item));

	const options = handlers.options();
	const thumb = card.createDiv({ cls: cls("thumb") });
	renderThumb(thumb, item, app, options);
	card.createDiv({ cls: cls("badge"), text: badgeText(item) });

	const checked = handlers.isChecked(item);
	card.toggleClass("is-checked", checked);
	const check = card.createEl("button", {
		cls: cls("check"),
		attr: { "aria-label": "Select", "aria-pressed": String(checked) },
	});
	setIcon(check, "check");
	check.addEventListener("click", (evt) => {
		evt.stopPropagation();
		handlers.onToggleCheck(item, evt.shiftKey);
	});
	check.addEventListener("dblclick", (evt) => evt.stopPropagation());

	const markers = card.createDiv({ cls: cls("markers") });
	if (item.source === "web") {
		setIcon(markers.createDiv({ cls: cls("marker"), attr: { "aria-label": "Web link" } }), "globe");
	}
	const uses = item.usedIn.length;
	if (options.showUsage) {
		const usage = markers.createDiv({
			cls: [cls("marker"), cls("usage")],
			attr: { "aria-label": uses === 0 ? "Not used in any note" : `Used in ${notesLabel(uses)}` },
		});
		usage.toggleClass("is-unused", uses === 0);
		setIcon(usage.createSpan({ cls: cls("marker-icon") }), "link");
		usage.createSpan({ text: String(uses) });
	}

	const info = card.createDiv({ cls: cls("info") });
	if (!options.showNames && !options.showDetails) info.hide();
	if (options.showNames) info.createDiv({ cls: cls("name"), text: item.name, attr: { title: item.name } });
	const tags = handlers.getTags(item);
	const details = detailsLine(item);
	if (options.showDetails) {
		info.createDiv({
			cls: cls("meta"),
			text: tags.length > 0 ? `${tags.map((t) => `#${t}`).join(" ")} · ${details}` : details,
			attr: { title: item.source === "web" ? item.url : details },
		});
	}

	card.addEventListener("click", () => handlers.onSelect(item));
	card.addEventListener("dblclick", () => handlers.onView(item));
	card.addEventListener("contextmenu", (evt) => {
		evt.preventDefault();
		handlers.onContextMenu(item, evt);
	});
	card.addEventListener("keydown", (evt) => {
		if (evt.key === "Enter") handlers.onView(item);
	});
	return card;
}
