import { App, normalizePath } from "obsidian";
import type { LocalMediaItem } from "../media/types";

/** Characters Obsidian does not allow in file names (they break links or paths). */
const FORBIDDEN = /[\\/:*?"<>|#^[\]]/;

export type RenameResult = { ok: true; newPath: string } | { ok: false; error: string };

/**
 * Splits a file name into the editable part and the fixed ending, e.g.
 * "photo.jpg" → "photo" + ".jpg", "Plan.excalidraw.md" → "Plan" + ".excalidraw.md"
 * (Excalidraw drawings keep their double extension so they stay recognised).
 */
export function splitName(item: LocalMediaItem): { base: string; ending: string } {
	const name = item.file.name;
	const lower = name.toLowerCase();
	if (lower.endsWith(".excalidraw.md")) {
		return { base: name.slice(0, -".excalidraw.md".length), ending: name.slice(-".excalidraw.md".length) };
	}
	return { base: item.file.basename, ending: `.${item.file.extension}` };
}

/**
 * Renames a media file in place, keeping its folder and extension.
 * Uses Obsidian's FileManager, which updates every link to the file in the vault
 * (following the user's "Automatically update internal links" preference).
 */
export async function renameLocalItem(app: App, item: LocalMediaItem, rawName: string): Promise<RenameResult> {
	const name = rawName.trim();
	if (!name) return { ok: false, error: "The name cannot be empty." };
	if (FORBIDDEN.test(name)) {
		return { ok: false, error: 'Names cannot contain \\ / : * ? " < > | # ^ [ ]' };
	}
	if (name.startsWith(".")) return { ok: false, error: "Names cannot start with a dot." };
	const { base, ending } = splitName(item);
	if (name === base) return { ok: true, newPath: item.file.path };

	const fileName = `${name}${ending}`;
	const newPath = normalizePath(item.folder ? `${item.folder}/${fileName}` : fileName);
	const existing = app.vault.getAbstractFileByPath(newPath);
	// A case-only change (photo → Photo) points at the same file on case-insensitive systems.
	if (existing && existing !== item.file) {
		return { ok: false, error: "A file with that name already exists in this folder." };
	}

	try {
		await app.fileManager.renameFile(item.file, newPath);
		return { ok: true, newPath };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : "The file could not be renamed." };
	}
}
