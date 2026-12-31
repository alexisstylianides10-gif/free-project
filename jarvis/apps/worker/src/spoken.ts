/** Pure helpers for words that are spoken or heard. Shared with the web client. */

/** Markdown → what should be said aloud. */
export function speakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, "")
    .replace(/^\s*(#{1,6}|[-*+]|>)\s+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\s+/g, " ").trim();
}

/** Cuts finished sentences off the front of streaming text so speech can begin before the reply ends. */
export function takeSentences(buffer: string, final: boolean, least = 24): { ready: string[]; rest: string } {
  if ((buffer.match(/```/g)?.length ?? 0) % 2 && !final) return { ready: [], rest: buffer };
  const ready: string[] = [];
  let start = 0;
  for (const m of buffer.matchAll(/[.!?…]["')\]*_]*(?=\s)|\n/g)) {
    const end = m.index + m[0].length;
    const piece = buffer.slice(start, end);
    if (m[0] === "." && /\b(Mr|Mrs|Ms|Dr|St|vs|e\.g|i\.e|\d)\.$/.test(piece)) continue;
    // Join very short sentences to the next one: each request to the speech service adds a small pause.
    if (speakable(piece).length < least && m[0] !== "\n") continue;
    ready.push(piece);
    start = end;
  }
  let rest = buffer.slice(start);
  if (final) { ready.push(rest); rest = ""; }
  return { ready: ready.map(speakable).filter((s) => /[\p{L}\p{N}]/u.test(s)), rest };
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
const INTERRUPTS = new Set(["stop", "wait", "jarvis", "enough", "quiet", "cancel", "hold", "pause"]);
/**
 * Whether what the microphone heard is only JARVIS's own voice coming back from the loudspeaker.
 * Phones and browsers remove most of it, but not all.
 */
export function isEcho(heard: string, spoken: string): boolean {
  const words = plain(heard), said = new Set(plain(spoken));
  if (!words.length) return true;
  if (words.some((w) => INTERRUPTS.has(w))) return false;
  return words.filter((w) => said.has(w)).length / words.length >= 0.75;
}

/** Said on its own, these need no answer from Claude. */
export const isHush = (text: string) => /^(ok(ay)?[, ]+)?(jarvis[, ]+)?(stop( talking| it)?|(be )?quiet|shut up|hush|enough|that'?s enough|never ?mind)([, ]+(please|jarvis|thanks|thank you))*[.! ]*$/i.test(text.trim());
export const isGoodbye = (text: string) => /^(ok(ay)?[, ]+)?(thanks?( you)?[, ]+)?(jarvis[, ]+)?(good ?bye|bye( bye)?|stop listening|go to sleep|that'?s all|that will be all|that'?ll be all)([, ]+(for now|please|jarvis|thanks|thank you))*[.! ]*$/i.test(text.trim());
