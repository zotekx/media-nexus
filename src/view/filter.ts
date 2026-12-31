import type { SortMode } from "../data";
import { kindDef, MediaKind } from "../media/kinds";
import type { MediaItem } from "../media/types";
import type { MetaStore } from "../store/MetaStore";

/** A single kind, every kind, or the whole diagram group (Canvas, Excalidraw, Mermaid). */
export type KindFilter = MediaKind | "all" | "diagrams";
/** "local" covers vault files and diagrams written inside notes. */
export type SourceFilter = "all" | "local" | "web";
export type UsageFilter = "all" | "used" | "unused";

export interface FilterState {
	kind: KindFilter;
	source: SourceFilter;
	usage: UsageFilter;
	/** Collection id, or null for the whole library. */
	collection: string | null;
	/** Tag (any case), or null for every tag. */
	tag: string | null;
	query: string;
	sort: SortMode;
}

export const SORT_LABELS: Record<SortMode, string> = {
	"modified-desc": "Recently modified",
	"modified-asc": "Oldest modified",
	"name-asc": "Name (A to Z)",
	"size-desc": "Largest first",
};

export const SOURCE_LABELS: Record<SourceFilter, string> = {
	all: "All sources",
	local: "Local files",
	web: "Web links",
};

export const USAGE_LABELS: Record<UsageFilter, string> = {
	all: "Used or not",
	used: "Used in notes",
	unused: "Not used",
};

function matchesUsage(item: MediaItem, usage: UsageFilter): boolean {
	if (usage === "all") return true;
	return usage === "used" ? item.usedIn.length > 0 : item.usedIn.length === 0;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Web items have no known size; they sort after every local file. */
const sizeOf = (item: MediaItem): number => (item.source === "local" ? item.size : -1);

export function matchesKind(item: MediaItem, kind: KindFilter): boolean {
	if (kind === "all") return true;
	if (kind === "diagrams") return kindDef(item.kind).group === "diagram";
	return item.kind === kind;
}

function matchesSource(item: MediaItem, source: SourceFilter): boolean {
	if (source === "all") return true;
	return source === "web" ? item.source === "web" : item.source !== "web";
}

const COMPARATORS: Record<SortMode, (a: MediaItem, b: MediaItem) => number> = {
	"modified-desc": (a, b) => b.mtime - a.mtime,
	"modified-asc": (a, b) => a.mtime - b.mtime,
	"name-asc": (a, b) => collator.compare(a.name, b.name),
	"size-desc": (a, b) => sizeOf(b) - sizeOf(a),
};

function searchText(item: MediaItem, meta: MetaStore): string {
	const extra =
		item.source === "local"
			? item.folder
			: item.source === "web"
				? `${item.host} ${item.url}`
				: `${item.note.path} ${item.code}`;
	const { tags, description } = meta.getMeta(item.id);
	return `${item.name} ${extra} ${tags.join(" ")} ${description}`.toLowerCase();
}

/** Every query word must appear in the name, folder, site, URL, tags or description. */
function matchesQuery(item: MediaItem, words: string[], meta: MetaStore): boolean {
	if (words.length === 0) return true;
	const haystack = searchText(item, meta);
	return words.every((word) => haystack.includes(word));
}

/** Items matching every filter except the kind tab; tabs count from this list. */
export function applySourceAndQuery(items: readonly MediaItem[], state: FilterState, meta: MetaStore): MediaItem[] {
	const words = state.query.toLowerCase().replace(/#/g, "").split(/\s+/).filter(Boolean);
	const { collection, tag } = state;
	return items.filter(
		(item) =>
			matchesSource(item, state.source) &&
			matchesUsage(item, state.usage) &&
			(collection === null || meta.isInCollection(collection, item.id)) &&
			(tag === null || meta.hasTag(item.id, tag)) &&
			matchesQuery(item, words, meta),
	);
}

/** Pure function: returns the items to show for a filter state, in display order. */
export function applyFilters(items: readonly MediaItem[], state: FilterState, meta: MetaStore): MediaItem[] {
	return applySourceAndQuery(items, state, meta)
		.filter((item) => matchesKind(item, state.kind))
		.sort(COMPARATORS[state.sort]);
}
