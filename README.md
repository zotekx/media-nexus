# Media Nexus

A media library for [Obsidian](https://obsidian.md). It gathers the images, GIFs, videos, audio
files, PDFs and diagrams of your vault into one searchable gallery, and shows which notes use each one.

Media Nexus is based on the idea of [Media Hub](https://github.com/sahandps/obsidian-vault-gallery) by
Sahand. It is not a fork: it was written from scratch and shares no code with it. It adds a few things
I was missing:

- **Media embedded from the web.** Every `![](https://…)` in your notes shows up in the gallery:
  images, GIFs, videos, audio and PDF links, not just files stored in the vault.
- **YouTube.** Embedded YouTube videos show their thumbnail and play inside the plugin.
- **Where is it used?** Each card shows how many notes link to or embed it. The details panel
  lists those notes, and a *Not used* filter finds orphan files.
- **Diagrams.** A Diagrams tab with real previews of Canvas files, Excalidraw drawings and
  Mermaid diagrams written in notes.
- **Domain rules.** Tell it that links from a site are always a given type, e.g. `pinimg.com` → image.
- **Optional network detection** for links whose type can't be guessed from the address (off by default).

## Features

### Library
- Finds every media file in the vault and keeps up as files are added, renamed, moved or deleted.
- Tabs: All media, Images, GIFs, Videos, Audio, PDFs, Diagrams.
- Search by name, folder, site, URL, tag or description. Filters for tag, source (local or web),
  usage (used or not) and sort order. Adjustable card size.
- Only the cards on screen are drawn, so large vaults scroll smoothly.

### Web media in notes
- Every `![alt](https://…)` in a note becomes a card. Plain links `[text](url)` and links inside
  code blocks are ignored. A URL used in several notes is a single card.
- The type is worked out without any network request, in this order:
  1. a hint in the alt text: `![video](…)`, `![pdf](…)`, `![image](…)`, `![audio](…)`, `![gif](…)`;
  2. YouTube links;
  3. the file extension (including `?format=jpg`-style addresses);
  4. your domain rules;
  5. well-known image hosts (Imgur, Wikimedia, Pinterest, Reddit…).

  Anything else embedded with `!` is tried as an image, as the note does. If it doesn't load, the
  card says *Not loaded* and still works as a link.
- **Network detection** (off by default): for links nothing else recognises, it sends a `HEAD`
  request (headers only, nothing is downloaded) to read the file type. Each link is checked once
  and the result is remembered.
- YouTube loads nothing until you press play, and then uses the privacy-enhanced
  `youtube-nocookie.com` player.
- Web previews can be switched off, so the gallery requests nothing from the internet.

### Where is it used?
- Each card shows how many notes link to or embed it. Both `![[…]]` and `[[…]]` count.
- The details panel lists those notes. Click one to open it.
- The *Not used* filter shows files no note refers to.

### Diagrams
- **Canvas** (`.canvas`): the preview is drawn from the canvas itself, with its cards, colours,
  groups, arrows and images.
- **Excalidraw** (`*.excalidraw.md`): the preview comes from the
  [Excalidraw plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin), so it needs that
  plugin installed. Without it, drawings still appear with an icon.
- **Mermaid** (` ```mermaid ` blocks in notes): each block is a card, named after its `title:` or
  its note. The details panel shows the code, and *Open in note* jumps to the block.
- Diagrams are drawn one at a time, only when visible. Both showing diagrams and drawing their
  previews can be turned off in settings.

### Organise
- **Details panel** with a larger preview, file details, description, tags, collections and the
  notes that use the item.
- **Rename** a file from the panel or the right-click menu. Obsidian updates every link to it.
- **Tags and descriptions**, searchable and filterable.
- **Collections** in the sidebar. One item can be in several, and files are never moved or copied.
- **Multiple selection**: tick cards, Shift-click for a range, or *Select all*. Then add them to a
  collection, add tags, or remove them from the current collection. On touch screens, long-press a
  card and choose *Select*.
- **Full-screen viewer**: double-click a card or click the preview in the panel. Use the arrow keys
  or swipe to move, click to zoom, and click outside or press Escape to close.

### Phones and narrow panes
Below 640 px wide, the view switches to a compact layout. The sidebar becomes a drawer, the filters
move into a menu, phones get two columns, and the details panel opens full screen.

## Installation

Requires Obsidian 1.13 or later. Install it from **Settings → Community plugins → Browse** by searching
for *Media Nexus*, or manually:

Download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/zotekx/media-nexus/releases/latest) into
`<vault>/.obsidian/plugins/media-nexus/`, reload Obsidian and enable **Media Nexus** in
Settings → Community plugins. You can also install it with
[BRAT](https://github.com/TfTHacker/obsidian42-brat) using `zotekx/media-nexus`.

Open it with the grid icon in the left ribbon, or with the command **Media Nexus: Open media library**.

## Settings

- **Cards**: show file names, details and the usage counter, and turn video thumbnails on or off.
- **Diagrams**: show diagrams, and draw their previews.
- **Web links**: load web previews; detect unknown links over the network (off by default).
- **Domain rules**: a site and a type. Subdomains are included, and a file extension still wins.

## Your data and privacy

- Tags, descriptions, collections and settings are stored in
  `.obsidian/plugins/media-nexus/data.json`. Your notes and files are never changed, except when you
  rename a file yourself.
- Tags and collections follow files that are renamed or moved while the plugin is running.
- No telemetry, no accounts, no ads. Nothing is sent anywhere about you or your vault.
- Files outside your vault are never read.

### Network use

Media Nexus only contacts sites you already embedded in your notes, plus YouTube. Specifically:

- **Web media previews**: images, videos and other media linked with `![](https://…)` are loaded
  from their own site, the same way the note loads them, without sending a referrer. Turn off
  *Load web previews* to stop this in the gallery.
- **YouTube**: thumbnails come from `i.ytimg.com` (also controlled by *Load web previews*). The
  player (`youtube-nocookie.com`) loads only when you press play.
- **Network detection** (off by default): when on, it sends a `HEAD` request (headers only) to
  embedded links whose type is unknown, to learn whether they are an image, video, etc.

## Development

```sh
npm install
npm run dev     # rebuild on change and copy into a test vault (set MEDIA_NEXUS_VAULT=/path/to/vault)
npm run build   # type-check and production bundle
npm run lint    # Obsidian's review rules (eslint-plugin-obsidianmd)
```

Releases are built by GitHub Actions: bump the version in `manifest.json`, `package.json` and
`versions.json`, commit, and push a tag with the same version (e.g. `git tag 0.1.3 && git push origin 0.1.3`).
The release files carry a [build attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds),
so you can check they were built from this repository:

```sh
gh attestation verify main.js --repo zotekx/media-nexus
```

## Credits

- [Media Hub](https://github.com/sahandps/obsidian-vault-gallery) by Sahand, the plugin that inspired
  Media Nexus.
- [Excalidraw for Obsidian](https://github.com/zsviczian/obsidian-excalidraw-plugin) by Zsolt
  Viczián, used when installed to draw Excalidraw previews.

## License

[MIT](LICENSE). You're free to use the code. Please keep the copyright notice and credit this
project if you reuse it.

<sub>Built with the help of AI ([Claude](https://claude.ai)).</sub>
