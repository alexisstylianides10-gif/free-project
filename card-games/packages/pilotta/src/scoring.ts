import { type Team, otherTeam } from "./play.ts";

/** RULES.md section 12. The first value of each is the approved default. */
export interface Options {
  /** Q14. Score-sheet points needed to win. */
  target: 151 | 251 | 301 | 351;
  /** Q10. Whether the bidders must also have more points than the defenders. */
  contract: "reach" | "reachAndOutscore";
  /** Q11. Who rounds up when both trick totals end in 6. */
  sixes: "bidders" | "trumpJack";
  /** Q12. What the defenders get for winning all eight tricks. */
  defenderCapot: "25" | "winsGame";
  /** Q9. Who gets the bidders' pilotta when they fail. */
  failedPilotta: "defenders" | "holder";
}

export const OPTION_VALUES = {
  target: [301, 151, 251, 351],
  contract: ["reach", "reachAndOutscore"],
  sixes: ["bidders", "trumpJack"],
  defenderCapot: ["25", "winsGame"],
  failedPilotta: ["defenders", "holder"],
} as const satisfies { [K in keyof Options]: readonly Options[K][] };

export type Multiplier = 1 | 2 | 4;

export interface HandFacts {
  bidders: Team;
  bid: number;
  multiplier: Multiplier;
  /** Exact card points per team, last trick included. They add up to 162. */
  trickPoints: readonly [number, number];
  tricksWon: readonly [number, number];
  /** Valid declarations only, so at least one of these is 0. */
  declarations: readonly [number, number];
  pilotta: Team | null;
  trumpJack: Team;
}

/** All in score-sheet points (tens). */
export interface SheetRow {
  bid: number;
  tricks: number;
  declarations: number;
  pilotta: number;
  total: number;
}

export interface HandScore {
  made: boolean;
  /** The bidders' exact points, as compared with the bid. */
  reached: number;
  capot: Team | null;
  sheet: [SheetRow, SheetRow];
  /** Set only when a defenders' capot wins the whole game (Q12). */
  winsGame: Team | null;
}

/** RULES.md section 9. */
export function scoreHand(facts: HandFacts, options: Options): HandScore {
  const { bidders, bid, multiplier, tricksWon, declarations } = facts;
  const defenders = otherTeam(bidders);
  const capot = tricksWon[0] === 8 ? 0 : tricksWon[1] === 8 ? 1 : null;
  const pilotta = (team: Team) => (facts.pilotta === team ? 20 : 0);
  const cards = (team: Team) => (capot === null ? facts.trickPoints[team] : capot === team ? 250 : 0);
  const exact = (team: Team) => cards(team) + declarations[team] + pilotta(team);

  const reached = exact(bidders);
  // Without a trick the contract has failed, however much they declared.
  const made = tricksWon[bidders] > 0 && reached >= bid && (options.contract === "reach" || reached > exact(defenders));

  const roundsSixUp = options.sixes === "bidders" ? bidders : facts.trumpJack;
  const tricks = (team: Team) => Math.floor((cards(team) + (roundsSixUp === team ? 4 : 3)) / 10);
  const row = (r: Omit<SheetRow, "total">): SheetRow => ({ ...r, total: r.bid + r.tricks + r.declarations + r.pilotta });
  const nothing = row({ bid: 0, tricks: 0, declarations: 0, pilotta: 0 });

  const sheet: [SheetRow, SheetRow] = [nothing, nothing];
  if (made && multiplier === 1) {
    for (const team of [0, 1] as const) {
      sheet[team] = row({
        bid: team === bidders ? bid / 10 : 0,
        tricks: tricks(team),
        declarations: declarations[team] / 10,
        pilotta: pilotta(team) / 10,
      });
    }
  } else {
    // One team takes everything.
    const winner = made ? bidders : defenders;
    const kept = !made && facts.pilotta === bidders && options.failedPilotta === "holder";
    sheet[winner] = row({
      bid: (bid * multiplier) / 10,
      tricks: capot === null ? 16 : 25,
      declarations: (declarations[0] + declarations[1]) / 10,
      pilotta: facts.pilotta === null || kept ? 0 : 2,
    });
    if (kept) sheet[bidders] = row({ bid: 0, tricks: 0, declarations: 0, pilotta: 2 });
  }

  const winsGame = capot === defenders && options.defenderCapot === "winsGame" ? defenders : null;
  return { made, reached, capot, sheet, winsGame };
}

/** RULES.md section 11. Null means play another hand. */
export function gameWinner(scores: readonly [number, number], target: number): Team | null {
  if (Math.max(...scores) < target || scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}
