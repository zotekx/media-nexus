import { loadMermaid, setIcon, TFile } from "obsidian";
import type { App } from "obsidian";
import { CSS_PREFIX } from "../constants";

/**
 * Previews for diagrams, drawn from their source:
 * - Canvas: we read the .canvas JSON and draw a small SVG map of its cards and arrows.
 * - Excalidraw: we ask the Excalidraw plugin (if installed) to export the drawing as SVG.
 * - Mermaid: we render the code with the Mermaid engine Obsidian ships.
 * Excalidraw and Mermaid results are shown as <img> data URLs: an image can never run
 * scripts, and the string is easy to cache. Rendering is queued (one at a time) and cached
 * per file version or code, so scrolling back does not render again.
 */

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;
const MAX_CACHE = 300;

/** Tiny insertion-ordered cache that forgets the oldest entries. */
class Cache<V> {
	private readonly map = new Map<string, V>();
	get(key: string): V | undefined {
		return this.map.get(key);
	}
	set(key: string, value: V): void {
		this.map.set(key, value);
		if (this.map.size > MAX_CACHE) {
			const oldest = this.map.keys().next().value;
			if (oldest !== undefined) this.map.delete(oldest);
		}
	}
}

/** Runs heavy renders one after another, so a screen full of cards cannot freeze the app. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
	const run = queue.then(task, task);
	queue = run.catch(() => undefined);
	return run;
}

const svgDataUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const isDark = (): boolean => activeDocument.body.hasClass("theme-dark");

function showImage(container: HTMLElement, src: string, alt: string): void {
	container.empty();
	container.createEl("img", { cls: cls("diagram"), attr: { src, alt, draggable: "false" } });
}

function showMessage(container: HTMLElement, icon: string, text: string): void {
	container.empty();
	container.addClass(cls("thumb-icon"), cls("thumb-failed"));
	setIcon(container.createDiv({ cls: cls("thumb-glyph") }), icon);
	container.createDiv({ cls: cls("thumb-note"), text });
}

function showLoading(container: HTMLElement): void {
	container.createDiv({ cls: cls("diagram-loading") });
}

// ── Mermaid ───────────────────────────────────────────────────────────────

const mermaidCache = new Cache<string>();
let mermaidCounter = 0;

interface MermaidApi {
	render(id: string, code: string): Promise<{ svg: string }>;
}

export function renderMermaid(container: HTMLElement, code: string, title: string): void {
	const theme = isDark() ? "dark" : "default";
	const key = `${theme}\n${code}`;
	const cached = mermaidCache.get(key);
	if (cached) {
		showImage(container, cached, title);
		return;
	}
	showLoading(container);
	void enqueue(async () => {
		const id = `${CSS_PREFIX}-mermaid-${++mermaidCounter}`;
		try {
			const mermaid = (await loadMermaid()) as MermaidApi;
			// Match the app theme for this render only, unless the diagram sets its own config.
			const source = /^\s*(---|%%\{)/.test(code) ? code : `%%{init: {"theme": "${theme}"}}%%\n${code}`;
			const { svg } = await mermaid.render(id, source);
			const url = svgDataUrl(svg);
			mermaidCache.set(key, url);
			showImage(container, url, title);
		} catch {
			showMessage(container, "workflow", "Invalid diagram");
		} finally {
			// Mermaid leaves temporary elements in the page when a render fails.
			activeDocument.getElementById(id)?.remove();
			activeDocument.getElementById(`d${id}`)?.remove();
		}
	});
}

// ── Excalidraw ────────────────────────────────────────────────────────────

interface ExcalidrawApi {
	createSVG(
		templatePath?: string,
		embedFont?: boolean,
		exportSettings?: { withBackground?: boolean; withTheme?: boolean },
		loader?: unknown,
		theme?: string,
		padding?: number,
	): Promise<SVGSVGElement | null | undefined>;
}

interface ExcalidrawAutomate extends ExcalidrawApi {
	getAPI?: () => ExcalidrawApi;
}

/** The Excalidraw plugin's public scripting API, when the plugin is installed and enabled. */
function excalidrawApi(): ExcalidrawApi | null {
	const automate = (window as unknown as { ExcalidrawAutomate?: ExcalidrawAutomate }).ExcalidrawAutomate;
	if (!automate) return null;
	return automate.getAPI ? automate.getAPI() : automate;
}

