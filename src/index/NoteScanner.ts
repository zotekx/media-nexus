import type { Plugin } from "obsidian";

/** Something that extracts items from note text (web embeds, Mermaid blocks…). */
export interface NoteParser {
	/** Re-parses one note's text. */
	setNote(path: string, markdown: string): void;
	deleteNote(path: string): void;
	renameNote(oldPath: string, newPath: string): void;
	/** Called once, after the first full scan. */
	markReady(): void;
}

/** Notes read per batch during the initial scan, so the UI never freezes on large vaults. */
const SCAN_BATCH = 100;

/**
 * Reads every note once and hands the text to all parsers, so adding a parser never adds
 * another pass over the vault. Afterwards it reuses the text Obsidian passes in the metadata
 * "changed" event, so an edited note is not read again.
 */
export class NoteScanner {
	constructor(
		private readonly plugin: Plugin,
		private readonly parsers: readonly NoteParser[],
	) {}

	start(): void {
		const { app } = this.plugin;
		app.workspace.onLayoutReady(() => {
			this.plugin.registerEvent(
				app.metadataCache.on("changed", (file, data) => {
					for (const parser of this.parsers) parser.setNote(file.path, data);
				}),
			);
			this.plugin.registerEvent(
				app.vault.on("delete", (file) => {
					for (const parser of this.parsers) parser.deleteNote(file.path);
				}),
			);
			this.plugin.registerEvent(
				app.vault.on("rename", (file, oldPath) => {
					for (const parser of this.parsers) parser.renameNote(oldPath, file.path);
				}),
			);
			void this.initialScan();
		});
	}

	private async initialScan(): Promise<void> {
		const { vault } = this.plugin.app;
		const notes = vault.getMarkdownFiles();
		for (let i = 0; i < notes.length; i += SCAN_BATCH) {
			const batch = notes.slice(i, i + SCAN_BATCH);
			const contents = await Promise.all(batch.map((note) => vault.cachedRead(note)));
			batch.forEach((note, j) => {
				for (const parser of this.parsers) parser.setNote(note.path, contents[j] ?? "");
			});
		}
		for (const parser of this.parsers) parser.markReady();
	}
}
