import { App, Menu, setIcon, TFile } from "obsidian";
import { splitName } from "../actions/rename";
import { addCollectionItems } from "../actions/collections";
import { CSS_PREFIX } from "../constants";
import { kindDef } from "../media/kinds";
import type { LocalMediaItem, MediaItem } from "../media/types";
import type { MetaStore } from "../store/MetaStore";
import { folderLabel, formatBytes } from "../util/format";
import { badgeText, notesLabel, openLabel, renderThumb, sourceUrl } from "./cards";
import { renderYouTubePlayer } from "./players";

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;

export interface DetailsHandlers {
	onClose: () => void;
	onOpenItem: (item: MediaItem) => void;
	/** Opens the full-screen viewer on this item. */
	onView: (item: MediaItem) => void;
	/** Renames a local file; resolves to an error message, or null on success. */
	onRename: (item: LocalMediaItem, name: string) => Promise<string | null>;
}

/**
 * Side panel for the selected item: a larger preview, its details and the notes that use it.
 * Rename (stage 6) and tags/collections (stage 7) will be added here.
 */
export class DetailsPanel {
	private item: MediaItem | null = null;
	private renaming = false;
	private metaEl: HTMLElement | null = null;
	/** Set after adding a tag, so the redrawn tag field gets focus back for the next one. */
	private refocusTagInput = false;

	constructor(
		private readonly app: App,
		private readonly el: HTMLElement,
		private readonly store: MetaStore,
		private readonly handlers: DetailsHandlers,
	) {
		this.el.hide();
	}

	get current(): MediaItem | null {
		return this.item;
	}

	show(item: MediaItem): void {
		// The index replaces an item object whenever it changes, so identity means "unchanged".
		if (this.item === item && this.el.isShown()) return;
		if (this.item?.id !== item.id) this.renaming = false;
		else if (this.renaming && this.el.isShown()) {
			// Keep what the user is typing; the form re-renders once the rename finishes.
			this.item = item;
			return;
		}
		this.item = item;
		this.render(item);
		this.el.show();
	}

	/** Shows the item with its name field ready to edit (local files only). */
	startRename(item: LocalMediaItem): void {
		this.renaming = true;
		this.item = item;
		this.render(item);
		this.el.show();
	}

	/**
	 * Redraws only tags, description and collections after a store change,
	 * so a playing video or the rename field are left alone.
	 */
	refreshMeta(): void {
		if (this.item && this.metaEl) this.renderMeta(this.metaEl, this.item);
	}

	hide(): void {
		this.renaming = false;
		this.metaEl = null;
		this.item = null;
		this.el.empty();
		this.el.hide();
	}

	private render(item: MediaItem): void {
		const el = this.el;
		el.empty();

		const top = el.createDiv({ cls: cls("details-top") });
		top.createDiv({ cls: cls("details-kind"), text: kindDef(item.kind).label.replace(/s$/, "") });
		const close = top.createEl("button", {
			cls: ["clickable-icon", cls("details-close")],
			attr: { "aria-label": "Close details" },
		});
		setIcon(close, "x");
		close.addEventListener("click", () => this.handlers.onClose());

		this.renderPreview(el.createDiv({ cls: cls("details-preview") }), item);

		this.renderName(el.createDiv({ cls: cls("details-name-row") }), item);
		const facts = el.createEl("dl", { cls: cls("details-facts") });
		const fact = (label: string, value: string): void => {
			facts.createEl("dt", { text: label });
			facts.createEl("dd", { text: value, attr: { title: value } });
		};
		fact("Type", badgeText(item));
		if (item.source === "local") {
			fact("Size", formatBytes(item.size));
			fact("Folder", folderLabel(item.folder));
			fact("Modified", new Date(item.mtime).toLocaleString());
		} else if (item.source === "web") {
			fact("Site", item.host);
			fact("Link", item.url);
		} else {
			fact("Note", item.note.path);
			fact("Line", String(item.line + 1));
		}
		if (item.source === "note") {
			el.createEl("pre", { cls: cls("details-code") }).createEl("code", { text: item.code });
		}

		const open = el.createEl("button", {
			cls: ["mod-cta", cls("details-open")],
			text: openLabel(item),
		});
		open.addEventListener("click", () => this.handlers.onOpenItem(item));

		this.metaEl = el.createDiv({ cls: cls("details-meta") });
		this.renderMeta(this.metaEl, item);

		this.renderUsage(el, item);
	}

