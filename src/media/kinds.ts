/**
 * Registry of media kinds. Each kind declares how it is recognised and how it is labelled.
 * Adding a new kind (Excalidraw, Mermaid, Canvas, ...) means adding one entry here,
 * plus its card renderer later; nothing else in the plugin has to change.
 */

export type MediaKind = "image" | "gif" | "video" | "audio" | "pdf" | "canvas" | "excalidraw" | "mermaid";

/** Kinds that share one tab. Diagrams are drawn from their source (JSON, Excalidraw, Mermaid code). */
export type KindGroup = "media" | "diagram";

export interface MediaKindDef {
	id: MediaKind;
	/** Plural label used for tabs and counters. */
	label: string;
	/** Lucide icon name. */
	icon: string;
	/** Lower-case file extensions, without the dot. Empty for kinds found another way. */
	extensions: readonly string[];
	group: KindGroup;
}

export const MEDIA_KINDS: readonly MediaKindDef[] = [
	{
		id: "image",
		label: "Images",
		icon: "image",
		extensions: ["png", "jpg", "jpeg", "webp", "avif", "bmp", "svg"],
		group: "media",
	},
	{ id: "gif", label: "GIFs", icon: "clapperboard", extensions: ["gif"], group: "media" },
	{ id: "video", label: "Videos", icon: "film", extensions: ["mp4", "webm", "ogv", "mov", "mkv"], group: "media" },
	{ id: "audio", label: "Audio", icon: "music", extensions: ["mp3", "wav", "m4a", "ogg", "flac", "3gp"], group: "media" },
	{ id: "pdf", label: "PDFs", icon: "file-text", extensions: ["pdf"], group: "media" },
	// Diagrams. Excalidraw drawings are usually "*.excalidraw.md" notes, recognised by name or
	// frontmatter (see isExcalidrawFile); Mermaid diagrams live in code blocks inside notes.
	{ id: "canvas", label: "Canvas", icon: "layout-dashboard", extensions: ["canvas"], group: "diagram" },
	{ id: "excalidraw", label: "Excalidraw", icon: "pencil-ruler", extensions: ["excalidraw"], group: "diagram" },
	{ id: "mermaid", label: "Mermaid", icon: "workflow", extensions: [], group: "diagram" },
];

export const DIAGRAM_KINDS: readonly MediaKindDef[] = MEDIA_KINDS.filter((k) => k.group === "diagram");

const kindByExtension = new Map<string, MediaKind>(
	MEDIA_KINDS.flatMap((kind) => kind.extensions.map((ext) => [ext, kind.id] as const)),
);

/** Returns the media kind for a file extension, or null when it is not media. */
export function kindForExtension(extension: string): MediaKind | null {
	return kindByExtension.get(extension.toLowerCase()) ?? null;
}

export function kindDef(kind: MediaKind): MediaKindDef {
	const def = MEDIA_KINDS.find((k) => k.id === kind);
	if (!def) throw new Error(`Unknown media kind: ${kind}`);
	return def;
}
