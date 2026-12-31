/** A ```mermaid block found in a note. */
export interface MermaidBlock {
	code: string;
	/** 0-based line of the opening fence. */
	line: number;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/;

/**
 * Finds ```mermaid (or ~~~mermaid) code blocks, line by line, so blocks nested in other
 * fences are not picked up and each block knows its line number.
 */
export function parseMermaidBlocks(markdown: string): MermaidBlock[] {
	const lines = markdown.split("\n");
	const blocks: MermaidBlock[] = [];
	let open: { fence: string; isMermaid: boolean; line: number; body: string[] } | null = null;

	lines.forEach((raw, index) => {
		const text = raw.replace(/\r$/, "");
		const match = FENCE.exec(text);
		if (!open) {
			if (match?.[1]) {
				open = {
					fence: match[1],
					isMermaid: (match[2] ?? "").toLowerCase() === "mermaid",
					line: index,
					body: [],
				};
			}
			return;
		}
		// A fence closes with the same character, at least as long, and nothing after it.
		const fence = open.fence;
		const closing = text.trim();
		if (closing.length >= fence.length && closing === (fence[0] ?? "").repeat(closing.length)) {
			if (open.isMermaid && open.body.join("").trim()) {
				blocks.push({ code: open.body.join("\n"), line: open.line });
			}
			open = null;
			return;
		}
		open.body.push(text);
	});
	return blocks;
}

/** "flowchart", "sequenceDiagram"… — the first word after any front matter, config or comments. */
export function mermaidType(code: string): string {
	let inFrontMatter = false;
	for (const raw of code.split("\n")) {
		const line = raw.trim();
		if (line === "---") {
			inFrontMatter = !inFrontMatter;
			continue;
		}
		if (inFrontMatter || !line || line.startsWith("%%")) continue;
		return line.split(/[\s;{]/)[0] ?? "diagram";
	}
	return "diagram";
}

/** The `title:` from a Mermaid front matter block, if any. */
export function mermaidTitle(code: string): string | null {
	const match = /^\s*---\s*\n([\s\S]*?)\n\s*---/.exec(code);
	const title = match?.[1] ? /^\s*title:\s*(.+)$/m.exec(match[1])?.[1] : undefined;
	return title ? title.trim().replace(/^["']|["']$/g, "") : null;
}