	private renderName(row: HTMLElement, item: MediaItem): void {
		if (item.source === "local" && this.renaming) {
			this.renderRenameForm(row, item);
			return;
		}
		row.createDiv({ cls: cls("details-name"), text: item.name });
		if (item.source !== "local") return;
		const edit = row.createEl("button", {
			cls: ["clickable-icon", cls("details-rename")],
			attr: { "aria-label": "Rename file" },
		});
		setIcon(edit, "pencil");
		edit.addEventListener("click", () => this.startRename(item));
	}

	private renderRenameForm(row: HTMLElement, item: LocalMediaItem): void {
		const form = row.createEl("form", { cls: cls("rename-form") });
		const field = form.createDiv({ cls: cls("rename-field") });
		const input = field.createEl("input", {
			type: "text",
			value: splitName(item).base,
			attr: { "aria-label": "New file name", spellcheck: "false" },
		});
		field.createSpan({ cls: cls("rename-ext"), text: splitName(item).ending });
		const error = form.createDiv({ cls: cls("rename-error") });
		error.hide();

		const buttons = form.createDiv({ cls: cls("rename-buttons") });
		const cancel = buttons.createEl("button", { text: "Cancel", type: "button" });
		const save = buttons.createEl("button", { cls: "mod-cta", text: "Rename", type: "submit" });
		form.createDiv({
			cls: cls("details-hint"),
			text: "Links to this file in your notes are updated automatically.",
		});

		const stop = (): void => {
			this.renaming = false;
			this.render(item);
		};
		cancel.addEventListener("click", stop);
		input.addEventListener("keydown", (evt) => {
			if (evt.key === "Escape") {
				// Escape cancels the rename instead of closing the whole panel.
				evt.stopPropagation();
				stop();
			}
		});
		form.addEventListener("submit", (evt) => {
			evt.preventDefault();
			save.disabled = true;
			void this.handlers.onRename(item, input.value).then((message) => {
				save.disabled = false;
				if (message) {
					error.setText(message);
					error.show();
					input.focus();
				} else {
					this.renaming = false;
					if (this.item) this.render(this.item);
				}
			});
		});

		window.setTimeout(() => input.select(), 0);
	}

	/** Larger, interactive preview where the format allows it. */
	private renderPreview(preview: HTMLElement, item: MediaItem): void {
		if (item.source === "web" && item.provider === "youtube" && item.providerId) {
			renderYouTubePlayer(preview.createDiv({ cls: cls("details-yt") }), item.providerId, item.name);
			this.addExpandButton(preview, item);
			return;
		}
		if (item.kind === "video") {
			preview.createEl("video", {
				attr: { src: sourceUrl(item, this.app), controls: "", preload: "metadata", playsinline: "" },
			});
			this.addExpandButton(preview, item);
			return;
		}
		if (item.kind === "audio") {
			const icon = preview.createDiv({ cls: cls("details-glyph") });
			setIcon(icon, kindDef(item.kind).icon);
			preview.createEl("audio", { attr: { src: sourceUrl(item, this.app), controls: "", preload: "none" } });
			return;
		}
		preview.addClass(cls("thumb"));
		renderThumb(preview, item, this.app);
		if (item.kind === "image" || item.kind === "gif" || kindDef(item.kind).group === "diagram") {
			preview.addClass(cls("is-viewable"));
			preview.setAttr("aria-label", "View full size");
			preview.addEventListener("click", () => this.handlers.onView(item));
		}
	}

	/** Small button over players (whose own clicks control playback) to open the viewer. */
	private addExpandButton(preview: HTMLElement, item: MediaItem): void {
		const button = preview.createEl("button", {
			cls: ["clickable-icon", cls("details-expand")],
			attr: { "aria-label": "View full size" },
		});
		setIcon(button, "maximize-2");
		button.addEventListener("click", () => this.handlers.onView(item));
	}

