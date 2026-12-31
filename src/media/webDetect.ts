import type { DomainRule } from "../data";
import { kindForExtension, MediaKind } from "./kinds";
import type { WebProvider } from "./types";

/**
 * Works out what a web URL points to, without any network request.
 * Order: explicit hint in the alt text → known provider → file extension → the user's domain
 * rules → built-in image hosts.
 * Anything left is reported as unknown; the caller decides what to assume.
 */

export interface WebDetection {
	kind: MediaKind | null;
	provider: WebProvider | null;
	providerId: string | null;
	extension: string;
}

/** Alt-text words that force a kind, e.g. `![video](https://...)`. */
const ALT_HINTS: Record<string, MediaKind> = {
	image: "image",
	img: "image",
	gif: "gif",
	video: "video",
	audio: "audio",
	pdf: "pdf",
};

/** Hosts that only serve images, even when the URL has no extension. */
const IMAGE_HOSTS = [
	"i.imgur.com",
	"pbs.twimg.com",
	"i.redd.it",
	"preview.redd.it",
	"images.unsplash.com",
	"lh3.googleusercontent.com",
	"i.pinimg.com",
	"external-content.duckduckgo.com",
	"upload.wikimedia.org",
	"cdn.discordapp.com",
	"media.discordapp.net",
];

/** Returns the parsed URL when it is a safe http(s) link, null otherwise. */
export function parseWebUrl(raw: string): URL | null {
	try {
		const url = new URL(raw.trim());
		return url.protocol === "http:" || url.protocol === "https:" ? url : null;
	} catch {
		return null;
	}
}

/** Returns the alt-text hint kind, if the alt text (before any "|size") is a hint word. */
export function kindFromAlt(alt: string): MediaKind | null {
	const word = (alt.split("|")[0] ?? "").trim().toLowerCase();
	return ALT_HINTS[word] ?? null;
}

export function youTubeId(url: URL): string | null {
	const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
	let id: string | null = null;
	if (host === "youtu.be") {
		id = url.pathname.slice(1).split("/")[0] ?? null;
	} else if (host === "youtube.com" || host === "youtube-nocookie.com") {
		if (url.pathname === "/watch") id = url.searchParams.get("v");
		else {
			const match = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(url.pathname);
			id = match?.[1] ?? null;
		}
	}
	return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

function extensionOf(url: URL): string {
	const lastSegment = url.pathname.split("/").pop() ?? "";
	const dot = lastSegment.lastIndexOf(".");
	if (dot > 0) return lastSegment.slice(dot + 1).toLowerCase();
	// Some CDNs put the format in the query string, e.g. ?format=jpg or ?fm=png.
	const format = url.searchParams.get("format") ?? url.searchParams.get("fm");
	return format ? format.toLowerCase() : "";
}

/** True when host is the rule's host or one of its subdomains. */
function hostMatches(hostname: string, ruleHost: string): boolean {
	const host = hostname.replace(/^www\./, "");
	return host === ruleHost || host.endsWith(`.${ruleHost}`);
}

export function detectWebMedia(url: URL, alt: string, rules: readonly DomainRule[] = []): WebDetection {
	const extension = extensionOf(url);
	const hinted = kindFromAlt(alt);

	const ytId = youTubeId(url);
	if (ytId) {
		return { kind: hinted ?? "video", provider: "youtube", providerId: ytId, extension };
	}

	const byExtension = kindForExtension(extension);
	const byRule = rules.find((rule) => hostMatches(url.hostname, rule.host))?.kind ?? null;
	const byHost = IMAGE_HOSTS.includes(url.hostname) ? "image" : null;
	return {
		kind: hinted ?? byExtension ?? byRule ?? byHost,
		provider: null,
		providerId: null,
		extension: byExtension ? extension : "",
	};
}