const excalidrawCache = new Cache<string>();

export function renderExcalidraw(container: HTMLElement, file: TFile): void {
	const theme = isDark() ? "dark" : "light";
	const key = `${theme}\n${file.path}\n${file.stat.mtime}`;
	const cached = excalidrawCache.get(key);
	if (cached) {
		showImage(container, cached, file.basename);
		return;
	}
	if (!excalidrawApi()) {
		showMessage(container, "pencil-ruler", "Install Excalidraw to preview");
		return;
	}
	showLoading(container);
	void enqueue(async () => {
		try {
			const api = excalidrawApi();
			const svg = await api?.createSVG(file.path, false, { withBackground: true, withTheme: true }, undefined, theme, 10);
			if (!svg) throw new Error("No drawing");
			const url = svgDataUrl(new XMLSerializer().serializeToString(svg));
			excalidrawCache.set(key, url);
			showImage(container, url, file.basename);
		} catch {
			showMessage(container, "pencil-ruler", "Could not draw preview");
		}
	});
}

// ── Canvas ────────────────────────────────────────────────────────────────

interface CanvasNode {
	id: string;
	type: string;
	x: number;
	y: number;
	width: number;
	height: number;
	color?: string;
	text?: string;
	file?: string;
	url?: string;
	label?: string;
}

interface CanvasEdge {
	fromNode: string;
	toNode: string;
	fromSide?: string;
	toSide?: string;
	color?: string;
}

/** Canvas preset colours "1"–"6" map to Obsidian's palette; anything else must be a hex colour. */
const PRESET_COLORS: Record<string, string> = {
	"1": "var(--color-red)",
	"2": "var(--color-orange)",
	"3": "var(--color-yellow)",
	"4": "var(--color-green)",
	"5": "var(--color-cyan)",
	"6": "var(--color-purple)",
};
const MAX_NODES = 300;
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"]);

