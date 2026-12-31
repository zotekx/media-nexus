import { debounce, requestUrl } from "obsidian";
import type { UrlTypeCache } from "../data";
import type { MediaKind } from "../media/kinds";

/** At most this many requests run at the same time. */
const CONCURRENCY = 3;
/** Links that could not be identified are asked again after a week. */
const RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** Maps a Content-Type header to a media kind; null for anything else (web pages, JSON…). */
export function kindFromContentType(contentType: string): MediaKind | null {
	const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
	if (type === "image/gif") return "gif";
	if (type.startsWith("image/")) return "image";
	if (type.startsWith("video/")) return "video";
	if (type.startsWith("audio/")) return "audio";
	if (type === "application/pdf") return "pdf";
	return null;
}

/**
 * Optional network detection (off by default). For links nothing else could recognise, it sends
 * a HEAD request — headers only, no file download — through Obsidian's requestUrl and reads the
 * Content-Type. Results are cached in data.json so each link is asked about once.
 */
export class NetworkProbe {
	private readonly queue: string[] = [];
	private readonly pending = new Set<string>();
	private active = 0;
	private readonly flush: () => void;

	constructor(
		private readonly isEnabled: () => boolean,
		private readonly cache: Record<string, UrlTypeCache>,
		onResults: () => void,
	) {
		this.flush = debounce(onResults, 500, true);
	}

	enqueue(urls: readonly string[]): void {
		if (!this.isEnabled()) return;
		const now = Date.now();
		for (const url of urls) {
			if (this.pending.has(url)) continue;
			const cached = this.cache[url];
			if (cached && (cached.kind !== null || now - cached.checkedAt < RETRY_AFTER_MS)) continue;
			this.pending.add(url);
			this.queue.push(url);
		}
		this.pump();
	}

	/** Forgets every result, so links are checked again (when detection is on). */
	clearCache(): void {
		for (const url of Object.keys(this.cache)) delete this.cache[url];
	}

	private pump(): void {
		while (this.active < CONCURRENCY && this.queue.length > 0 && this.isEnabled()) {
			const url = this.queue.shift();
			if (!url) break;
			this.active++;
			void this.check(url).finally(() => {
				this.active--;
				this.pending.delete(url);
				this.pump();
			});
		}
	}

	private async check(url: string): Promise<void> {
		let kind: MediaKind | null = null;
		try {
			const response = await requestUrl({ url, method: "HEAD", throw: false });
			if (response.status >= 200 && response.status < 400) {
				const header = Object.entries(response.headers).find(([name]) => name.toLowerCase() === "content-type");
				kind = header ? kindFromContentType(header[1]) : null;
			}
		} catch {
			// Offline, DNS failure, blocked: leave it unknown and retry later.
		}
		this.cache[url] = { kind, checkedAt: Date.now() };
		this.flush();
	}
}
