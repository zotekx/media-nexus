import { CSS_PREFIX } from "../constants";

export interface GridLayoutOptions {
	/** Minimum card width; the real width stretches so the row is filled. */
	minCardWidth: number;
	gap: number;
	/** Thumbnail height as a fraction of card width. */
	thumbRatio: number;
	/** Fixed height of the text area under the thumbnail. */
	infoHeight: number;
}

/** Extra rows rendered above and below the viewport, so fast scrolling has no blank flashes. */
const BUFFER_ROWS = 2;

/**
 * A grid that only keeps the cards near the viewport in the DOM.
 * With thousands of files only a few dozen elements exist at any time, so scrolling stays smooth.
 * Cards that stay in range are reused rather than rebuilt, so their images do not reload.
 */
export class VirtualGrid<T extends { id: string }> {
	private items: T[] = [];
	/** Cards in the DOM, with the item they were built from. */
	private readonly rendered = new Map<string, { item: T; el: HTMLElement }>();
	private columns = 1;
	private cardWidth = 0;
	private rowStride = 0;

	constructor(
		private readonly scrollEl: HTMLElement,
		private readonly gridEl: HTMLElement,
		private readonly renderCard: (item: T) => HTMLElement,
		private options: GridLayoutOptions,
	) {}

	/**
	 * Replaces the item list. Cards whose item object is unchanged are kept as they are;
	 * the index creates a new object whenever a file changes, so changed cards are rebuilt.
	 */
	setItems(items: T[]): void {
		this.items = items;
		this.layout();
	}

	setOptions(options: Partial<GridLayoutOptions>): void {
		this.options = { ...this.options, ...options };
		this.layout();
	}

	/** Recomputes columns and sizes; call when the container width changes. */
	layout(): void {
		const { gap, minCardWidth, thumbRatio, infoHeight } = this.options;
		const width = this.gridEl.clientWidth;
		if (width === 0) return;
		if (this.items.length === 0) {
			this.clear();
			this.gridEl.setCssProps({ [`--${CSS_PREFIX}-grid-h`]: "0px" });
			return;
		}

		this.columns = Math.max(1, Math.floor((width + gap) / (minCardWidth + gap)));
		this.cardWidth = (width - gap * (this.columns - 1)) / this.columns;
		const thumbHeight = Math.round(this.cardWidth * thumbRatio);
		const cardHeight = thumbHeight + infoHeight;
		this.rowStride = cardHeight + gap;

		const rows = Math.ceil(this.items.length / this.columns);
		this.gridEl.setCssProps({
			[`--${CSS_PREFIX}-card-w`]: `${this.cardWidth}px`,
			[`--${CSS_PREFIX}-card-h`]: `${cardHeight}px`,
			[`--${CSS_PREFIX}-thumb-h`]: `${thumbHeight}px`,
			[`--${CSS_PREFIX}-grid-h`]: `${Math.max(0, rows * this.rowStride - gap)}px`,
		});

		// Positions depend on the layout, so every rendered card is placed again.
		for (const { el } of this.rendered.values()) el.dataset.placed = "";
		this.update();
	}

	/** Renders the cards in (or near) the viewport and drops the rest; call on scroll. */
	update(): void {
		if (this.rowStride === 0) return;
		const top = this.scrollEl.scrollTop - this.gridEl.offsetTop;
		const bottom = top + this.scrollEl.clientHeight;
		const firstRow = Math.max(0, Math.floor(top / this.rowStride) - BUFFER_ROWS);
		const lastRow = Math.floor(bottom / this.rowStride) + BUFFER_ROWS;
		const start = firstRow * this.columns;
		const end = Math.min(this.items.length, (lastRow + 1) * this.columns);

		const wanted = new Set<string>();
		for (let i = start; i < end; i++) {
			const item = this.items[i];
			if (!item) continue;
			wanted.add(item.id);
			let entry = this.rendered.get(item.id);
			if (entry && entry.item !== item) {
				entry.el.remove();
				entry = undefined;
			}
			if (!entry) {
				entry = { item, el: this.renderCard(item) };
				this.rendered.set(item.id, entry);
				this.gridEl.appendChild(entry.el);
			}
			const card = entry.el;
			const position = String(i);
			if (card.dataset.placed !== position) {
				const x = (i % this.columns) * (this.cardWidth + this.options.gap);
				const y = Math.floor(i / this.columns) * this.rowStride;
				card.setCssProps({ [`--${CSS_PREFIX}-x`]: `${x}px`, [`--${CSS_PREFIX}-y`]: `${y}px` });
				card.dataset.placed = position;
			}
		}

		for (const [id, { el }] of this.rendered) {
			if (!wanted.has(id)) {
				el.remove();
				this.rendered.delete(id);
			}
		}
	}

	/** Rebuilds every visible card, e.g. after tags or selection changed. */
	redraw(): void {
		this.clear();
		this.update();
	}

	clear(): void {
		for (const { el } of this.rendered.values()) el.remove();
		this.rendered.clear();
	}
}
