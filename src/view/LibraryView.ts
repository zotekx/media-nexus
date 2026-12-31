import { debounce, ItemView, Menu, Notice, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { addCollectionItems, addTagsTo } from "../actions/collections";
import { renameLocalItem } from "../actions/rename";
import { CSS_PREFIX, PLUGIN_ICON, VIEW_TYPE_LIBRARY } from "../constants";
import { CARD_SIZE_MAX, CARD_SIZE_MIN, SortMode } from "../data";
import { DIAGRAM_KINDS, kindDef, MEDIA_KINDS } from "../media/kinds";
import type { LocalMediaItem, MediaItem } from "../media/types";
import type MediaNexusPlugin from "../main";
import { CardHandlers, createCard } from "./cards";
import { DetailsPanel } from "./DetailsPanel";
import { Lightbox } from "./Lightbox";
import { Sidebar } from "./Sidebar";
import {
	applyFilters,
	applySourceAndQuery,
	FilterState,
	KindFilter,
	matchesKind,
	SORT_LABELS,
	SOURCE_LABELS,
	SourceFilter,
	USAGE_LABELS,
	UsageFilter,
} from "./filter";
import { VirtualGrid } from "./VirtualGrid";

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;

/** Below this view width (phones, thin panes) the layout switches to its compact form. */
const NARROW_WIDTH = 640;
/** Cards are at most this wide when narrow, so phones get two columns. */
const NARROW_CARD_SIZE = 150;

const GRID_GAP = 18;
const THUMB_RATIO = 0.74;
/** Height of the text area under a thumbnail, by which lines are shown. */
function infoHeight(showNames: boolean, showDetails: boolean): number {
	if (showNames && showDetails) return 58;
	return showNames || showDetails ? 40 : 0;
}

interface TabDef {
	id: KindFilter;
	label: string;
	icon: string;
}

const TABS: TabDef[] = [
	{ id: "all", label: "All media", icon: "layout-grid" },
	...MEDIA_KINDS.filter((kind) => kind.group === "media").map((kind) => ({
		id: kind.id,
		label: kind.label,
		icon: kind.icon,
	})),
	{ id: "diagrams", label: "Diagrams", icon: "workflow" },
];

/** Filters shown under the tabs while the Diagrams tab is open. */
const DIAGRAM_FILTERS: TabDef[] = [
	{ id: "diagrams", label: "All diagrams", icon: "workflow" },
	...DIAGRAM_KINDS.map((kind) => ({ id: kind.id, label: kind.label, icon: kind.icon })),
];

const isDiagramFilter = (kind: KindFilter): boolean =>
	kind === "diagrams" || (kind !== "all" && kindDef(kind).group === "diagram");

/**
 * The media library: a scrolling main column (header, tabs, toolbar, grid) and a details
 * panel for the selected item. The chrome is built once; index or filter changes only
 * refresh counts and hand a new item list to the grid.
 */
export class LibraryView extends ItemView {
	private state!: FilterState;
	private grid: VirtualGrid<MediaItem> | null = null;
	private details!: DetailsPanel;
	private sidebar!: Sidebar;
	private sidebarEl!: HTMLElement;
	private mainEl!: HTMLElement;
	private eyebrowEl!: HTMLElement;
	private titleEl!: HTMLElement;
	private tagSelect!: HTMLSelectElement;
	private bulkEl!: HTMLElement;
	private gridEl!: HTMLElement;
	private countEl!: HTMLElement;
	private sectionTitleEl!: HTMLElement;
	private emptyEl!: HTMLElement;
	private readonly tabEls = new Map<KindFilter, { el: HTMLElement; count: HTMLElement }>();
	private readonly subTabEls = new Map<KindFilter, { el: HTMLElement; count: HTMLElement }>();
	private subTabsEl!: HTMLElement;
	private selectedId: string | null = null;
	/** Items currently shown, in display order; the viewer walks through this list. */
	private visible: MediaItem[] = [];
	/** Multi-selection (checkboxes), by item id. */
	private readonly checked = new Set<string>();
	/** Last checkbox clicked, for shift-click ranges. */
	private lastCheckedId: string | null = null;
	/** Compact layout: sidebar becomes a drawer, filters move into a menu. */
	private narrow = false;
	/** Drawer state when narrow; not saved, it always starts closed. */
	private drawerOpen = false;
	private backdropEl!: HTMLElement;
	private readonly selects = new Map<string, HTMLSelectElement>();
	/** File being renamed: its id changes mid-way, so the selection follows the file object. */
	private renamingFile: TFile | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: MediaNexusPlugin) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_LIBRARY;
	}

	override getDisplayText(): string {
		return "Media Nexus";
	}

	override getIcon(): string {
		return PLUGIN_ICON;
	}

	override async onOpen(): Promise<void> {
		this.state = {
			kind: "all",
			source: "all",
			usage: "all",
			collection: null,
			tag: null,
			query: "",
			sort: this.plugin.data.settings.sort,
		};
		this.build();

		this.registerEvent(this.plugin.index.on("changed", () => this.refresh()));
		this.registerEvent(
			this.plugin.onSettingsChanged(() => {
				const { showNames, showDetails } = this.plugin.data.settings;
				this.grid?.setOptions({ infoHeight: infoHeight(showNames, showDetails) });
				this.refresh();
				this.grid?.redraw();
			}),
		);
		this.registerEvent(
			this.plugin.meta.on("changed", () => {
				// A deleted collection can no longer be the active filter.
				if (this.state.collection && !this.plugin.meta.getCollection(this.state.collection)) {
					this.state.collection = null;
				}
				this.refresh();
				this.grid?.redraw();
				this.details.refreshMeta();
			}),
		);

		let frame = 0;
		this.registerDomEvent(this.mainEl, "scroll", () => {
			if (frame) return;
			frame = window.requestAnimationFrame(() => {
				frame = 0;
				this.grid?.update();
			});
		});
		this.registerDomEvent(this.contentEl, "keydown", (evt) => {
			if (evt.key !== "Escape") return;
			if (this.checked.size > 0) this.clearChecked();
			else if (this.selectedId) this.select(null);
		});

		// Relayout only when the width really changes, at most once per frame. Reacting to every
		// resize notification let the scrollbar appearing/disappearing feed back into the layout.
		let lastWidth = -1;
		let layoutFrame = 0;
		const observer = new ResizeObserver((entries) => {
			const width = Math.round(entries[entries.length - 1]?.contentRect.width ?? 0);
			if (width === lastWidth || layoutFrame) return;
			layoutFrame = window.requestAnimationFrame(() => {
				layoutFrame = 0;
				lastWidth = width;
				this.grid?.layout();
			});
		});
		this.register(() => window.cancelAnimationFrame(layoutFrame));
		observer.observe(this.mainEl);
		this.register(() => observer.disconnect());

		const viewObserver = new ResizeObserver((entries) => {
			const width = entries[entries.length - 1]?.contentRect.width ?? 0;
			if (width > 0) this.setNarrow(width < NARROW_WIDTH);
		});
		viewObserver.observe(this.contentEl);
		this.register(() => viewObserver.disconnect());

		this.refresh();
	}

	override async onClose(): Promise<void> {
		this.grid?.clear();
		this.grid = null;
		this.contentEl.empty();
	}

	// ── Building ──────────────────────────────────────────────────────────

	private build(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass(cls("view"));

		this.backdropEl = root.createDiv({ cls: cls("backdrop") });
		this.backdropEl.hide();
		this.backdropEl.addEventListener("click", () => this.setDrawer(false));
		this.sidebarEl = root.createDiv({ cls: cls("sidebar") });
		this.sidebar = new Sidebar(this.app, this.sidebarEl, this.plugin.meta, {
			onSelectCollection: (id) => {
				this.state.collection = id;
				if (this.narrow) this.setDrawer(false);
				this.clearChecked();
				this.refresh();
				this.mainEl.scrollTop = 0;
			},
		});
		this.applySidebarVisibility();

		this.mainEl = root.createDiv({ cls: cls("main") });
		this.buildHeader(this.mainEl);
		this.buildTabs(this.mainEl);
		this.buildToolbar(this.mainEl);
		this.buildSectionRow(this.mainEl);
		this.bulkEl = this.mainEl.createDiv({ cls: cls("bulk") });
		this.bulkEl.hide();
		this.emptyEl = this.mainEl.createDiv({ cls: cls("empty") });
		this.gridEl = this.mainEl.createDiv({ cls: cls("grid") });

		this.details = new DetailsPanel(this.app, root.createDiv({ cls: cls("details") }), this.plugin.meta, {
			onClose: () => this.select(null),
			onOpenItem: (item) => void this.openItem(item),
			onView: (item) => this.view(item),
			onRename: (item, name) => this.rename(item, name),
		});

		const handlers: CardHandlers = {
			// While a multi-selection is active, a click or tap adds/removes instead of opening details.
			// This is what makes selection usable on touch screens, which have no hover checkbox.
			onSelect: (item) => (this.checked.size > 0 ? this.toggleCheck(item, false) : this.select(item)),
			onView: (item) => this.view(item),
			isSelected: (item) => item.id === this.selectedId,
			onContextMenu: (item, evt) => this.showMenu(item, evt),
			isChecked: (item) => this.checked.has(item.id),
			onToggleCheck: (item, range) => this.toggleCheck(item, range),
			getTags: (item) => this.plugin.meta.getMeta(item.id).tags,
			options: () => this.plugin.data.settings,
		};
		this.grid = new VirtualGrid<MediaItem>(
			this.mainEl,
			this.gridEl,
			(item) => createCard(this.app, item, handlers),
			{
				minCardWidth: this.plugin.data.settings.cardSize,
				gap: GRID_GAP,
				thumbRatio: THUMB_RATIO,
				infoHeight: infoHeight(this.plugin.data.settings.showNames, this.plugin.data.settings.showDetails),
			},
		);
	}

	private buildHeader(parent: HTMLElement): void {
		const header = parent.createDiv({ cls: cls("header") });
		const toggle = header.createEl("button", {
			cls: ["clickable-icon", cls("sidebar-toggle")],
			attr: { "aria-label": "Toggle sidebar" },
		});
		setIcon(toggle, "panel-left");
		toggle.addEventListener("click", () => {
			if (this.narrow) {
				this.setDrawer(!this.drawerOpen);
				return;
			}
			this.plugin.data.settings.sidebarOpen = !this.plugin.data.settings.sidebarOpen;
			void this.plugin.savePluginData();
			this.applySidebarVisibility();
			this.grid?.layout();
		});
		const titles = header.createDiv({ cls: cls("titles") });
		this.eyebrowEl = titles.createDiv({ cls: cls("eyebrow") });
		this.titleEl = titles.createEl("h1", { cls: cls("title") });
		this.countEl = header.createDiv({ cls: cls("count") });
	}

	private buildTabs(parent: HTMLElement): void {
		const tabs = parent.createDiv({ cls: cls("tabs"), attr: { role: "tablist" } });
		for (const tab of TABS) {
			const el = tabs.createEl("button", { cls: cls("tab"), attr: { role: "tab" } });
			setIcon(el.createSpan({ cls: cls("tab-icon") }), tab.icon);
			el.createSpan({ text: tab.label });
			const count = el.createSpan({ cls: cls("tab-count") });
			el.addEventListener("click", () => {
				this.state.kind = tab.id;
				this.refresh();
			});
			this.tabEls.set(tab.id, { el, count });
		}

		this.subTabsEl = parent.createDiv({ cls: cls("subtabs") });
		for (const filter of DIAGRAM_FILTERS) {
			const el = this.subTabsEl.createEl("button", { cls: cls("subtab") });
			setIcon(el.createSpan({ cls: cls("subtab-icon") }), filter.icon);
			el.createSpan({ text: filter.label });
			const count = el.createSpan({ cls: cls("tab-count") });
			el.addEventListener("click", () => {
				this.state.kind = filter.id;
				this.refresh();
			});
			this.subTabEls.set(filter.id, { el, count });
		}
	}

	private buildToolbar(parent: HTMLElement): void {
		const toolbar = parent.createDiv({ cls: cls("toolbar") });

		const search = toolbar.createDiv({ cls: cls("search") });
		setIcon(search.createSpan({ cls: cls("search-icon") }), "search");
		const input = search.createEl("input", {
			type: "search",
			attr: { placeholder: "Search names, tags, descriptions…", "aria-label": "Search media" },
		});
		const onSearch = debounce(() => {
			this.state.query = input.value;
			this.refresh();
		}, 120, true);
		input.addEventListener("input", onSearch);

		// Compact layouts hide the dropdowns and the size slider; this button opens them as a menu.
		const filters = toolbar.createEl("button", {
			cls: ["clickable-icon", cls("filters-button")],
			attr: { "aria-label": "Filters and sorting" },
		});
		setIcon(filters, "sliders-horizontal");
		filters.addEventListener("click", (evt) => this.showFiltersMenu(evt));

		this.tagSelect = toolbar.createEl("select", { cls: ["dropdown", cls("select")], attr: { "aria-label": "Tag" } });
		this.tagSelect.addEventListener("change", () => {
			this.state.tag = this.tagSelect.value || null;
			this.refresh();
		});

		this.addSelect(toolbar, "Source", SOURCE_LABELS, this.state.source, (value) => {
			this.state.source = value as SourceFilter;
		});
		this.addSelect(toolbar, "Usage", USAGE_LABELS, this.state.usage, (value) => {
			this.state.usage = value as UsageFilter;
		});
		this.addSelect(toolbar, "Sort", SORT_LABELS, this.state.sort, (value) => {
			this.state.sort = value as SortMode;
			this.plugin.data.settings.sort = this.state.sort;
			void this.plugin.savePluginData();
		});

		const size = toolbar.createEl("input", {
			cls: cls("size"),
			type: "range",
			attr: {
				min: String(CARD_SIZE_MIN),
				max: String(CARD_SIZE_MAX),
				step: "10",
				"aria-label": "Card size",
			},
		});
		size.value = String(this.plugin.data.settings.cardSize);
		size.addEventListener("input", () => {
			this.plugin.data.settings.cardSize = Number(size.value);
			this.grid?.setOptions({ minCardWidth: this.cardWidth() });
		});
		size.addEventListener("change", () => {
			this.plugin.data.settings.cardSize = Number(size.value);
			void this.plugin.savePluginData();
		});
	}

	private addSelect(
		parent: HTMLElement,
		label: string,
		options: Record<string, string>,
		value: string,
		onChange: (value: string) => void,
	): void {
		const select = parent.createEl("select", { cls: ["dropdown", cls("select")], attr: { "aria-label": label } });
		for (const [optionValue, text] of Object.entries(options)) {
			select.createEl("option", { value: optionValue, text });
		}
		select.value = value;
		select.addEventListener("change", () => {
			onChange(select.value);
			this.refresh();
		});
		this.selects.set(label, select);
	}

	private buildSectionRow(parent: HTMLElement): void {
		const row = parent.createDiv({ cls: cls("section-row") });
		this.sectionTitleEl = row.createDiv({ cls: cls("section-title") });
		const actions = row.createDiv({ cls: cls("section-actions") });
		const clear = actions.createEl("button", { cls: cls("link-button"), text: "Clear filters" });
		clear.addEventListener("click", () => this.clearFilters());
		const selectAll = actions.createEl("button", { cls: cls("link-button"), text: "Select all" });
		selectAll.addEventListener("click", () => {
			for (const item of this.visible) this.checked.add(item.id);
			this.afterCheckChange();
		});
	}

	private clearFilters(): void {
		this.state.kind = "all";
		this.state.source = "all";
		this.state.usage = "all";
		this.state.tag = null;
		this.state.query = "";
		for (const select of Array.from(this.mainEl.querySelectorAll<HTMLSelectElement>(`select.${cls("select")}`))) {
			if (select.getAttr("aria-label") !== "Sort") select.selectedIndex = 0;
		}
		const search = this.mainEl.querySelector<HTMLInputElement>(`.${cls("search")} input`);
		if (search) search.value = "";
		this.refresh();
	}

	private applySidebarVisibility(): void {
		const open = this.narrow ? this.drawerOpen : this.plugin.data.settings.sidebarOpen;
		this.sidebarEl.toggle(open);
		this.backdropEl.toggle(this.narrow && open);
		this.contentEl.toggleClass("has-sidebar", open && !this.narrow);
	}

	private setDrawer(open: boolean): void {
		this.drawerOpen = open;
		this.applySidebarVisibility();
	}

	private setNarrow(narrow: boolean): void {
		if (narrow === this.narrow) return;
		this.narrow = narrow;
		this.drawerOpen = false;
		this.contentEl.toggleClass("is-narrow", narrow);
		this.applySidebarVisibility();
		this.grid?.setOptions({ minCardWidth: this.cardWidth() });
	}

	/** The card size slider's value, capped on narrow layouts. */
	private cardWidth(): number {
		const size = this.plugin.data.settings.cardSize;
		return this.narrow ? Math.min(size, NARROW_CARD_SIZE) : size;
	}

	/** Compact replacement for the toolbar dropdowns: tag, source, usage and sort in one menu. */
	private showFiltersMenu(evt: MouseEvent): void {
		const menu = new Menu();
		const section = <T extends string>(
			title: string,
			options: Record<T, string>,
			current: T,
			apply: (value: T) => void,
		): void => {
			menu.addItem((mi) => mi.setTitle(title).setIsLabel(true));
			for (const [value, label] of Object.entries(options) as [T, string][]) {
				menu.addItem((mi) =>
					mi
						.setTitle(label)
						.setChecked(value === current)
						.onClick(() => {
							apply(value);
							this.syncToolbar();
							this.refresh();
						}),
				);
			}
			menu.addSeparator();
		};

		const tags = this.plugin.meta.allTags();
		if (tags.length > 0) {
			const tagOptions: Record<string, string> = { "": "All tags" };
			for (const { tag, count } of tags) tagOptions[tag] = `#${tag} (${count})`;
			section("Tag", tagOptions, this.state.tag ?? "", (value) => (this.state.tag = value || null));
		}
		section("Source", SOURCE_LABELS, this.state.source, (value) => (this.state.source = value));
		section("Usage", USAGE_LABELS, this.state.usage, (value) => (this.state.usage = value));
		section("Sort", SORT_LABELS, this.state.sort, (value) => {
			this.state.sort = value;
			this.plugin.data.settings.sort = value;
			void this.plugin.savePluginData();
		});
		menu.showAtMouseEvent(evt);
	}

	/** Keeps the (possibly hidden) dropdowns in step with filters changed from the menu. */
	private syncToolbar(): void {
		const source = this.selects.get("Source");
		if (source) source.value = this.state.source;
		const usage = this.selects.get("Usage");
		if (usage) usage.value = this.state.usage;
		const sort = this.selects.get("Sort");
		if (sort) sort.value = this.state.sort;
	}

	// ── Multi-selection ───────────────────────────────────────────────────

	private toggleCheck(item: MediaItem, range: boolean): void {
		const from = this.lastCheckedId ? this.visible.findIndex((i) => i.id === this.lastCheckedId) : -1;
		const to = this.visible.findIndex((i) => i.id === item.id);
		if (range && from >= 0 && to >= 0) {
			const [start, end] = from < to ? [from, to] : [to, from];
			for (const it of this.visible.slice(start, end + 1)) this.checked.add(it.id);
		} else if (this.checked.has(item.id)) {
			this.checked.delete(item.id);
		} else {
			this.checked.add(item.id);
		}
		this.lastCheckedId = item.id;
		this.afterCheckChange();
	}

	private clearChecked(): void {
		if (this.checked.size === 0) return;
		this.checked.clear();
		this.lastCheckedId = null;
		this.afterCheckChange();
	}

	private afterCheckChange(): void {
		this.gridEl.toggleClass("is-selecting", this.checked.size > 0);
		this.grid?.redraw();
		this.renderBulkBar();
	}

	private renderBulkBar(): void {
		const bar = this.bulkEl;
		bar.empty();
		bar.toggle(this.checked.size > 0);
		if (this.checked.size === 0) return;

		const ids = Array.from(this.checked);
		bar.createDiv({ cls: cls("bulk-count"), text: `${ids.length} selected` });
		const actions = bar.createDiv({ cls: cls("bulk-actions") });
		const button = (icon: string, text: string, onClick: (evt: MouseEvent) => void, cta = false): void => {
			const el = actions.createEl("button", { cls: cta ? "mod-cta" : "" });
			setIcon(el.createSpan({ cls: cls("bulk-icon") }), icon);
			el.createSpan({ text });
			el.addEventListener("click", onClick);
		};

		button(
			"folder-plus",
			"Add to collection",
			(evt) => {
				const menu = new Menu();
				addCollectionItems(menu, this.app, this.plugin.meta, ids);
				menu.showAtMouseEvent(evt);
			},
			true,
		);
		button("tag", "Add tags", () => void addTagsTo(this.app, this.plugin.meta, ids));
		const collection = this.state.collection ? this.plugin.meta.getCollection(this.state.collection) : undefined;
		if (collection) {
			button("folder-minus", "Remove from collection", () => {
				this.plugin.meta.removeFromCollection(collection.id, ids);
				this.clearChecked();
			});
		}
		button("x", "Clear selection", () => this.clearChecked());
	}

	// ── Selection ─────────────────────────────────────────────────────────

	private select(item: MediaItem | null): void {
		this.selectedId = item?.id ?? null;
		for (const card of Array.from(this.gridEl.querySelectorAll<HTMLElement>(`.${cls("card")}`))) {
			card.toggleClass("is-selected", card.dataset.id === this.selectedId);
		}
		if (item) this.details.show(item);
		else this.details.hide();
		this.contentEl.toggleClass("has-details", item !== null);
		// The details panel takes width from the grid.
		this.grid?.layout();
	}

	// ── Actions ───────────────────────────────────────────────────────────

	private async rename(item: LocalMediaItem, name: string): Promise<string | null> {
		this.renamingFile = item.file;
		try {
			const result = await renameLocalItem(this.app, item, name);
			if (!result.ok) return result.error;
			this.selectedId = result.newPath;
			this.refresh();
			return null;
		} finally {
			this.renamingFile = null;
		}
	}

	/** Opens the full-screen viewer on an item, walking through the visible list. */
	private view(item: MediaItem): void {
		const list = this.visible.some((i) => i.id === item.id) ? this.visible : [item];
		const start = list.findIndex((i) => i.id === item.id);
		new Lightbox(this.app, list, start, {
			onOpenItem: (it) => void this.openItem(it),
			// Keep the details panel on the item being viewed, if it is open.
			onNavigate: (it) => {
				if (this.selectedId) this.select(it);
			},
		}).open();
	}

	private showMenu(item: MediaItem, evt: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((mi) => mi.setTitle("View").setIcon("maximize-2").onClick(() => this.view(item)));
		menu.addItem((mi) =>
			mi
				.setTitle(item.source === "local" ? "Open file" : "Open link")
				.setIcon(item.source === "local" ? "file" : "external-link")
				.onClick(() => void this.openItem(item)),
		);
		menu.addItem((mi) => mi.setTitle("Show details").setIcon("panel-right").onClick(() => this.select(item)));
		if (!this.checked.has(item.id)) {
			// On touch screens a long press opens this menu; it is the way into selection mode.
			menu.addItem((mi) =>
				mi
					.setTitle("Select")
					.setIcon("check-square")
					.onClick(() => this.toggleCheck(item, false)),
			);
		}
		if (item.source === "local") {
			menu.addItem((mi) =>
				mi
					.setTitle("Rename…")
					.setIcon("pencil")
					.onClick(() => {
						this.select(item);
						this.details.startRename(item);
					}),
			);
		}
		menu.addSeparator();
		// With a multi-selection that includes this item, collection and tag actions apply to all of it.
		const ids = this.checked.has(item.id) ? Array.from(this.checked) : [item.id];
		const suffix = ids.length > 1 ? ` (${ids.length})` : "";
		menu.addItem((mi) =>
			mi
				.setTitle(`Add to collection…${suffix}`)
				.setIcon("folder-plus")
				.onClick(() => {
					const sub = new Menu();
					addCollectionItems(sub, this.app, this.plugin.meta, ids);
					sub.showAtMouseEvent(evt);
				}),
		);
		menu.addItem((mi) =>
			mi
				.setTitle(`Add tags…${suffix}`)
				.setIcon("tag")
				.onClick(() => void addTagsTo(this.app, this.plugin.meta, ids)),
		);
		const current = this.state.collection ? this.plugin.meta.getCollection(this.state.collection) : undefined;
		if (current) {
			menu.addItem((mi) =>
				mi
					.setTitle(`Remove from “${current.name}”${suffix}`)
					.setIcon("folder-minus")
					.onClick(() => this.plugin.meta.removeFromCollection(current.id, ids)),
			);
		}
		menu.addSeparator();
		menu.addItem((mi) =>
			mi
				.setTitle(item.source === "local" ? "Copy embed link" : item.source === "web" ? "Copy URL" : "Copy Mermaid code")
				.setIcon("copy")
				.onClick(() => void this.copyLink(item)),
		);
		menu.showAtMouseEvent(evt);
	}

	private async copyLink(item: MediaItem): Promise<void> {
		const text =
			item.source === "local"
				? `!${this.app.fileManager.generateMarkdownLink(item.file, "")}`
				: item.source === "web"
					? item.url
					: "```mermaid\n" + item.code + "\n```";
		await navigator.clipboard.writeText(text);
		new Notice("Copied to clipboard");
	}

	// ── Refreshing ────────────────────────────────────────────────────────

	private refresh(): void {
		const { index } = this.plugin;
		if (!index.isReady()) {
			this.countEl.setText("Indexing…");
			return;
		}

		const { meta } = this.plugin;
		const { showDiagrams } = this.plugin.data.settings;
		// With diagrams turned off they are left out everywhere, and their tab is hidden.
		const all = showDiagrams
			? index.getItems()
			: index.getItems().filter((item) => kindDef(item.kind).group !== "diagram");
		if (!showDiagrams && isDiagramFilter(this.state.kind)) this.state.kind = "all";
		this.tabEls.get("diagrams")?.el.toggle(showDiagrams);
		const visible = applyFilters(all, this.state, meta);
		this.visible = visible;
		// Tab counters follow the other filters and the search, so they match what a click shows.
		const candidates = applySourceAndQuery(all, this.state, meta);

		const collection = this.state.collection ? meta.getCollection(this.state.collection) : undefined;
		this.eyebrowEl.setText(collection ? "Collection" : "Everything your vault shows");
		this.titleEl.setText(collection ? collection.name : "Media library");
		this.sidebar.render(this.state.collection, all.length);
		this.renderTagOptions();

		// Drop checked items that no longer exist (deleted file, removed link).
		const ids = new Set(all.map((item) => item.id));
		let pruned = false;
		for (const id of this.checked) {
			if (!ids.has(id)) pruned = this.checked.delete(id) || pruned;
		}
		if (pruned) this.renderBulkBar();

		this.countEl.setText(`${visible.length} / ${all.length} items`);
		const inDiagrams = isDiagramFilter(this.state.kind);
		for (const [id, { el, count }] of this.tabEls) {
			const active = id === this.state.kind || (id === "diagrams" && inDiagrams);
			el.toggleClass("is-active", active);
			el.setAttr("aria-selected", String(active));
			count.setText(String(candidates.filter((i) => matchesKind(i, id)).length));
		}
		this.subTabsEl.toggle(inDiagrams);
		for (const [id, { el, count }] of this.subTabEls) {
			el.toggleClass("is-active", id === this.state.kind);
			count.setText(String(candidates.filter((i) => matchesKind(i, id)).length));
		}
		this.sectionTitleEl.setText(
			[...TABS, ...DIAGRAM_FILTERS].find((t) => t.id === this.state.kind)?.label ?? "",
		);

		this.renderEmptyState(all.length, visible.length);
		this.grid?.setItems(visible);

		// Keep the details panel in sync with the index (renamed, edited or deleted item).
		if (this.selectedId) {
			const renaming = this.renamingFile;
			const current =
				all.find((item) => item.id === this.selectedId) ??
				(renaming ? all.find((item) => item.source === "local" && item.file === renaming) : undefined);
			if (current) {
				this.selectedId = current.id;
				this.details.show(current);
			} else {
				this.select(null);
			}
		}
	}

	/** Rebuilds the tag dropdown from the tags in use, keeping the current choice. */
	private renderTagOptions(): void {
		const select = this.tagSelect;
		const tags = this.plugin.meta.allTags();
		if (this.state.tag && !tags.some((t) => t.tag.toLowerCase() === this.state.tag?.toLowerCase())) {
			this.state.tag = null;
		}
		select.empty();
		select.createEl("option", { value: "", text: "All tags" });
		for (const { tag, count } of tags) select.createEl("option", { value: tag, text: `#${tag} (${count})` });
		const current = this.state.tag?.toLowerCase();
		const match = tags.find((t) => t.tag.toLowerCase() === current);
		select.value = match ? match.tag : "";
		select.disabled = tags.length === 0;
	}

	private renderEmptyState(total: number, visible: number): void {
		this.emptyEl.empty();
		this.emptyEl.toggle(visible === 0);
		if (visible > 0) return;
		const [title, text] =
			total === 0
				? ["No media in this vault yet", "Images, GIFs, videos, audio and PDFs you add will show up here."]
				: this.state.collection && visible === 0 && this.plugin.meta.getCollection(this.state.collection)?.items.length === 0
					? ["This collection is empty", "Select media with the checkboxes, or right-click a card, to add it here."]
					: ["Nothing matches", "Try another tab, filter or search."];
		this.emptyEl.createDiv({ cls: cls("empty-title"), text: title });
		this.emptyEl.createDiv({ cls: cls("empty-text"), text });
	}

	private async openItem(item: MediaItem): Promise<void> {
		if (item.source === "local") {
			await this.app.workspace.getLeaf("tab").openFile(item.file);
		} else if (item.source === "note") {
			// Open the note scrolled to the diagram's code block.
			await this.app.workspace.getLeaf("tab").openFile(item.note, { eState: { line: item.line } });
		} else {
			// Only http(s) URLs reach the index, so this never opens another scheme.
			window.open(item.url, "_blank", "noopener");
		}
	}
}