	private renderMeta(container: HTMLElement, item: MediaItem): void {
		container.empty();
		const meta = this.store.getMeta(item.id);

		// Description: saved when the field loses focus.
		const descriptionBlock = container.createDiv({ cls: cls("details-block") });
		descriptionBlock.createDiv({ cls: cls("details-heading"), text: "Description" });
		const textarea = descriptionBlock.createEl("textarea", {
			cls: cls("details-description"),
			attr: { placeholder: "Add a description…", rows: "3", "aria-label": "Description" },
		});
		textarea.value = meta.description;
		textarea.addEventListener("change", () => this.store.setDescription(item.id, textarea.value));

		// Tags: chips plus a field; Enter or comma adds.
		const tagBlock = container.createDiv({ cls: cls("details-block") });
		tagBlock.createDiv({ cls: cls("details-heading"), text: "Tags" });
		const chips = tagBlock.createDiv({ cls: cls("chips") });
		for (const tag of meta.tags) {
			this.chip(chips, `#${tag}`, `Remove tag ${tag}`, () => {
				this.store.setTags(item.id, meta.tags.filter((t) => t !== tag));
			});
		}
		const tagInput = chips.createEl("input", {
			cls: cls("chip-input"),
			type: "text",
			attr: { placeholder: "Add tag…", "aria-label": "Add tag" },
		});
		// The field is redrawn after each change; removing a focused field fires "blur",
		// which must not add the same tag a second time.
		let committed = false;
		const addTag = (): void => {
			const value = tagInput.value.replace(/,/g, "").trim();
			if (!value || committed) return;
			committed = true;
			this.refocusTagInput = true;
			this.store.setTags(item.id, [...meta.tags, value]);
		};
		tagInput.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter" || evt.key === ",") {
				evt.preventDefault();
				addTag();
			} else if (evt.key === "Backspace" && !tagInput.value && meta.tags.length > 0 && !committed) {
				committed = true;
				this.refocusTagInput = true;
				this.store.setTags(item.id, meta.tags.slice(0, -1));
			}
		});
		tagInput.addEventListener("blur", addTag);
		if (this.refocusTagInput) {
			this.refocusTagInput = false;
			window.setTimeout(() => tagInput.focus(), 0);
		}

		// Collections this item belongs to.
		const collectionBlock = container.createDiv({ cls: cls("details-block") });
		collectionBlock.createDiv({ cls: cls("details-heading"), text: "Collections" });
		const collectionChips = collectionBlock.createDiv({ cls: cls("chips") });
		for (const collection of this.store.collectionsOf(item.id)) {
			this.chip(collectionChips, collection.name, `Remove from ${collection.name}`, () => {
				this.store.removeFromCollection(collection.id, [item.id]);
			});
		}
		const add = collectionChips.createEl("button", { cls: cls("chip-add") });
		setIcon(add.createSpan({ cls: cls("chip-add-icon") }), "plus");
		add.createSpan({ text: "Add to collection" });
		add.addEventListener("click", (evt) => {
			const menu = new Menu();
			addCollectionItems(menu, this.app, this.store, [item.id]);
			menu.showAtMouseEvent(evt);
		});
	}

	private chip(parent: HTMLElement, text: string, removeLabel: string, onRemove: () => void): void {
		const chip = parent.createDiv({ cls: cls("chip") });
		chip.createSpan({ text });
		const remove = chip.createEl("button", { cls: cls("chip-remove"), attr: { "aria-label": removeLabel } });
		setIcon(remove, "x");
		remove.addEventListener("click", onRemove);
	}

	private renderUsage(el: HTMLElement, item: MediaItem): void {
		const section = el.createDiv({ cls: cls("details-usage") });
		const count = item.usedIn.length;
		section.createDiv({
			cls: cls("details-heading"),
			text: count === 0 ? "Not used in any note" : `Used in ${notesLabel(count)}`,
		});
		if (count === 0) {
			section.createDiv({
				cls: cls("details-hint"),
				text: "No note links to or embeds this file.",
			});
			return;
		}

		const list = section.createDiv({ cls: cls("details-notes") });
		for (const path of item.usedIn) {
			const note = this.app.vault.getAbstractFileByPath(path);
			const row = list.createEl("button", { cls: cls("details-note"), attr: { title: path } });
			setIcon(row.createSpan({ cls: cls("details-note-icon") }), "file-text");
			const text = row.createDiv({ cls: cls("details-note-text") });
			text.createDiv({ cls: cls("details-note-name"), text: note instanceof TFile ? note.basename : path });
			const parent = note instanceof TFile ? (note.parent?.path ?? "") : "";
			text.createDiv({ cls: cls("details-note-path"), text: folderLabel(parent === "/" ? "" : parent) });
			row.addEventListener("click", () => {
				if (note instanceof TFile) void this.app.workspace.getLeaf("tab").openFile(note);
			});
		}
	}
}
