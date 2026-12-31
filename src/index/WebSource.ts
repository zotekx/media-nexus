import { TFile } from "obsidian";
import type { Plugin } from "obsidian";
import type { DomainRule, UrlTypeCache } from "../data";
import { parseWebEmbeds } from "../media/parseEmbeds";
import type { WebMediaItem } from "../media/types";
import { detectWebMedia, kindFromAlt, parseWebUrl } from "../media/webDetect";
import type { NoteParser } from "./NoteScanner";
import type { MediaSourceProvider } from "./source";

/** One validated `![alt](url)` found in a note. Classification happens later, with current settings. */
interface WebRef {
	url: string;
	alt: string;
}

/** What the web source needs from the settings to classify links. */
export interface WebDetectionContext {
	rules: readonly DomainRule[];
	/** Results of network detection, by URL. */
	urlTypes: Readonly<Record<string, UrlTypeCache>>;
	/** Called with links whose type is still unknown; network detection decides which to check. */
	onUnknown: (urls: string[]) => void;
}

/**
 * Web media embedded in notes with `![](https://...)`. Note text comes from the NoteScanner;
 * items are classified when the list is built, so rule changes need no re-scan.
 */
export class WebSource implements MediaSourceProvider, NoteParser {
	/** Embeds per note path. */
	private readonly refsByNote = new Map<string, WebRef[]>();
	private snapshot: WebMediaItem[] | null = null;
	private ready = false;
	private onChange: () => void = () => {};

	constructor(
		private readonly plugin: Plugin,
		private readonly context: () => WebDetectionContext,
	) {}

	start(onChange: () => void): void {
		this.onChange = onChange;
	}

	setNote(path: string, markdown: string): void {
		const refs = toRefs(markdown);
		const previous = this.refsByNote.get(path);
		if (refs.length === 0) {
			if (this.refsByNote.delete(path)) this.changed();
			return;
		}
		if (previous && sameRefs(previous, refs)) return;
		this.refsByNote.set(path, refs);
		this.changed();
	}

	deleteNote(path: string): void {
		if (this.refsByNote.delete(path)) this.changed();
	}

	renameNote(oldPath: string, newPath: string): void {
		const refs = this.refsByNote.get(oldPath);
		if (!refs) return;
		this.refsByNote.delete(oldPath);
		this.refsByNote.set(newPath, refs);
		this.changed();
	}

	markReady(): void {
		this.ready = true;
		this.changed();
	}

	isReady(): boolean {
		return this.ready;
	}

	/** Classification inputs changed (domain rules, network results): rebuild the items. */
	invalidate(): void {
		this.changed();
	}

	/** Merges the embeds of every note into one item per URL, classified with current settings. */
	getItems(): readonly WebMediaItem[] {
		if (this.snapshot) return this.snapshot;
		const { vault } = this.plugin.app;
		const context = this.context();
		const byUrl = new Map<string, WebMediaItem>();
		const unknown: string[] = [];

		for (const [notePath, refs] of this.refsByNote) {
			const note = vault.getAbstractFileByPath(notePath);
			const noteMtime = note instanceof TFile ? note.stat.mtime : 0;
			for (const ref of refs) {
				const existing = byUrl.get(ref.url);
				if (existing) {
					if (!existing.usedIn.includes(notePath)) existing.usedIn.push(notePath);
					existing.mtime = Math.max(existing.mtime, noteMtime);
					continue;
				}
				const item = classify(ref, context);
				if (!item) continue;
				if (item.guessed) unknown.push(ref.url);
				byUrl.set(ref.url, { ...item, usedIn: [notePath], mtime: noteMtime });
			}
		}
		for (const item of byUrl.values()) item.usedIn.sort();
		this.snapshot = Array.from(byUrl.values());
		if (unknown.length > 0) context.onUnknown(unknown);
		return this.snapshot;
	}

	private changed(): void {
		this.snapshot = null;
		this.onChange();
	}
}

function toRefs(markdown: string): WebRef[] {
	const refs: WebRef[] = [];
	const seen = new Set<string>();
	for (const embed of parseWebEmbeds(markdown)) {
		const url = parseWebUrl(embed.url);
		if (!url || seen.has(url.href)) continue;
		seen.add(url.href);
		refs.push({ url: url.href, alt: embed.alt });
	}
	return refs;
}

function sameRefs(a: WebRef[], b: WebRef[]): boolean {
	return a.length === b.length && a.every((ref, i) => ref.url === b[i]?.url && ref.alt === b[i]?.alt);
}

function classify(ref: WebRef, context: WebDetectionContext): Omit<WebMediaItem, "usedIn" | "mtime"> | null {
	const url = parseWebUrl(ref.url);
	if (!url) return null;
	const detection = detectWebMedia(url, ref.alt, context.rules);
	// Network detection answers only for links nothing else could recognise.
	const probed = detection.kind === null ? context.urlTypes[ref.url]?.kind ?? null : null;
	const kind = detection.kind ?? probed;
	return {
		id: `url:${url.href}`,
		source: "web",
		kind: kind ?? "image",
		guessed: kind === null,
		name: displayName(url, ref.alt, detection.provider),
		extension: detection.extension,
		url: url.href,
		host: url.hostname.replace(/^www\./, ""),
		provider: detection.provider,
		providerId: detection.providerId,
	};
}

/** Alt text when it is a real caption, else a readable file name, else the site. */
function displayName(url: URL, alt: string, provider: string | null): string {
	const caption = (alt.split("|")[0] ?? "").trim();
	if (caption && !kindFromAlt(caption)) return caption;
	if (provider === "youtube") return "YouTube video";
	const last = url.pathname.split("/").pop() ?? "";
	if (/\.[a-z0-9]{2,5}$/i.test(last)) {
		try {
			return decodeURIComponent(last);
		} catch {
			return last;
		}
	}
	return url.hostname.replace(/^www\./, "");
}
