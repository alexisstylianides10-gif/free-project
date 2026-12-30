import type { Reaction } from "@cards/core";
import { RatingChanges } from "./Ranked.tsx";
import { FACES, ReactionRow, type Said } from "./Reactions.tsx";
import type { Strings } from "./strings.ts";
import type { Screen } from "./table.ts";
import { company } from "./table-hooks.ts";

/** For the sheet after a hand among friends: who has won how often, and a word to each other. */
export function Company({ screen, names, said, onReact, t }: { screen: Screen<unknown>; names: string[]; said: Said; onReact: (r: Reaction) => void; t: Strings }) {
  if (!company(screen)) return <RatingChanges screen={screen} t={t} />;
  return (
    <>
      <RatingChanges screen={screen} t={t} />
      {screen.wins && screen.wins.some((w) => w.wins > 0) && <p class="wins">{t.winsHere} {screen.wins.map((w) => `${w.name} ${w.wins}`).join(" · ")}</p>}
      <ReactionRow t={t} onReact={onReact} />
      <p class="heard" role="status">{Object.entries(said).map(([seat, r]) => `${names[Number(seat)]}: ${FACES[r]} ${t.reactions[r]}`).join("  ")}</p>
    </>
  );
}
