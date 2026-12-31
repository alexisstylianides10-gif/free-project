import { ToolError } from "../agent/tool";
import { toBase64Url } from "./crypto";

export const MAX_FILE = 4 * 1024 * 1024;
const MAX_TEXT = 60_000, MAX_UNPACKED = 20 * 1024 * 1024;

/** A file in a form Claude can read. PDFs and pictures go to it as they are; everything else becomes text. */
export class ReadFile {
  constructor(readonly name: string, readonly content: { text: string; truncated: boolean } | { data: string; mediaType: "application/pdf" | "image/png" | "image/jpeg" | "image/gif" | "image/webp" }) {}
}

const starts = (b: Uint8Array, ...sig: number[]) => sig.every((v, i) => b[i] === v);
const base64 = (b: Uint8Array) => { const s = toBase64Url(b).replace(/-/g, "+").replace(/_/g, "/"); return s + "=".repeat((4 - (s.length % 4)) % 4); };

export async function readFile(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<ReadFile> {
  if (bytes.length > MAX_FILE) throw new ToolError(`${name} is too large to read. The limit is ${MAX_FILE / 1024 / 1024} MB.`);
  const text = (value: string) => new ReadFile(name, { text: value.slice(0, MAX_TEXT), truncated: value.length > MAX_TEXT });
  if (starts(bytes, 0x25, 0x50, 0x44, 0x46)) return new ReadFile(name, { data: base64(bytes), mediaType: "application/pdf" });
  if (starts(bytes, 0x89, 0x50, 0x4e, 0x47)) return new ReadFile(name, { data: base64(bytes), mediaType: "image/png" });
  if (starts(bytes, 0xff, 0xd8, 0xff)) return new ReadFile(name, { data: base64(bytes), mediaType: "image/jpeg" });
  if (starts(bytes, 0x47, 0x49, 0x46, 0x38)) return new ReadFile(name, { data: base64(bytes), mediaType: "image/gif" });
  if (starts(bytes, 0x52, 0x49, 0x46, 0x46) && starts(bytes.subarray(8), 0x57, 0x45, 0x42, 0x50)) return new ReadFile(name, { data: base64(bytes), mediaType: "image/webp" });
  if (starts(bytes, 0x50, 0x4b, 3, 4)) return text(await officeText(name, bytes));
  const encoding = starts(bytes, 0xff, 0xfe) ? "utf-16le" : starts(bytes, 0xfe, 0xff) ? "utf-16be" : "utf-8";
  if (encoding === "utf-8" && bytes.subarray(0, 8000).includes(0)) throw new ToolError(`${name} is not a kind of file I can read.`);
  return text(new TextDecoder(encoding).decode(bytes));
}

const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
const runs = (xml: string) => [...xml.matchAll(/<(?:w:|a:)?t(?:\s[^>]*)?>([^<]*)<\/(?:w:|a:)?t>/g)].map((m) => unescape(m[1]!)).join("");

/** Word, Excel and PowerPoint files are zipped XML. This takes the words and cell values out of them. */
async function officeText(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const zip = openZip(bytes);
  const byNumber = (folder: string) => [...zip.names].filter((n) => new RegExp(`^${folder}\\d+\\.xml$`).test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  if (zip.names.has("word/document.xml")) return (await zip.text("word/document.xml")).split("</w:p>").map((p) => runs(p.replace(/<w:tab\/>/g, "<w:t>\t</w:t>"))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (zip.names.has("xl/workbook.xml")) {
    const shared = zip.names.has("xl/sharedStrings.xml") ? (await zip.text("xl/sharedStrings.xml")).split("</si>").map(runs) : [];
    const sheets: string[] = [];
    for (const sheet of byNumber("xl/worksheets/sheet")) {
      const rows = [...(await zip.text(sheet)).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1]!.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attrs, cell = ""]) => {
        const value = cell.match(/<v>([^<]*)<\/v>/)?.[1] ?? "";
        const shown = /t="s"/.test(attrs!) ? shared[Number(value)] ?? "" : /t="inlineStr"/.test(attrs!) ? runs(cell) : unescape(value);
        return shown && `${attrs!.match(/r="([A-Z]+\d+)"/)?.[1] ?? "?"}: ${shown}`;
      }).filter(Boolean).join(" | "));
      sheets.push(`[Sheet ${sheets.length + 1}]\n${rows.filter(Boolean).join("\n")}`);
    }
    return sheets.join("\n\n");
  }
  const slides = byNumber("ppt/slides/slide");
  if (slides.length) return (await Promise.all(slides.map(async (s, i) => `[Slide ${i + 1}]\n${(await zip.text(s)).split("</a:p>").map(runs).filter(Boolean).join("\n")}`))).join("\n\n");
  throw new ToolError(`${name} is a compressed folder, which I can't read.`);
}

function openZip(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), entries = new Map<string, { at: number; size: number; method: number }>();
  const broken = () => new ToolError("That file is damaged, so I can't read it.");
  let budget = MAX_UNPACKED;
  try {
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw broken();
      const nameLength = view.getUint16(at + 28, true);
      entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) });
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
  } catch { throw broken(); }
  return {
    names: new Set(entries.keys()),
    async text(name: string): Promise<string> {
      const e = entries.get(name)!;
      let out = "";
      try {
        const start = e.at + 30 + view.getUint16(e.at + 26, true) + view.getUint16(e.at + 28, true);
        const raw = new Blob([bytes.subarray(start, start + e.size)]).stream();
        const decoder = new TextDecoder();
        // Unpacked piece by piece, so a small file that unpacks into a huge one is caught early.
        for await (const chunk of e.method === 0 ? raw : raw.pipeThrough(new DecompressionStream("deflate-raw"))) {
          if ((budget -= chunk.length) < 0) throw new ToolError("That document is too large to read.");
          out += decoder.decode(chunk, { stream: true });
        }
      } catch (error) { throw error instanceof ToolError ? error : broken(); }
      return out;
    },
  };
}
