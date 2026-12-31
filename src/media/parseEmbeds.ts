/**
 * Finds `![alt](https://...)` embeds in Markdown text.
 * Plain links `[text](url)` are ignored on purpose: they are not shown in the note.
 */

export interface WebEmbed {
	alt: string;
	url: string;
}

/** Fenced code blocks, inline code and HTML comments: embeds inside them are not rendered. */
const NON_RENDERED = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n\2[^\n]*(?=\n|$)|$)|`[^`\n]+`|<!--[\s\S]*?-->/g;

/**
 * `![alt](url)`, `![alt](<url>)` and `![alt](url "title")`.
 * The URL may contain balanced parentheses, as Wikipedia links do.
 */
const EMBED = /!\[([^\]\n]*)\]\(\s*(?:<(https?:\/\/[^>\s]+)>|(https?:\/\/(?:[^\s()]|\([^\s()]*\))+))(?:\s+"[^"\n]*")?\s*\)/gi;

export function parseWebEmbeds(markdown: string): WebEmbed[] {
	const text = markdown.replace(NON_RENDERED, "");
	const embeds: WebEmbed[] = [];
	for (const match of text.matchAll(EMBED)) {
		const url = match[2] ?? match[3];
		if (url) embeds.push({ alt: match[1] ?? "", url });
	}
	return embeds;
}
