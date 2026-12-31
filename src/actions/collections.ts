import { App, Menu, Notice } from "obsidian";
import type { Collection } from "../data";
import type { MetaStore } from "../store/MetaStore";
import { confirmAction, promptText } from "../ui/modals";

/**
 * User-facing collection and tag actions, shared by the sidebar, the details panel,
 * the right-click menu and the bulk-selection bar.
 */

export async function createCollection(app: App, store: MetaStore, itemIds: readonly string[] = []): Promise<Collection | null> {
	const name = await promptText(app, {
		title: "New collection",
		placeholder: "Collection name",
		cta: "Create",
	});
	if (name === null) return null;
	const collection = store.createCollection(name);
	if (itemIds.length > 0) {
		store.addToCollection(collection.id, itemIds);
		new Notice(`Added ${itemIds.length} to “${collection.name}”`);
	}
	return collection;
}

export async function renameCollection(app: App, store: MetaStore, collection: Collection): Promise<void> {
	const name = await promptText(app, {
		title: "Rename collection",
		value: collection.name,
		cta: "Rename",
	});
	if (name !== null) store.renameCollection(collection.id, name);
}

export async function deleteCollection(app: App, store: MetaStore, collection: Collection): Promise<boolean> {
	const ok = await confirmAction(app, {
		title: "Delete collection",
		message: `Delete “${collection.name}”? The files in it are not deleted or changed.`,
		cta: "Delete",
		warning: true,
	});
	if (ok) store.deleteCollection(collection.id);
	return ok;
}

/** Adds "add to <collection>" entries, plus "New collection…", to a menu. */
export function addCollectionItems(menu: Menu, app: App, store: MetaStore, itemIds: readonly string[]): void {
	for (const collection of store.getCollections()) {
		const all = itemIds.every((id) => store.isInCollection(collection.id, id));
		menu.addItem((mi) =>
			mi
				.setTitle(collection.name)
				.setIcon(all ? "check" : "folder-plus")
				.setDisabled(all)
				.onClick(() => {
					const added = store.addToCollection(collection.id, itemIds);
					new Notice(`Added ${added} to “${collection.name}”`);
				}),
		);
	}
	menu.addItem((mi) =>
		mi
			.setTitle("New collection…")
			.setIcon("plus")
			.onClick(() => void createCollection(app, store, itemIds)),
	);
}

export async function addTagsTo(app: App, store: MetaStore, itemIds: readonly string[]): Promise<void> {
	const text = await promptText(app, {
		title: itemIds.length === 1 ? "Add tags" : `Add tags to ${itemIds.length} items`,
		placeholder: "travel, wallpapers, reference",
		hint: "Separate tags with commas.",
		cta: "Add",
	});
	if (text === null) return;
	store.addTags(itemIds, text.split(","));
}
