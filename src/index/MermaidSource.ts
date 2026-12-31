import { TFile } from "obsidian";
import type { Plugin } from "obsidian";
import { mermaidTitle, mermaidType, parseMermaidBlocks } from "../media/parseMermaid";
import type { NoteMediaItem } from "../media/types";
import type { NoteParser } from "./NoteScanner";
import type { MediaSourceProvider } from "./source";

/** Builds the stable id of the n-th Mermaid block of a note. */
export function mermaidId(notePath: string, index: number): string {
	return `mermaid:${notePath}#${index}`;
}

/** Mermaid diagrams written in notes as ```mermaid code blocks. One item per block. */
export class MermaidSource implements MediaSourceProvider, NoteParser {
	private readonly itemsByNote = new Map<string, NoteMediaItem[]>();
	private snapshot: NoteMediaItem[] | null = null;
	private ready = false;
	private onChange: () => void = () => {};

	constructor(private readonly plugin: Plugin) {}

	start(onChange: () => void): void {
		this.onChange = onChange;
	}

	isReady(): boolean {
		return this.ready;
	}

	getItems(): readonly NoteMediaItem[] {
		this.snapshot ??= Array.from(this.itemsByNote.values()).flat();
		return this.snapshot;
	}

	setNote(path: string, markdown: string): void {
		const note = this.plugin.app.vault.getAbstractFileByPath(path);
		const blocks = note instanceof TFile ? parseMermaidBlocks(markdown) : [];
		const previous = this.itemsByNote.get(path) ?? [];
		if (blocks.length === 0) {
			if (this.itemsByNote.delete(path)) this.changed();
			return;
		}
		if (!(note instanceof TFile)) return;

		const sameTypeCount = new Map<string, number>();
		const items = blocks.map((block, index): NoteMediaItem => {
			const type = mermaidType(block.code);
			const n = (sameTypeCount.get(type) ?? 0) + 1;
			sameTypeCount.set(type, n);
			const title = mermaidTitle(block.code);
			const old = previous[index];
			const item: NoteMediaItem = {
				id: mermaidId(path, index),
				source: "note",
				kind: "mermaid",
				name: title ?? `${note.basename} · ${type}${n > 1 ? ` ${n}` : ""}`,
				extension: "",
				mtime: note.stat.mtime,
				usedIn: [path],
				note,
				code: block.code,
				line: block.line,
			};
			// Keep the old object when nothing visible changed, so its card is not redrawn.
			return old && old.code === item.code && old.name === item.name && old.line === item.line ? old : item;
		});
		if (items.length === previous.length && items.every((item, i) => item === previous[i])) return;
		this.itemsByNote.set(path, items);
		this.changed();
	}

	deleteNote(path: string): void {
		if (this.itemsByNote.delete(path)) this.changed();
	}

	renameNote(oldPath: string, newPath: string): void {
		const items = this.itemsByNote.get(oldPath);
		if (!items) return;
		this.itemsByNote.delete(oldPath);
		const note = this.plugin.app.vault.getAbstractFileByPath(newPath);
		if (!(note instanceof TFile)) return;
		this.itemsByNote.set(
			newPath,
			items.map((item, index) => ({ ...item, id: mermaidId(newPath, index), note, usedIn: [newPath] })),
		);
		this.changed();
	}

	markReady(): void {
		this.ready = true;
		this.changed();
	}

	private changed(): void {
		this.snapshot = null;
		this.onChange();
	}
}
