// Bundles src/main.ts into main.js and copies the plugin files into the test vault (not in CI).
// `npm run dev` watches and rebuilds; `npm run build` makes one minified production build.
import esbuild from "esbuild";
import { builtinModules } from "node:module";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const production = process.argv[2] === "production";

// Where the built plugin is installed. Override with MEDIA_NEXUS_VAULT=/path/to/vault.
const vault = process.env.MEDIA_NEXUS_VAULT ?? "../../obsidianPrueba/pruebasplugin";
const pluginDir = path.join(vault, ".obsidian", "plugins", "media-nexus");
const RELEASE_FILES = ["main.js", "manifest.json", "styles.css"];

async function installIntoVault() {
	await mkdir(pluginDir, { recursive: true });
	await Promise.all(RELEASE_FILES.map((f) => copyFile(f, path.join(pluginDir, f))));
	console.log(`[media-nexus] installed into ${pluginDir}`);
}

const installPlugin = {
	name: "install-into-vault",
	setup(build) {
		build.onEnd(async (result) => {
			// GitHub Actions (CI) only builds the release files; there is no test vault there.
			if (result.errors.length === 0 && !process.env.CI) await installIntoVault();
		});
	},
};

const context = await esbuild.context({
	entryPoints: ["src/main.ts"],
	bundle: true,
	external: [
		"obsidian",
		"electron",
		"@codemirror/*",
		"@lezer/*",
		...builtinModules,
	],
	format: "cjs",
	target: "es2020",
	logLevel: "info",
	sourcemap: production ? false : "inline",
	treeShaking: true,
	minify: production,
	outfile: "main.js",
	plugins: [installPlugin],
});

if (production) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
}
