import { Events, Plugin, WorkspaceLeaf } from "obsidian";
import type { EventRef } from "obsidian";
import { PLUGIN_ICON, VIEW_TYPE_LIBRARY } from "./constants";
import { MediaNexusData, MediaNexusSettings, normalizeData } from "./data";
import { MediaIndex } from "./index/MediaIndex";
import { NetworkProbe } from "./index/NetworkProbe";
import { MediaNexusSettingTab } from "./settings/SettingTab";
import { MetaStore } from "./store/MetaStore";
import { LibraryView } from "./view/LibraryView";

export default class MediaNexusPlugin extends Plugin {
	data!: MediaNexusData;
	index!: MediaIndex;
	meta!: MetaStore;
	probe!: NetworkProbe;
	private readonly settingsEvents = new Events();

	override async onload(): Promise<void> {
		this.data = normalizeData(await this.loadData());

		this.meta = new MetaStore(this, this.data, () => this.savePluginData());
		this.meta.start();

		this.probe = new NetworkProbe(
			() => this.data.settings.networkDetection,
			this.data.urlTypes,
			() => {
				void this.savePluginData();
				this.index.refreshWeb();
			},
		);

		this.index = new MediaIndex(this);
		this.index.start();

		this.registerView(VIEW_TYPE_LIBRARY, (leaf) => new LibraryView(leaf, this));
		this.addSettingTab(new MediaNexusSettingTab(this.app, this));

		this.addRibbonIcon(PLUGIN_ICON, "Open media library", () => {
			void this.activateLibrary();
		});

		this.addCommand({
			id: "open-library",
			name: "Open media library",
			callback: () => void this.activateLibrary(),
		});
	}

	async savePluginData(): Promise<void> {
		await this.saveData(this.data);
	}

	/**
	 * Changes settings, saves them and tells open views.
	 * `reclassify` re-detects web link types (domain rules, network detection).
	 */
	updateSettings(change: (settings: MediaNexusSettings) => void, options: { reclassify?: boolean } = {}): void {
		change(this.data.settings);
		void this.savePluginData();
		if (options.reclassify) this.index.refreshWeb();
		this.settingsEvents.trigger("changed");
	}

	onSettingsChanged(callback: () => void): EventRef {
		return this.settingsEvents.on("changed", callback);
	}

	/** Focuses the existing library tab, or opens one in the main area. */
	async activateLibrary(): Promise<void> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE_LIBRARY, active: true });
		}
		await workspace.revealLeaf(leaf);
	}
}
