import type { MediaItem } from "../media/types";

/**
 * A provider of media items (local files, web links, and later Excalidraw, Mermaid…).
 * Each source tracks its own changes and calls `onChange`; the index merges them.
 */
export interface MediaSourceProvider {
	/** Starts the initial scan and change tracking. */
	start(onChange: () => void): void;
	isReady(): boolean;
	getItems(): readonly MediaItem[];
}
