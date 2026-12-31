import { TAbstractFile, TFile, TFolder } from "obsidian";
import type { App, Plugin } from "obsidian";
import { kindForExtension, MediaKind } from "../media/kinds";
import type { LocalMediaItem } from "../media/types";
import type { MediaSourceProvider } from "./source";

/**
 * Every media file in the vault. Reads Obsidian's in-memory file list once,
 * then follows vault events so each change only touches the affected file.
 */
export class LocalSource implements MediaSourceProvider {
	private readonly items = new Map<string, LocalMediaItem>();
	/** Media path → notes that link to it, from Obsidian's resolved link graph. */
	private usage = new Map<string, string[]>();
	private snapshot: LocalMediaItem[] | null = null;
	private ready = false;
	private onChange: () => void = () => {};

	constructor(private readonly plugin: Plugin) {}

	start(onChange: () => void): void {
		this.onChange = onChange;
		const { app } = this.plugin;
		app.workspace.onLayoutReady(() => {
			this.usage = this.collectUsage();
			for (const file of app.vault.getFiles()) this.set(file);
			this.ready = true;
			this.changed();
			// Obsidian fires "resolved" after it finishes (re)resolving links, e.g. after an edit,
			// a rename that updated links, or the first full resolve at startup.
			let firstResolve = true;
			this.plugin.registerEvent(
				app.metadataCache.on("resolved", () => {
					let changed = this.refreshUsage();
					// Frontmatter may not be cached yet during the first scan; Excalidraw drawings
					// without the ".excalidraw.md" name are recognised by it, so check notes again once.
					if (firstResolve) {
						firstResolve = false;
						for (const note of app.vault.getMarkdownFiles()) changed = this.set(note) || changed;
					}
					if (changed) this.changed();
				}),
			);
			// A note can become (or stop being) an Excalidraw drawing when its frontmatter changes.
			this.plugin.registerEvent(
				app.metadataCache.on("changed", (file) => {
					if (this.set(file)) this.changed();
				}),
			);
			// Registered after the initial scan: during startup Obsidian fires a
			// "create" event for every file, which the scan already covers.
			this.plugin.registerEvent(app.vault.on("create", (f) => this.upsert(f)));
			this.plugin.registerEvent(app.vault.on("modify", (f) => this.upsert(f)));
			this.plugin.registerEvent(app.vault.on("delete", (f) => this.remove(f.path)));
			this.plugin.registerEvent(
				app.vault.on("rename", (f, oldPath) => {
					this.remove(oldPath);
					this.upsert(f);
				}),
			);
		});
	}

	isReady(): boolean {
		return this.ready;
	}

	getItems(): readonly LocalMediaItem[] {
		this.snapshot ??= Array.from(this.items.values());
		return this.snapshot;
	}

	private changed(): void {
		this.snapshot = null;
		this.onChange();
	}

	/**
	 * Inverts Obsidian's link graph (note → linked files) into media file → notes.
	 * It is kept in memory by Obsidian, so this reads no files.
	 */
	private collectUsage(): Map<string, string[]> {
		const usage = new Map<string, string[]>();
		const resolved = this.plugin.app.metadataCache.resolvedLinks;
		for (const [notePath, targets] of Object.entries(resolved)) {
			for (const target of Object.keys(targets)) {
				const notes = usage.get(target);
				if (notes) notes.push(notePath);
				else usage.set(target, [notePath]);
			}
		}
		for (const notes of usage.values()) notes.sort();
		return usage;
	}

	/** Recomputes usage; items whose usage changed are replaced so their cards redraw. */
	private refreshUsage(): boolean {
		this.usage = this.collectUsage();
		let changed = false;
		for (const [path, item] of this.items) {
			const usedIn = this.usage.get(path) ?? [];
			if (!sameList(usedIn, item.usedIn)) {
				this.items.set(path, { ...item, usedIn });
				changed = true;
			}
		}
		return changed;
	}

	/** Adds or updates a file; returns true when the index changed. */
	private set(file: TFile): boolean {
		const item = toLocalItem(this.plugin.app, file, this.usage.get(file.path) ?? []);
		if (item) {
			// Unchanged (same mtime, kind and usage): keep the object so the card is not redrawn.
			const old = this.items.get(item.id);
			if (old && old.mtime === item.mtime && old.kind === item.kind && old.name === item.name && old.usedIn === item.usedIn) {
				return false;
			}
			this.items.set(item.id, item);
			return true;
		}
		// A file renamed from .png to .txt, for example, stops being media.
		return this.items.delete(file.path);
	}

	private upsert(file: TAbstractFile): void {
		if (file instanceof TFolder) {
			// A moved or renamed folder: re-add everything inside it.
			for (const child of file.children) this.upsert(child);
			return;
		}
		if (file instanceof TFile && this.set(file)) this.changed();
	}

	/** Removes a file, or every item under a folder path. */
	private remove(path: string): void {
		let changed = this.items.delete(path);
		const prefix = `${path}/`;
		for (const id of this.items.keys()) {
			if (id.startsWith(prefix)) changed = this.items.delete(id) || changed;
		}
		if (changed) this.changed();
	}
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((value, i) => value === b[i]);
}

const EXCALIDRAW_SUFFIX = ".excalidraw.md";

/** Excalidraw drawings are notes named "*.excalidraw.md", or notes marked in their frontmatter. */
function isExcalidrawNote(app: App, file: TFile): boolean {
	if (file.extension !== "md") return false;
	if (file.name.toLowerCase().endsWith(EXCALIDRAW_SUFFIX)) return true;
	const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	return frontmatter !== undefined && "excalidraw-plugin" in frontmatter;
}

function kindForFile(app: App, file: TFile): MediaKind | null {
	if (file.extension === "md") return isExcalidrawNote(app, file) ? "excalidraw" : null;
	return kindForExtension(file.extension);
}

function displayName(file: TFile, kind: MediaKind): string {
	if (kind === "excalidraw" && file.extension === "md") return file.basename.replace(/\.excalidraw$/i, "");
	return file.name;
}

function toLocalItem(app: App, file: TFile, usedIn: string[]): LocalMediaItem | null {
	const kind = kindForFile(app, file);
	if (!kind) return null;
	return {
		id: file.path,
		source: "local",
		kind,
		name: displayName(file, kind),
		extension: kind === "excalidraw" ? "excalidraw" : file.extension.toLowerCase(),
		file,
		folder: file.parent?.path === "/" ? "" : (file.parent?.path ?? ""),
		size: file.stat.size,
		mtime: file.stat.mtime,
		ctime: file.stat.ctime,
		usedIn,
	};
}
