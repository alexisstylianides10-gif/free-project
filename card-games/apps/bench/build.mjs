// Puts the real engine and the page into one file: dist/index.html
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const here = (name) => new URL(name, import.meta.url).pathname;
const { outputFiles } = await build({ entryPoints: [here("main.js")], bundle: true, format: "iife", target: "es2022", write: false });
const script = outputFiles[0].text.replaceAll("</script", "<\\/script");
mkdirSync(here("dist"), { recursive: true });
writeFileSync(here("dist/index.html"), readFileSync(here("page.html"), "utf8").replace("/*SCRIPT*/", () => script));