function canvasColor(color: string | undefined): string {
	if (!color) return "var(--text-faint)";
	if (PRESET_COLORS[color]) return PRESET_COLORS[color];
	return /^#[0-9a-f]{3,8}$/i.test(color) ? color : "var(--text-faint)";
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseCanvas(text: string): { nodes: CanvasNode[]; edges: CanvasEdge[] } | null {
	try {
		const data = JSON.parse(text) as { nodes?: unknown; edges?: unknown };
		const nodes = (Array.isArray(data.nodes) ? data.nodes : []).filter(
			(n): n is CanvasNode =>
				typeof n === "object" && n !== null &&
				isNum((n as CanvasNode).x) && isNum((n as CanvasNode).y) &&
				isNum((n as CanvasNode).width) && isNum((n as CanvasNode).height),
		);
		const edges = (Array.isArray(data.edges) ? data.edges : []).filter(
			(e): e is CanvasEdge =>
				typeof e === "object" && e !== null &&
				typeof (e as CanvasEdge).fromNode === "string" && typeof (e as CanvasEdge).toNode === "string",
		);
		return { nodes: nodes.slice(0, MAX_NODES), edges };
	} catch {
		return null;
	}
}

function anchor(node: CanvasNode, side: string | undefined): [number, number] {
	const cx = node.x + node.width / 2;
	const cy = node.y + node.height / 2;
	switch (side) {
		case "top":
			return [cx, node.y];
		case "bottom":
			return [cx, node.y + node.height];
		case "left":
			return [node.x, cy];
		case "right":
			return [node.x + node.width, cy];
		default:
			return [cx, cy];
	}
}

const canvasCache = new Cache<{ mtime: number; data: { nodes: CanvasNode[]; edges: CanvasEdge[] } }>();

export function renderCanvas(container: HTMLElement, file: TFile, app: App): void {
	const cached = canvasCache.get(file.path);
	if (cached && cached.mtime === file.stat.mtime) {
		drawCanvas(container, cached.data, app);
		return;
	}
	showLoading(container);
	void app.vault.cachedRead(file).then((text) => {
		const data = parseCanvas(text);
		if (!data) {
			showMessage(container, "layout-dashboard", "Could not read canvas");
			return;
		}
		canvasCache.set(file.path, { mtime: file.stat.mtime, data });
		drawCanvas(container, data, app);
	});
}

function drawCanvas(container: HTMLElement, data: { nodes: CanvasNode[]; edges: CanvasEdge[] }, app: App): void {
	container.empty();
	if (data.nodes.length === 0) {
		showMessage(container, "layout-dashboard", "Empty canvas");
		return;
	}
	const pad = 40;
	const minX = Math.min(...data.nodes.map((n) => n.x)) - pad;
	const minY = Math.min(...data.nodes.map((n) => n.y)) - pad;
	const maxX = Math.max(...data.nodes.map((n) => n.x + n.width)) + pad;
	const maxY = Math.max(...data.nodes.map((n) => n.y + n.height)) + pad;
	const width = maxX - minX;
	const height = maxY - minY;
	// Text is sized relative to the whole canvas, so it stays readable when zoomed out.
	const fontSize = Math.max(14, Math.min(width, height) / 22);

	const svg = container.createSvg("svg", {
		cls: cls("canvas-svg"),
		attr: { viewBox: `${minX} ${minY} ${width} ${height}`, preserveAspectRatio: "xMidYMid meet" },
	});
	const byId = new Map(data.nodes.map((n) => [n.id, n]));

	// Groups first (behind), then arrows, then cards.
	const ordered = [...data.nodes].sort((a, b) => Number(b.type === "group") - Number(a.type === "group"));
	for (const edge of data.edges) {
		const from = byId.get(edge.fromNode);
		const to = byId.get(edge.toNode);
		if (!from || !to) continue;
		const [x1, y1] = anchor(from, edge.fromSide);
		const [x2, y2] = anchor(to, edge.toSide);
		svg.createSvg("line", {
			cls: cls("canvas-edge"),
			attr: { x1, y1, x2, y2, stroke: canvasColor(edge.color), "stroke-width": fontSize / 5 },
		});
	}
	for (const node of ordered) {
		const color = canvasColor(node.color);
		const isGroup = node.type === "group";
		svg.createSvg("rect", {
			cls: cls(isGroup ? "canvas-group" : "canvas-node"),
			attr: {
				x: node.x,
				y: node.y,
				width: node.width,
				height: node.height,
				rx: Math.min(24, node.width / 8),
				stroke: color,
				"stroke-width": fontSize / 6,
			},
		});

		const file = node.type === "file" && node.file ? app.vault.getAbstractFileByPath(node.file) : null;
		if (file instanceof TFile && IMAGE_EXTENSIONS.has(file.extension.toLowerCase())) {
			svg.createSvg("image", {
				attr: {
					href: app.vault.getResourcePath(file),
					x: node.x,
					y: node.y,
					width: node.width,
					height: node.height,
					preserveAspectRatio: "xMidYMid slice",
				},
			});
			continue;
		}

		const label = nodeLabel(node, file);
		if (!label) continue;
		const text = svg.createSvg("text", {
			cls: cls("canvas-text"),
			attr: {
				x: node.x + node.width / 2,
				y: isGroup ? node.y - fontSize * 0.4 : node.y + node.height / 2,
				"font-size": fontSize,
				"text-anchor": "middle",
				"dominant-baseline": isGroup ? "auto" : "middle",
			},
		});
		const maxChars = Math.max(4, Math.floor(node.width / (fontSize * 0.6)));
		text.textContent = label.length > maxChars ? `${label.slice(0, maxChars - 1)}…` : label;
	}
}

/** One line describing a card: its first line of text, file name, link or group label. */
function nodeLabel(node: CanvasNode, file: unknown): string {
	if (node.type === "group") return node.label ?? "";
	if (node.type === "text") {
		const first = (node.text ?? "").split("\n").find((line) => line.trim()) ?? "";
		return first.replace(/^#+\s*/, "").replace(/[*_`]/g, "").trim();
	}
	if (node.type === "file") return file instanceof TFile ? file.basename : (node.file ?? "").split("/").pop() ?? "";
	if (node.type === "link") {
		try {
			return new URL(node.url ?? "").hostname;
		} catch {
			return node.url ?? "";
		}
	}
	return "";
}
