import type { TFile } from "obsidian";
import type { MediaKind } from "./kinds";

/** local: a file in the vault. web: a link embedded in notes. note: content inside a note (Mermaid). */
export type MediaSource = "local" | "web" | "note";

interface MediaItemBase {
	/** Stable key: vault path for files, "url:<url>" for web links, "mermaid:<note>#<n>" for diagrams. */
	id: string;
	source: MediaSource;
	kind: MediaKind;
	/** Display name. */
	name: string;
	/** Lower-case extension without the dot; "" when unknown. */
	extension: string;
	/** Local: file modified time. Web: latest modified time of the notes that embed it. */
	mtime: number;
	/** Paths of the notes that link to or embed this item, sorted. */
	usedIn: string[];
}

export interface LocalMediaItem extends MediaItemBase {
	source: "local";
	file: TFile;
	/** Folder path; "" is the vault root. */
	folder: string;
	size: number;
	ctime: number;
}

/** Known sites with special handling (thumbnail, badge). */
export type WebProvider = "youtube";

export interface WebMediaItem extends MediaItemBase {
	source: "web";
	url: string;
	host: string;
	provider: WebProvider | null;
	/** Provider-specific id, e.g. the YouTube video id. */
	providerId: string | null;
	/**
	 * True when the kind could not be recognised and is assumed from the `![]()` syntax
	 * (Obsidian shows such embeds as images). The card falls back to a link if it does not load.
	 */
	guessed: boolean;
}

/** A diagram written inside a note, such as a ```mermaid code block. */
export interface NoteMediaItem extends MediaItemBase {
	source: "note";
	note: TFile;
	/** The diagram source code. */
	code: string;
	/** 0-based line of the block's opening fence, to open the note there. */
	line: number;
}

export type MediaItem = LocalMediaItem | WebMediaItem | NoteMediaItem;
