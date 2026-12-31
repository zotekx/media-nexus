const UNITS = ["B", "KB", "MB", "GB"] as const;

/** Formats a byte count as "3.2 MB". */
export function formatBytes(bytes: number): string {
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < UNITS.length - 1) {
		value /= 1024;
		unit++;
	}
	const digits = unit === 0 || value >= 100 ? 0 : 1;
	return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

/** Display name for a folder path; "" is the vault root. */
export function folderLabel(folder: string): string {
	return folder === "" ? "Vault root" : folder;
}
