import { debounce, Events, TFolder } from "obsidian";
import type { EventRef, Plugin } from "obsidian";
import {
	cleanDescription,
	cleanName,
	cleanTags,
	Collection,
	ItemMeta,
	MediaNexusData,
} from "../data";

const EMPTY_META: Readonly<ItemMeta> = Object.freeze({ tags: [], description: "" });

export interface TagCount {
	tag: string;
	count: number;
}

/**
 * Tags, descriptions and collections. All of it lives in the plugin's data.json;
 * the user's files are never touched. Every change emits "changed" and is saved
 * shortly after, so quick edits are written once.
 */
export class MetaStore extends Events {
	private readonly save: () => void;
	private collectionSets = new Map<string, Set<string>>();

	constructor(
		private readonly plugin: Plugin,
		private readonly data: MediaNexusData,
		persist: () => Promise<void>,
	) {
		super();
		this.save = debounce(() => void persist(), 400, true);
		this.rebuildCollectionSets();
	}

	/** Keeps tags and collections attached to files that are renamed, moved or deleted. */
	start(): void {
		const { vault } = this.plugin.app;
		this.plugin.registerEvent(
			vault.on("rename", (file, oldPath) => this.moveIds(oldPath, file.path, file instanceof TFolder)),
		);
		this.plugin.registerEvent(vault.on("delete", (file) => this.forgetIds(file.path, file instanceof TFolder)));
	}

	override on(name: "changed", callback: () => void): EventRef {
		return super.on(name, callback);
	}

	// ── Tags and descriptions ─────────────────────────────────────────────

	getMeta(id: string): Readonly<ItemMeta> {
		return this.data.metadata[id] ?? EMPTY_META;
	}

	setTags(id: string, tags: readonly string[]): void {
		this.writeMeta(id, { ...this.getMeta(id), tags: cleanTags(tags) });
		this.commit();
	}

	addTags(ids: readonly string[], tags: readonly string[]): void {
		for (const id of ids) {
			const meta = this.getMeta(id);
			this.writeMeta(id, { ...meta, tags: cleanTags([...meta.tags, ...tags]) });
		}
		this.commit();
	}

	setDescription(id: string, description: string): void {
		this.writeMeta(id, { ...this.getMeta(id), description: cleanDescription(description) });
		this.commit();
	}

	/** Every tag in use, most used first. */
	allTags(): TagCount[] {
		const counts = new Map<string, TagCount>();
		for (const meta of Object.values(this.data.metadata)) {
			for (const tag of meta.tags) {
				const key = tag.toLowerCase();
				const entry = counts.get(key);
				if (entry) entry.count++;
				else counts.set(key, { tag, count: 1 });
			}
		}
		return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
	}

	hasTag(id: string, tag: string): boolean {
		const key = tag.toLowerCase();
		return this.getMeta(id).tags.some((t) => t.toLowerCase() === key);
	}

	// ── Collections ───────────────────────────────────────────────────────

	getCollections(): readonly Collection[] {
		return this.data.collections;
	}

	getCollection(id: string): Collection | undefined {
		return this.data.collections.find((c) => c.id === id);
	}

	isInCollection(collectionId: string, itemId: string): boolean {
		return this.collectionSets.get(collectionId)?.has(itemId) ?? false;
	}

	collectionsOf(itemId: string): Collection[] {
		return this.data.collections.filter((c) => this.isInCollection(c.id, itemId));
	}

	createCollection(rawName: string): Collection {
		const collection: Collection = {
			id: crypto.randomUUID(),
			name: cleanName(rawName) || "Untitled",
			items: [],
		};
		this.data.collections.push(collection);
		this.commit();
		return collection;
	}

	renameCollection(id: string, rawName: string): void {
		const collection = this.getCollection(id);
		const name = cleanName(rawName);
		if (!collection || !name) return;
		collection.name = name;
		this.commit();
	}

	deleteCollection(id: string): void {
		this.data.collections = this.data.collections.filter((c) => c.id !== id);
		this.commit();
	}

	addToCollection(id: string, itemIds: readonly string[]): number {
		const collection = this.getCollection(id);
		if (!collection) return 0;
		const set = new Set(collection.items);
		const added = itemIds.filter((itemId) => !set.has(itemId));
		collection.items.push(...added);
		this.commit();
		return added.length;
	}

	removeFromCollection(id: string, itemIds: readonly string[]): void {
		const collection = this.getCollection(id);
		if (!collection) return;
		const remove = new Set(itemIds);
		collection.items = collection.items.filter((itemId) => !remove.has(itemId));
		this.commit();
	}

	// ── Internals ─────────────────────────────────────────────────────────

	/** Stores meta, dropping the entry when it is empty so data.json stays small. */
	private writeMeta(id: string, meta: ItemMeta): void {
		if (meta.tags.length === 0 && !meta.description) delete this.data.metadata[id];
		else this.data.metadata[id] = meta;
	}

	private commit(): void {
		this.rebuildCollectionSets();
		this.trigger("changed");
		this.save();
	}

	private rebuildCollectionSets(): void {
		this.collectionSets = new Map(this.data.collections.map((c) => [c.id, new Set(c.items)]));
	}

	/** Item ids that belong to a file: the file itself, or diagrams inside a note ("mermaid:<path>#n"). */
	private static readonly NOTE_PREFIX = "mermaid:";

	/** The vault path part of an id: "a/b.png" → "a/b.png", "mermaid:a/b.md#2" → "a/b.md". */
	private static pathOf(id: string): { prefix: string; path: string; suffix: string } {
		if (id.startsWith(MetaStore.NOTE_PREFIX)) {
			const hash = id.lastIndexOf("#");
			return {
				prefix: MetaStore.NOTE_PREFIX,
				path: id.slice(MetaStore.NOTE_PREFIX.length, hash),
				suffix: id.slice(hash),
			};
		}
		return { prefix: "", path: id, suffix: "" };
	}

	private matches(id: string, path: string, isFolder: boolean): boolean {
		const target = MetaStore.pathOf(id).path;
		return isFolder ? target.startsWith(`${path}/`) : target === path;
	}

	private moveIds(oldPath: string, newPath: string, isFolder: boolean): void {
		const rename = (id: string): string => {
			if (!this.matches(id, oldPath, isFolder)) return id;
			const { prefix, path, suffix } = MetaStore.pathOf(id);
			return prefix + newPath + path.slice(oldPath.length) + suffix;
		};
		let changed = false;

		for (const id of Object.keys(this.data.metadata)) {
			const next = rename(id);
			const meta = this.data.metadata[id];
			if (next === id || !meta) continue;
			delete this.data.metadata[id];
			this.data.metadata[next] = meta;
			changed = true;
		}
		for (const collection of this.data.collections) {
			const items = collection.items.map(rename);
			if (items.some((id, i) => id !== collection.items[i])) {
				collection.items = items;
				changed = true;
			}
		}
		if (changed) this.commit();
	}

	private forgetIds(path: string, isFolder: boolean): void {
		let changed = false;
		for (const id of Object.keys(this.data.metadata)) {
			if (this.matches(id, path, isFolder)) {
				delete this.data.metadata[id];
				changed = true;
			}
		}
		for (const collection of this.data.collections) {
			const items = collection.items.filter((id) => !this.matches(id, path, isFolder));
			if (items.length !== collection.items.length) {
				collection.items = items;
				changed = true;
			}
		}
		if (changed) this.commit();
	}
}
