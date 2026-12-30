import { FACE_PARTS, type FacePart, PARTS, type Portrait } from "@cards/core";
import type { AccountWords } from "./account-words.ts";
import { Face, type Look, type Mood } from "./Face.tsx";

export function lookOf({ style, skin, hair, colour, beard, glasses }: Portrait): Look {
  return { style, skin, hair, colour, moustache: beard === "moustache" || beard === "both", beard: beard === "beard" || beard === "both", ...(glasses !== "none" && { glasses }) };
}

export const PortraitFace = ({ face, mood }: { face: Portrait; mood?: Mood }) => <Face look={lookOf(face)} mood={mood ?? "calm"} />;

/** Someone at a table: their own face, or a guest's first letter. */
export const PersonFace = ({ name, face, mood }: { name: string; face?: Portrait | undefined; mood?: Mood }) =>
  face ? <PortraitFace face={face} {...(mood && { mood })} /> : <span class="initial" aria-hidden="true">{[...name][0]}</span>;

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
export function randomPortrait(): Portrait {
  const face = Object.fromEntries(PARTS.map((part) => [part, pick<string>(FACE_PARTS[part])])) as Portrait;
  // A sensible start. In the editor everything goes with everything.
  return { ...face, beard: Math.random() < 0.6 || ["long", "bun", "scarf"].includes(face.style) ? "none" : face.beard, glasses: Math.random() < 0.6 ? "none" : face.glasses };
}

const COLOURS: readonly FacePart[] = ["skin", "hair", "colour"];

/** Puts a face together. Every choice shows what it does to your own face. */
export function FaceEditor({ face, x, onFace }: { face: Portrait; x: AccountWords; onFace: (face: Portrait) => void }) {
  return (
    <div class="face-editor">
      <div class="face-now">
        <PortraitFace face={face} mood="happy" />
        <button type="button" class="plain" onClick={() => onFace(randomPortrait())}>{x.surprise}</button>
      </div>
      {PARTS.map((part) => (
        <fieldset key={part} class="face-part">
          <legend>{x.parts[part]}</legend>
          <div>
            {(FACE_PARTS[part] as readonly string[]).map((value, i) => (
              <label key={value}>
                <input type="radio" name={`face-${part}`} aria-label={x.partNumber(x.parts[part], i + 1)} checked={face[part] === value} onChange={() => onFace({ ...face, [part]: value })} />
                {COLOURS.includes(part) ? <i class="swatch" style={{ background: value }} /> : <PortraitFace face={{ ...face, [part]: value }} />}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
