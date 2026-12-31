import { App, Modal, Setting } from "obsidian";

/** Asks for a line of text. Resolves to the text, or null when cancelled. */
export function promptText(
	app: App,
	options: { title: string; placeholder?: string; value?: string; cta: string; hint?: string },
): Promise<string | null> {
	return new Promise((resolve) => {
		let result: string | null = null;
		const modal = new Modal(app);
		modal.setTitle(options.title);
		if (options.hint) modal.contentEl.createEl("p", { cls: "setting-item-description", text: options.hint });

		let value = options.value ?? "";
		const submit = (): void => {
			if (!value.trim()) return;
			result = value;
			modal.close();
		};
		new Setting(modal.contentEl).addText((text) => {
			text.setPlaceholder(options.placeholder ?? "").setValue(value);
			text.onChange((v) => (value = v));
			text.inputEl.addEventListener("keydown", (evt) => {
				if (evt.key === "Enter") {
					evt.preventDefault();
					submit();
				}
			});
			text.inputEl.addClass("mnx-prompt-input");
			window.setTimeout(() => text.inputEl.select(), 0);
		});
		new Setting(modal.contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => modal.close()))
			.addButton((b) => b.setButtonText(options.cta).setCta().onClick(submit));

		modal.onClose = () => resolve(result);
		modal.open();
	});
}

/** Asks a yes/no question. Resolves to true only when confirmed. */
export function confirmAction(
	app: App,
	options: { title: string; message: string; cta: string; warning?: boolean },
): Promise<boolean> {
	return new Promise((resolve) => {
		let confirmed = false;
		const modal = new Modal(app);
		modal.setTitle(options.title);
		modal.contentEl.createEl("p", { text: options.message });
		new Setting(modal.contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => modal.close()))
			.addButton((b) => {
				b.setButtonText(options.cta).onClick(() => {
					confirmed = true;
					modal.close();
				});
				// The red "mod-warning" style works on every Obsidian version; setDestructive()
				// only exists from 1.13 and setWarning() is deprecated.
				if (options.warning) b.buttonEl.addClass("mod-warning");
				else b.setCta();
			});
		modal.onClose = () => resolve(confirmed);
		modal.open();
	});
}
