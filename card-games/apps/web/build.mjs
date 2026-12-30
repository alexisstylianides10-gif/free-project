// dist/          the site, served by the Worker
// dist-preview/  one page with the whole game inside and no server
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const here = (name) => new URL(name, import.meta.url).pathname;
const common = { bundle: true, minify: true, target: "es2022", jsx: "automatic", jsxImportSource: "preact", tsconfig: here("tsconfig.json") };

rmSync(here("dist"), { recursive: true, force: true });
cpSync(here("static"), here("dist"), { recursive: true });
await build({ ...common, entryPoints: [here("src/main.tsx")], format: "esm", outdir: here("dist"), loader: { ".woff2": "file" } });

const { outputFiles } = await build({
  ...common, entryPoints: [here("src/preview.tsx")], format: "iife", write: false, outdir: here("dist-preview"), loader: { ".woff2": "dataurl" },
});
const text = (end) => outputFiles.find((f) => f.path.endsWith(end)).text;
mkdirSync(here("dist-preview"), { recursive: true });
writeFileSync(
  here("dist-preview/index.html"),
  `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pilotta</title>
<meta name="claude:search" content="Pilotta, the Cypriot four-player card game (like Belote), played against three bots at easy, medium or hard. You bid, declare and play tricks on a sea-blue lace table with large cards. There is also a table for friends, with pretend friends in this preview. Includes short interactive lessons, a hint button that explains itself, and a review of your mistakes. In Greek and English. This preview runs entirely in the page, without a server.">
<style>${text(".css")}</style></head>
<body><div id="app"></div><script>${text(".js").replaceAll("</script", "<\\/script")}</script></body></html>`,
);
