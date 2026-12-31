import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import { normalizeHost } from "../data";
import { MEDIA_KINDS, MediaKind } from "../media/kinds";
import type MediaNexusPlugin from "../main";

export class MediaNexusSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: MediaNexusPlugin) {
		super(app, plugin);
	}

	override display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const settings = this.plugin.data.settings;

		// ── Cards ─────────────────────────────────────────────────────────
		new Setting(containerEl).setName("Cards").setHeading();
		this.toggle("Show file names", "Name under each thumbnail.", "showNames");
		this.toggle("Show details", "Tags, size, folder or site under the name.", "showDetails");
		this.toggle("Show usage counter", "How many notes use each item, on the thumbnail.", "showUsage");
		this.toggle(
			"Video thumbnails",
			"Show the first frame of videos. Turn off on slow devices or very large videos.",
			"videoThumbnails",
		);

		// ── Diagrams ──────────────────────────────────────────────────────
		new Setting(containerEl).setName("Diagrams").setHeading();
		this.toggle(
			"Show diagrams",
			"Include Canvas, Excalidraw and Mermaid diagrams in the library. " +
				"When off, the Diagrams tab is hidden and they are left out of All media.",
			"showDiagrams",
		);
		this.toggle(
			"Draw diagram previews",
			"Draw a thumbnail of each diagram in the grid. Excalidraw drawings are the heaviest to draw; " +
				"turn this off on slow devices to show an icon instead. Diagrams are still drawn when opened.",
			"diagramPreviews",
		);

		// ── Web links ─────────────────────────────────────────────────────
		new Setting(containerEl).setName("Web links").setHeading();
		this.toggle(
			"Load web previews",
			"Show thumbnails of images and videos embedded from the web, as your notes do. " +
				"When off, web items show an icon until you open them.",
			"loadWebPreviews",
		);
		new Setting(containerEl)
			.setName("Detect unknown links over the network")
			.setDesc(
				"For embedded links whose type cannot be recognised from the address, ask the server " +
					"for the file type (headers only, nothing is downloaded). Off by default. " +
					"Results are remembered, so each link is checked once.",
			)
			.addToggle((toggle) =>
				toggle.setValue(settings.networkDetection).onChange((value) => {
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

		// ── Domain rules ──────────────────────────────────────────────────
		new Setting(containerEl)
			.setName("Domain rules")
			.setHeading()
			.setDesc(
				"Treat every embedded link from a site as a given type, e.g. pinimg.com → Images. " +
					"Subdomains are included. A file extension in the link still wins.",
			);
		settings.domainRules.forEach((rule, index) => {
			new Setting(containerEl)
				.setName(rule.host)
				.addDropdown((dropdown) => {
					for (const kind of MEDIA_KINDS) dropdown.addOption(kind.id, kind.label);
					dropdown.setValue(rule.kind).onChange((value) => {
						this.plugin.updateSettings((s) => {
							const target = s.domainRules[index];
							if (target) target.kind = value as MediaKind;
						}, { reclassify: true });
					});
				})
				.addExtraButton((button) =>
					button
						.setIcon("trash-2")
						.setTooltip("Remove rule")
						.onClick(() => {
							this.plugin.updateSettings((s) => s.domainRules.splice(index, 1), { reclassify: true });
							this.display();
						}),
				);
		});

		let host = "";
		let kind: MediaKind = "image";
		const add = (): void => {
			const normalized = normalizeHost(host);
			if (!normalized) {
				new Notice("Enter a site like pinimg.com");
				return;
			}
			if (settings.domainRules.some((r) => r.host === normalized)) {
				new Notice(`${normalized} already has a rule`);
				return;
			}
			this.plugin.updateSettings((s) => s.domainRules.push({ host: normalized, kind }), { reclassify: true });
			this.display();
		};
		new Setting(containerEl)
			.setName("Add rule")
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
	}

	private toggle(
		name: string,
		desc: string,
		key:
			| "showNames"
			| "showDetails"
			| "showUsage"
			| "videoThumbnails"
			| "showDiagrams"
			| "diagramPreviews"
			| "loadWebPreviews",
	): void {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(desc)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.data.settings[key]).onChange((value) => {
					this.plugin.updateSettings((s) => (s[key] = value));
				}),
			);
	}
}
