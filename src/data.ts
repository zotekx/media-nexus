/**
 * Shape of the plugin's data.json. Everything the plugin persists lives here,
 * inside the plugin's own folder, so the user's notes and media are never modified.
 */

import { MEDIA_KINDS, MediaKind } from "./media/kinds";

export const SORT_MODES = ["modified-desc", "modified-asc", "name-asc", "size-desc"] as const;
export type SortMode = (typeof SORT_MODES)[number];

/** "Links from this site are always <kind>", e.g. pinimg.com → image. */
export interface DomainRule {
	/** Lower-case host name; also matches its subdomains. */
	host: string;
	kind: MediaKind;
}

export interface MediaNexusSettings {
	/** Minimum card width in pixels; cards stretch to fill the row. */
	cardSize: number;
	sort: SortMode;
	sidebarOpen: boolean;

	// Cards
	showNames: boolean;
	showDetails: boolean;
	showUsage: boolean;
	videoThumbnails: boolean;

	// Diagrams
	/** Include Canvas, Excalidraw and Mermaid in the library (Diagrams tab and All media). */
	showDiagrams: boolean;
	/** Draw diagram thumbnails in the grid (off: icon until opened). */
	diagramPreviews: boolean;

	// Web links
	/** Load thumbnails of web media in the grid. Off shows an icon until the item is opened. */
	loadWebPreviews: boolean;
	/** Ask the server for the file type of links that could not be recognised. Off by default. */
	networkDetection: boolean;
	domainRules: DomainRule[];
}

/** Result of asking a server what a link is (network detection), cached per URL. */
export interface UrlTypeCache {
	/** null when the server answered with something that is not media, or did not answer. */
	kind: MediaKind | null;
	/** When it was checked (ms); failed checks are retried after a while. */
	checkedAt: number;
}

/** User-added information about one item, keyed by item id (vault path or "url:<url>"). */
export interface ItemMeta {
	tags: string[];
	description: string;
}

export interface Collection {
	id: string;
	name: string;
	/** Item ids, in the order they were added. */
	items: string[];
}

export interface MediaNexusData {
	/** Bumped when the stored shape changes, so older files can be migrated. */
	version: 1;
	settings: MediaNexusSettings;
	metadata: Record<string, ItemMeta>;
	collections: Collection[];
	urlTypes: Record<string, UrlTypeCache>;
}

export const CARD_SIZE_MIN = 140;
export const CARD_SIZE_MAX = 360;
const MAX_TAG_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_NAME_LENGTH = 120;

export function defaultData(): MediaNexusData {
	return {
		version: 1,
		settings: {
			cardSize: 240,
			sort: "modified-desc",
			sidebarOpen: true,
			showNames: true,
			showDetails: true,
			showUsage: true,
			videoThumbnails: true,
			showDiagrams: true,
			diagramPreviews: true,
			loadWebPreviews: true,
			networkDetection: false,
			domainRules: [],
		},
		// No prototype: item ids come from file names, and "__proto__" must stay a plain key.
		metadata: Object.create(null) as Record<string, ItemMeta>,
		collections: [],
		urlTypes: Object.create(null) as Record<string, UrlTypeCache>,
	};
}

const KIND_IDS = new Set<string>(MEDIA_KINDS.map((k) => k.id));
const isKind = (value: unknown): value is MediaKind => typeof value === "string" && KIND_IDS.has(value);

/** "https://www.Pinterest.com/x" or "*.pinimg.com" → "pinterest.com" / "pinimg.com"; "" if invalid. */
export function normalizeHost(raw: string): string {
	let host = raw.trim().toLowerCase();
	host = host.replace(/^[a-z]+:\/\//, "").replace(/^\*\./, "").split(/[/?#:]/)[0] ?? "";
	host = host.replace(/^www\./, "");
	return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : "";
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** "#Travel  photos" → "Travel-photos". Returns "" for anything unusable. */
export function normalizeTag(raw: string): string {
	return raw
		.trim()
		.replace(/^#+/, "")
		.replace(/\s+/g, "-")
		.replace(/[,]/g, "")
		.slice(0, MAX_TAG_LENGTH);
}

/** Trims, drops empties and removes case-insensitive duplicates, keeping the first spelling. */
export function cleanTags(tags: readonly string[]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const raw of tags) {
		const tag = normalizeTag(raw);
		const key = tag.toLowerCase();
		if (!tag || seen.has(key)) continue;
		seen.add(key);
		result.push(tag);
	}
	return result;
}

export function cleanName(raw: string): string {
	return raw.trim().slice(0, MAX_NAME_LENGTH);
}

export function cleanDescription(raw: string): string {
	return raw.slice(0, MAX_DESCRIPTION_LENGTH);
}

/**
 * Builds a valid data object from whatever loadData() returned.
 * data.json can be edited by hand or come from an older version, so nothing in it is trusted.
 */
export function normalizeData(raw: unknown): MediaNexusData {
	const data = defaultData();
	if (!isRecord(raw)) return data;

	const settings = raw.settings;
	if (isRecord(settings)) {
		if (typeof settings.cardSize === "number" && Number.isFinite(settings.cardSize)) {
			data.settings.cardSize = clamp(Math.round(settings.cardSize), CARD_SIZE_MIN, CARD_SIZE_MAX);
		}
		if (typeof settings.sort === "string" && (SORT_MODES as readonly string[]).includes(settings.sort)) {
			data.settings.sort = settings.sort as SortMode;
		}
		const flags = [
			"sidebarOpen",
			"showNames",
			"showDetails",
			"showUsage",
			"videoThumbnails",
			"showDiagrams",
			"diagramPreviews",
			"loadWebPreviews",
			"networkDetection",
		] as const;
		for (const flag of flags) {
			const value = settings[flag];
			if (typeof value === "boolean") data.settings[flag] = value;
		}
		if (Array.isArray(settings.domainRules)) {
			const hosts = new Set<string>();
			for (const rule of settings.domainRules) {
				if (!isRecord(rule) || typeof rule.host !== "string" || !isKind(rule.kind)) continue;
				const host = normalizeHost(rule.host);
				if (!host || hosts.has(host)) continue;
				hosts.add(host);
				data.settings.domainRules.push({ host, kind: rule.kind });
			}
		}
	}

	if (isRecord(raw.urlTypes)) {
		for (const [url, value] of Object.entries(raw.urlTypes)) {
			if (!isRecord(value) || typeof value.checkedAt !== "number") continue;
			if (value.kind !== null && !isKind(value.kind)) continue;
			data.urlTypes[url] = { kind: value.kind, checkedAt: value.checkedAt };
		}
	}

	if (isRecord(raw.metadata)) {
		for (const [id, value] of Object.entries(raw.metadata)) {
			if (!isRecord(value)) continue;
			const tags = Array.isArray(value.tags)
				? cleanTags(value.tags.filter((t): t is string => typeof t === "string"))
				: [];
			const description = typeof value.description === "string" ? cleanDescription(value.description) : "";
			if (tags.length > 0 || description) data.metadata[id] = { tags, description };
		}
	}

	if (Array.isArray(raw.collections)) {
		const ids = new Set<string>();
		for (const value of raw.collections) {
			if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") continue;
			if (ids.has(value.id)) continue;
			ids.add(value.id);
			const items = Array.isArray(value.items)
				? Array.from(new Set(value.items.filter((i): i is string => typeof i === "string")))
				: [];
			data.collections.push({ id: value.id, name: cleanName(value.name) || "Untitled", items });
		}
	}
	return data;
}
