import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type { SettingDefinitionItem } from "obsidian";
import { MediaNexusSettings, normalizeHost } from "../data";
import { MEDIA_KINDS, MediaKind } from "../media/kinds";
import type MediaNexusPlugin from "../main";

/** One row of the settings tab: its text, and how to add its controls. */
interface Row {
	name: string;
	desc?: string;
	render: (setting: Setting) => void;
}

interface Section {
	heading: string;
	rows: Row[];
}

type ToggleKey = {
	[K in keyof MediaNexusSettings]: MediaNexusSettings[K] extends boolean ? K : never;
}[keyof MediaNexusSettings];

/** Declarative settings (Obsidian 1.13+), so they also show up in the settings search. */
export class MediaNexusSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: MediaNexusPlugin) {
		super(app, plugin);
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		return this.sections().map((section) => ({
			type: "group",
			heading: section.heading,
			items: section.rows.map((row) => ({ name: row.name, desc: row.desc, render: row.render })),
		}));
	}

	/** Redraws after a change that adds or removes rows. */
	private refresh(): void {
		this.update();
	}

	private sections(): Section[] {
		return [
			{
				heading: "Cards",
				rows: [
					this.toggle("Show file names", "Name under each thumbnail.", "showNames"),
					this.toggle("Show details", "Tags, size, folder or site under the name.", "showDetails"),
					this.toggle("Show usage counter", "How many notes use each item, on the thumbnail.", "showUsage"),
					this.toggle(
						"Video thumbnails",
						"Show the first frame of videos. Turn off on slow devices or very large videos.",
						"videoThumbnails",
					),
				],
			},
			{
				heading: "Diagrams",
				rows: [
					this.toggle(
						"Show diagrams",
						"Include Canvas, Excalidraw and Mermaid diagrams in the library. " +
							"When off, the Diagrams tab is hidden and they are left out of All media.",
						"showDiagrams",
					),
					this.toggle(
						"Draw diagram previews",
						"Draw a thumbnail of each diagram in the grid. Excalidraw drawings are the heaviest to draw; " +
							"turn this off on slow devices to show an icon instead. Diagrams are still drawn when opened.",
						"diagramPreviews",
					),
				],
			},
			{
				heading: "Web links",
				rows: [
					this.toggle(
						"Load web previews",
						"Show thumbnails of images and videos embedded from the web, as your notes do. " +
							"When off, web items show an icon until you open them.",
						"loadWebPreviews",
					),
					this.networkDetectionRow(),
				],
			},
			{
				heading: "Domain rules",
				rows: [...this.plugin.data.settings.domainRules.map((_, index) => this.ruleRow(index)), this.addRuleRow()],
			},
		];
	}

	private toggle(name: string, desc: string, key: ToggleKey): Row {
		return {
			name,
			desc,
			render: (setting) => {
				setting.addToggle((toggle) =>
					toggle.setValue(this.plugin.data.settings[key]).onChange((value) => {
						this.plugin.updateSettings((s) => (s[key] = value));
					}),
				);
			},
		};
	}

	private networkDetectionRow(): Row {
		return {
			name: "Detect unknown links over the network",
			desc:
				"For embedded links whose type cannot be recognised from the address, ask the server " +
				"for the file type (headers only, nothing is downloaded). Off by default. " +
				"Results are remembered, so each link is checked once.",
			render: (setting) => {
				setting
					.addToggle((toggle) =>
						toggle.setValue(this.plugin.data.settings.networkDetection).onChange((value) => {
							this.plugin.updateSettings((s) => (s.networkDetection = value), { reclassify: true });
						}),
					)
					.addExtraButton((button) =>
						button
							.setIcon("rotate-ccw")
							.setTooltip("Forget detected types and check again")
							.onClick(() => {
								this.plugin.probe.clearCache();
								this.plugin.updateSettings(() => {}, { reclassify: true });
								new Notice("Detected link types cleared");
							}),
					);
			},
		};
	}

	private ruleRow(index: number): Row {
		const rule = this.plugin.data.settings.domainRules[index];
		return {
			name: rule?.host ?? "",
			render: (setting) => {
				setting
					.addDropdown((dropdown) => {
						for (const kind of MEDIA_KINDS) dropdown.addOption(kind.id, kind.label);
						dropdown.setValue(rule?.kind ?? "image").onChange((value) => {
							this.plugin.updateSettings(
								(s) => {
									const target = s.domainRules[index];
									if (target) target.kind = value as MediaKind;
								},
								{ reclassify: true },
							);
						});
					})
					.addExtraButton((button) =>
						button
							.setIcon("trash-2")
							.setTooltip("Remove rule")
							.onClick(() => {
								this.plugin.updateSettings((s) => s.domainRules.splice(index, 1), { reclassify: true });
								this.refresh();
							}),
					);
			},
		};
	}

	private addRuleRow(): Row {
		return {
			name: "Add rule",
			desc:
				"Treat every embedded link from a site as a given type, e.g. pinimg.com → Images. " +
				"Subdomains are included. A file extension in the link still wins.",
			render: (setting) => {
				let host = "";
				let kind: MediaKind = "image";
				const add = (): void => {
					const normalized = normalizeHost(host);
					if (!normalized) {
						new Notice("Enter a site like pinimg.com");
						return;
					}
					if (this.plugin.data.settings.domainRules.some((r) => r.host === normalized)) {
						new Notice(`${normalized} already has a rule`);
						return;
					}
					this.plugin.updateSettings((s) => s.domainRules.push({ host: normalized, kind }), { reclassify: true });
					this.refresh();
				};
				setting
					.addText((text) => {
						text.setPlaceholder("pinimg.com").onChange((value) => (host = value));
						text.inputEl.addEventListener("keydown", (evt) => {
							if (evt.key === "Enter") add();
						});
					})
					.addDropdown((dropdown) => {
						for (const k of MEDIA_KINDS) dropdown.addOption(k.id, k.label);
						dropdown.setValue(kind).onChange((value) => (kind = value as MediaKind));
					})
					.addButton((button) => button.setButtonText("Add").setCta().onClick(add));
			},
		};
	}
}
