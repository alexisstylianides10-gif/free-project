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
<title>Pilotta, Biriba, King, Xeri and Agonia</title>
<meta name="claude:search" content="Five Greek and Cypriot card games, played against bots at easy, medium or hard. Pilotta, the Cypriot game like Belote: bid, declare and play tricks in pairs. Biriba, in the family of Canasta: build runs and sets for two or four players, take the biribaki and close the hand. King: ten hands for four players on their own, six where tricks or cards cost points and four with trumps. Xeri: match the top card to take the pile, for two or four players. Agonia, the Greek Crazy Eights: get rid of your cards while sevens, eights, nines and aces hit the next player. On a sea-blue lace table with large cards, with short interactive lessons, hints that explain themselves, and a table for friends with pretend friends in this preview. In Greek and English. This preview runs entirely in the page, without a server.">
<style>${text(".css")}</style></head>
<body><div id="app"></div><script>${text(".js").replaceAll("</script", "<\\/script")}</script></body></html>`,
);
