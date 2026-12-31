import { App, Menu, setIcon } from "obsidian";
import { createCollection, deleteCollection, renameCollection } from "../actions/collections";
import { CSS_PREFIX } from "../constants";
import type { MetaStore } from "../store/MetaStore";

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;

export interface SidebarHandlers {
	/** null shows the whole library. */
	onSelectCollection: (id: string | null) => void;
}

/** Left column: the whole library and the user's collections. */
export class Sidebar {
	constructor(
		private readonly app: App,
		private readonly el: HTMLElement,
		private readonly store: MetaStore,
		private readonly handlers: SidebarHandlers,
	) {}

	render(activeCollection: string | null, totalCount: number): void {
		const el = this.el;
		el.empty();

		this.section(el, "Library");
		this.row(el, {
			icon: "library",
			label: "All media",
			count: totalCount,
			active: activeCollection === null,
			onClick: () => this.handlers.onSelectCollection(null),
		});

		const heading = this.section(el, "Collections");
		const add = heading.createEl("button", {
			cls: ["clickable-icon", cls("side-add")],
			attr: { "aria-label": "New collection" },
		});
		setIcon(add, "plus");
		add.addEventListener("click", () => {
			void createCollection(this.app, this.store).then((c) => {
				if (c) this.handlers.onSelectCollection(c.id);
			});
		});

		const collections = this.store.getCollections();
		if (collections.length === 0) {
			el.createDiv({
				cls: cls("side-empty"),
				text: "Group media into collections. Your files are not moved or changed.",
			});
			return;
		}
		for (const collection of collections) {
			this.row(el, {
				icon: "folder-heart",
				label: collection.name,
				count: collection.items.length,
				active: activeCollection === collection.id,
				onClick: () => this.handlers.onSelectCollection(collection.id),
				onMenu: (evt) => {
					const menu = new Menu();
					menu.addItem((mi) =>
						mi
							.setTitle("Rename…")
							.setIcon("pencil")
							.onClick(() => void renameCollection(this.app, this.store, collection)),
					);
					menu.addItem((mi) =>
						mi
							.setTitle("Delete collection")
							.setIcon("trash-2")
							.setWarning(true)
							.onClick(() => {
								void deleteCollection(this.app, this.store, collection).then((deleted) => {
									if (deleted && activeCollection === collection.id) this.handlers.onSelectCollection(null);
								});
							}),
					);
					menu.showAtMouseEvent(evt);
				},
			});
		}
	}

	private section(parent: HTMLElement, label: string): HTMLElement {
		const heading = parent.createDiv({ cls: cls("side-heading") });
		heading.createSpan({ text: label });
		return heading;
	}

	private row(
		parent: HTMLElement,
		row: {
			icon: string;
			label: string;
			count: number;
			active: boolean;
			onClick: () => void;
			onMenu?: (evt: MouseEvent) => void;
		},
	): void {
		const el = parent.createEl("button", { cls: cls("side-row"), attr: { title: row.label } });
		el.toggleClass("is-active", row.active);
		setIcon(el.createSpan({ cls: cls("side-icon") }), row.icon);
		el.createSpan({ cls: cls("side-label"), text: row.label });
		el.createSpan({ cls: cls("side-count"), text: String(row.count) });
		el.addEventListener("click", row.onClick);
		if (row.onMenu) {
			const onMenu = row.onMenu;
			el.addEventListener("contextmenu", (evt) => {
				evt.preventDefault();
				onMenu(evt);
			});
		}
	}
}
