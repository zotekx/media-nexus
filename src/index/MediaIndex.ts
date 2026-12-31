import { debounce, Events } from "obsidian";
import type { EventRef } from "obsidian";
import type MediaNexusPlugin from "../main";
import type { MediaItem } from "../media/types";
import { LocalSource } from "./LocalSource";
import { MermaidSource } from "./MermaidSource";
import { NoteScanner } from "./NoteScanner";
import type { MediaSourceProvider } from "./source";
import { WebSource } from "./WebSource";

/**
 * Merges every media source into one list and tells views when it changes.
 * Bursts of changes (a folder move, a sync) collapse into a single "changed" event.
 */
export class MediaIndex extends Events {
	private readonly sources: MediaSourceProvider[];
	private readonly web: WebSource;
	private readonly scanner: NoteScanner;
	private readonly notifyChanged = debounce(() => this.trigger("changed"), 150, true);

	constructor(plugin: MediaNexusPlugin) {
		super();
		this.web = new WebSource(plugin, () => ({
			rules: plugin.data.settings.domainRules,
			urlTypes: plugin.data.urlTypes,
			onUnknown: (urls) => plugin.probe.enqueue(urls),
		}));
		const mermaid = new MermaidSource(plugin);
		this.sources = [new LocalSource(plugin), this.web, mermaid];
		// One pass over the notes feeds every source that reads note text.
		this.scanner = new NoteScanner(plugin, [this.web, mermaid]);
	}

	start(): void {
		for (const source of this.sources) source.start(() => this.notifyChanged());
		this.scanner.start();
	}

	/** Re-classifies web links, after domain rules or network results changed. */
	refreshWeb(): void {
		this.web.invalidate();
	}

	/** True once every source has finished its first scan. */
	isReady(): boolean {
		return this.sources.every((source) => source.isReady());
	}

	getItems(): MediaItem[] {
		return this.sources.flatMap((source) => source.getItems());
	}

	override on(name: "changed", callback: () => void): EventRef {
		return super.on(name, callback);
	}
}
