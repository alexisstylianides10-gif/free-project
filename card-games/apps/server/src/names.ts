/** Longest name at a table and on a profile. */
const MAX_NAME = 16;

/** A name that is safe to show: one line, no invisible characters, not too long. */
export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.normalize("NFC").replace(/\s/gu, " ").replace(/\p{C}/gu, "").replace(/ +/g, " ").trim();
  return [...text].slice(0, MAX_NAME).join("").trim() || null;
}

/** One alphabet only: Greek Α and Latin A look the same, which would invite impostors. */
export const isUsername = (input: unknown): input is string => typeof input === "string" && /^[A-Za-z0-9_]{3,16}$/.test(input);

const RESERVED = /^_*(admin|administrator|moderator|mod|support|help|official|system|root|staff|bot|guest|deleted|google|null|undefined)[_0-9]*$/;
// Parts of words that nobody needs in a name. Short ones that hide inside harmless words are left out.
const RUDE = [
  "fuck", "shit", "cunt", "bitch", "nigg", "faggot", "whore", "penis", "vagina", "rapist", "hitler", "pussy", "porn",
  "malaka", "gamot", "gamis", "mouni", "poutan", "poustis", "kariol", "arxid", "skata", "gamo",
  "μαλακ", "γαμω", "γαμη", "γαμι", "μουνι", "πουταν", "πουστ", "καριολ", "αρχιδ", "σκατα", "χιτλερ",
];
const LOOKS_LIKE: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };

/** Whether a name holds a word from the list. It cannot catch everything. */
export function isRude(name: string): boolean {
  const plain = name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ").replace(/[013457@$]/g, (c) => LOOKS_LIKE[c]!).replace(/[^\p{L}]/gu, "");
  return RUDE.some((word) => plain.includes(word));
}
export const isReserved = (username: string) => RESERVED.test(username.toLowerCase());
