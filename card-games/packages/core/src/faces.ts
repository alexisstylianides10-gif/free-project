/** How an account's player looks. Drawn from these parts only, so there is nothing to upload or check. */
export const FACE_PARTS = {
  style: ["short", "curly", "long", "bun", "bald", "scarf", "cap"],
  skin: ["#fbdcc0", "#f0c39c", "#d9a273", "#b57a4c", "#8a5a36", "#5f3b24"],
  hair: ["#2b2320", "#5b3a24", "#8c5a2e", "#d9a441", "#b5482a", "#9aa3ab"],
  colour: ["#c8202f", "#ffd23f", "#3f9b57", "#0f3d69", "#e27a3f", "#7a4fa3"],
  beard: ["none", "moustache", "beard", "both"],
  glasses: ["none", "clear", "dark"],
} as const;

export type FacePart = keyof typeof FACE_PARTS;
export type Portrait = { [P in FacePart]: (typeof FACE_PARTS)[P][number] };
export const PARTS = Object.keys(FACE_PARTS) as FacePart[];

/** Only a face made from the parts above, or null. */
export function parsePortrait(input: unknown): Portrait | null {
  if (typeof input !== "object" || input === null) return null;
  const given = input as Record<string, unknown>;
  const known = PARTS.every((part) => (FACE_PARTS[part] as readonly unknown[]).includes(given[part]));
  return known ? (Object.fromEntries(PARTS.map((part) => [part, given[part]])) as Portrait) : null;
}
