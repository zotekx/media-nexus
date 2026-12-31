import { setIcon } from "obsidian";
import { CSS_PREFIX } from "../constants";

const cls = (name: string): string => `${CSS_PREFIX}-${name}`;

/** YouTube ids are short and only use letters, digits, "-" and "_"; anything else is rejected. */
const YOUTUBE_ID = /^[\w-]{6,20}$/;

export function youTubeThumbnail(id: string): string {
	return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
}

/**
 * A YouTube player that loads nothing from YouTube until the user presses play:
 * first a thumbnail with a play button, then the privacy-enhanced (no-cookie) embed.
 */
export function renderYouTubePlayer(container: HTMLElement, id: string, title: string): void {
	container.empty();
	container.addClass(cls("yt"));
	if (!YOUTUBE_ID.test(id)) return;

	const poster = container.createEl("button", {
		cls: cls("yt-poster"),
		attr: { "aria-label": `Play ${title}` },
	});
	poster.createEl("img", {
		attr: { src: youTubeThumbnail(id), alt: title, referrerpolicy: "no-referrer", draggable: "false" },
	});
	setIcon(poster.createDiv({ cls: cls("yt-play") }), "play");

	poster.addEventListener("click", (evt) => {
		evt.stopPropagation();
		container.empty();
		container.createEl("iframe", {
			cls: cls("yt-frame"),
			attr: {
				src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`,
				title,
				allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
				allowfullscreen: "",
				// YouTube refuses to play embeds that send no referrer at all.
				referrerpolicy: "strict-origin-when-cross-origin",
				sandbox: "allow-scripts allow-same-origin allow-presentation allow-popups",
			},
		});
	});
}
