/** Glicko-2 for two players, partners, and three or four on their own. The reasons are in RATINGS.md. */

export interface Rating {
  rating: number;
  /** How unsure we are. The true strength is probably within twice this. */
  rd: number;
  /** How much the results jump around. */
  vol: number;
}
export interface Rated extends Rating {
  /** Different opponents so far. */
  rivals: number;
  /** When the last ranked game ended. */
  at: number;
}

export const START: Readonly<Rating> = { rating: 1500, rd: 350, vol: 0.06 };
export const newcomer = (at: number): Rated => ({ ...START, rivals: 0, at });

const SCALE = 173.7178;
const TAU = 0.5;
const LOWEST = 100;
/** Someone who does not play becomes a little less certain this often. */
const IDLE_STEP = 5 * 24 * 60 * 60 * 1000;
const SURE = 110;
const ENOUGH_RIVALS = 5;

/** What a result says about one player: against whom, how it ended, and how much it counts. */
interface Duel {
  /** My strength minus theirs, on Glicko's inner scale. */
  ahead: number;
  /** How unsure we are of everyone else in the comparison. */
  phi: number;
  score: number;
  /** My share of the result: 1 when I play alone. */
  share: number;
  weight: number;
}

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / Math.PI ** 2);

/** One rating period, as in Glickman's paper. */
export function update(old: Rating, duels: readonly Duel[]): Rating {
  const phi = old.rd / SCALE;
  let information = 0;
  let pull = 0;
  for (const d of duels) {
    const G = g(d.phi);
    const expected = 1 / (1 + Math.exp(-G * d.ahead));
    information += d.weight * d.share ** 2 * G ** 2 * expected * (1 - expected);
    pull += d.weight * d.share * G * (d.score - expected);
  }
  if (information === 0) return old;
  const vol = newVolatility(old.vol, phi, 1 / information, pull / information);
  const after = 1 / Math.sqrt(1 / (phi ** 2 + vol ** 2) + information);
  return {
    rating: Math.max(LOWEST, old.rating + SCALE * after ** 2 * pull),
    rd: Math.min(START.rd, SCALE * after),
    vol,
  };
}

/** Step 5 of the paper. */
function newVolatility(vol: number, phi: number, v: number, delta: number) {
  const a = Math.log(vol ** 2);
  const f = (x: number) => {
    const e = Math.exp(x);
    const q = phi ** 2 + v + e;
    return (e * (delta ** 2 - q)) / (2 * q ** 2) - (x - a) / TAU ** 2;
  };
  let A = a;
  let B: number;
  if (delta ** 2 > phi ** 2 + v) B = Math.log(delta ** 2 - phi ** 2 - v);
  else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  // It takes a handful of steps. The limit only guards against a mistake.
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) [A, fA] = [B, fB];
    else fA /= 2;
    [B, fB] = [C, fC];
  }
  return Math.exp(A / 2);
}

/** Someone who has not played for a while is less certain. */
export function rested<T extends Rated>(old: T, now: number): T {
  const steps = Math.max(0, now - old.at) / IDLE_STEP;
  return { ...old, rd: Math.min(START.rd, SCALE * Math.sqrt((old.rd / SCALE) ** 2 + old.vol ** 2 * steps)) };
}

/** Shown with a question mark: too few games, too few opponents, or away for long. */
export const isProvisional = (rated: Rated, now: number) => rested(rated, now).rd > SURE || rated.rivals < ENOUGH_RIVALS;

/** What everyone may see of a rating. */
export interface Shown {
  value: number;
  provisional: boolean;
}
export const shown = (rated: Rated, now: number): Shown => ({ value: Math.round(rated.rating), provisional: isProvisional(rated, now) });

const hasPartners = (teams: readonly number[]) => new Set(teams).size < teams.length;

/**
 * The places that count. Whoever left takes the last place or, with partners,
 * a loss, whatever their seat did afterwards.
 */
export function settle(places: readonly number[], teams: readonly number[], left: readonly boolean[]): number[] {
  if (hasPartners(teams)) return places.map((place, i) => (left[i] ? 2 : place));
  const stayed = places.filter((_, i) => !left[i]);
  return places.map((place, i) => (left[i] ? 1 + stayed.length : 1 + stayed.filter((other) => other < place).length));
}

/** Set once everybody who is still there is on one side: they have won. Null while the game can go on. */
export function walkover(teams: readonly number[], left: readonly boolean[]): number[] | null {
  const sides = new Set(teams.filter((_, i) => !left[i]));
  if (sides.size > 1) return null;
  return settle(teams.map((team) => (sides.has(team) ? 1 : 2)), teams, left);
}

/**
 * New ratings by seat after a game. `places` may come from the rules or
 * from `settle`. All ratings must already be `rested`.
 */
export function rateGame<T extends Rating>(players: readonly T[], teams: readonly number[], places: readonly number[], left: readonly boolean[]): T[] {
  const seats = players.map((_, i) => i);
  const mu = players.map((p) => p.rating / SCALE);
  const phi = players.map((p) => p.rd / SCALE);

  if (!hasPartners(teams)) {
    const final = settle(places, teams, left);
    return players.map((me, i) => ({
      ...me,
      ...update(me, seats.filter((j) => j !== i).map((j) => ({
        ahead: mu[i]! - mu[j]!, phi: phi[j]!, score: compare(final[i]!, final[j]!), share: 1, weight: 2 / players.length,
      }))),
    }));
  }

  const average = (of: number[]) => of.reduce((sum, i) => sum + mu[i]!, 0) / of.length;
  return players.map((me, i) => {
    const ours = seats.filter((j) => teams[j] === teams[i]);
    const theirs = seats.filter((j) => teams[j] !== teams[i]);
    const score = left[i] ? 0 : theirs.every((j) => left[j]) ? 1 : compare(places[i]!, places[theirs.find((j) => !left[j])!]!);
    // It was not their fault.
    if (score === 0 && !left[i] && ours.some((j) => left[j])) return me;
    const others = seats.filter((j) => j !== i);
    return {
      ...me,
      ...update(me, [{
        ahead: average(ours) - average(theirs),
        phi: Math.sqrt(others.reduce((sum, j) => sum + phi[j]! ** 2, 0)) / ours.length,
        score, share: Math.SQRT1_2, weight: 1,
      }]),
    };
  });
}

const compare = (mine: number, other: number) => (mine < other ? 1 : mine === other ? 0.5 : 0);

const MINUTE = 60 * 1000;
export const DAY = 24 * 60 * MINUTE;
/** How long someone waits before the next ranked game, by how often they left in the last 24 hours. */
const PAUSES = [0, 0, 10 * MINUTE, 60 * MINUTE, DAY];

/** When someone who left at these times may play ranked games again. */
export function pausedUntil(leaves: readonly number[], now: number): number {
  const recent = leaves.filter((at) => at > now - DAY);
  if (recent.length === 0) return 0;
  return Math.max(...recent) + PAUSES[Math.min(recent.length, PAUSES.length - 1)]!;
}

/** Ranked games between the same two opponents that count in 24 hours. */
export const SAME_OPPONENT = 3;
