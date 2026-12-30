import { DurableObject } from "cloudflare:workers";
import { BOT_LEVELS, type BotLevel, CLOCKS, type Outcome, REACTIONS, cryptoRandom } from "@cards/core";
import { type Shown, settle, walkover } from "@cards/rating";
import { digest } from "./crypto.ts";
import { type Env, type Reply, reply } from "./env.ts";
import { games } from "./games.ts";
import { cleanName } from "./names.ts";
import type { Card } from "./players.ts";
import { type Aborted, type Change, enterRanked, pauseOf, ratingIn, saveAborted } from "./ranked.ts";
import { type Result, saveResult } from "./results.ts";

/** Someone with an account. The id is secret, the card is not. */
export interface Member {
  id: string;
  card: Card;
}

interface Person {
  kind: "person";
  /** SHA-256 of the token, so stored data cannot be used to log in. */
  hash: string;
  name: string;
  /** Opened the table, or took over from the one who did. Starts the game. */
  host: boolean;
  /** When the last connection closed. */
  left: number | null;
  /** Turns in a row that a bot had to take for them. */
  missed: number;
  /** Only they can take this seat back. */
  member?: Member;
  /** In this game. Only at a ranked table. */
  rating?: Shown;
}
type Chair = { kind: "free" } | { kind: "bot" } | Person;

/** A finished game at this table. */
interface Played extends Outcome {
  round: number;
  /** Names by seat. Null for bots. */
  players: (string | null)[];
}

/** A ranked game that is being played. */
interface Match {
  /** Who sat down, by seat. They stay here when they leave. */
  seats: { user: string; name: string }[];
  /** When each of them left, or null. */
  left: (number | null)[];
  /** Who has made a move of their own. */
  moved: boolean[];
  since: number;
}
/** Why a game at a ranked table does not count, or cannot start. */
type Off = "often" | "early" | "paused" | "busy" | "notFull" | "notHere" | "accountsDown";

interface Stored {
  game: string;
  options: unknown;
  /** Friends gather first and the host starts. Otherwise one person plays bots at once. */
  friends: boolean;
  /** How well bots play, also when they stand in for someone who lost the connection. */
  level: BotLevel;
  chairs: Chair[];
  /** Null until the first game starts. Secret: never send it. */
  state: { version: number } | null;
  /** Seconds to make a move while others wait. 0 for no limit. */
  clock: number;
  /** When the last move was made. */
  movedAt: number;
  /** From when the clock of the player to move runs. Null while it does not. */
  clockFrom: number | null;
  /** The latest finished games, oldest first. Their final states are stored beside the table. */
  played: Played[];
  /** How many games have started at this table. */
  round: number;
  /** Grows with every change, so a late message never replaces a newer one. */
  revision: number;
  touched: number;
  /** Results the database does not have yet. */
  unsaved?: (Result | Aborted)[];
  /** When to try storing them, and how often that failed. */
  saveAt?: number;
  saveFailed?: number;
  /** Games here count for the rating. Everyone needs an account. */
  ranked?: boolean;
  /** The ranked game that is on. Null when this game does not count, or is over. */
  match?: Match | null;
  off?: Off | null;
  /** Set when a game ended because everyone else had left. */
  over?: Outcome | null;
  /** What the last ranked game did to the ratings. */
  changes?: ({ name: string } & Change)[] | null;
  /** Who played the last ranked game, by seat. */
  sat?: string[];
}

/** A table nobody has touched for this long is deleted. */
const KEEP_FOR = 7 * 24 * 60 * 60 * 1000;
/** Someone who lost the connection gets this long before a bot moves for them. */
const GRACE = 45 * 1000;
/** Browsers ping every 15 s, or once a minute in the background. Silence longer than this is a dead line. */
const SILENCE = 90 * 1000;
/** After missing this many turns in a row, a player is taken to be asleep and nobody waits for them. */
const ASLEEP = 2;
/** In a ranked game, this many missed turns in a row count as leaving, and so does being away this long. */
const GONE = 3;
const AWAY = 3 * 60 * 1000;
/** Seconds for each turn in a ranked game, and who plays on for someone who left. */
const RANKED_CLOCK = 30;
const RANKED_LEVEL: BotLevel = "hard";
/** Finished games kept at a table. */
const GAMES_KEPT = 20;
/** How long to wait before storing a result again: a minute, then longer each time, up to six hours. */
const retryIn = (failed: number) => Math.min(6 * 60, 2 ** failed) * 60 * 1000;
/** One reaction from each person in this time. */
const REACTION_GAP = 1000;

/** The WebSocket sub-protocol. The token travels beside it, so it never appears in a URL or log. */
export const LIVE = "cards.live";

const stateKey = (round: number) => `game:${round}`;

const seatOf = (table: Stored, hash: string) => table.chairs.findIndex((c) => c.kind === "person" && c.hash === hash);

/**
 * One table, for any game. It is the only place that holds the cards, and it
 * handles one request at a time (see #alone).
 */
export class Table extends DurableObject<Env> {
  /** Only in memory: losing it costs nothing. */
  #reacted = new Map<string, number>();

  #line: Promise<unknown> = Promise.resolve();

  /**
   * Everything that reads or changes the table waits here for its turn. Without
   * this, two requests that arrive together could both read the table before
   * either stores it, and one move or seat would be lost.
   */
  #alone<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#line.then(work);
    this.#line = turn.catch(() => {});
    return turn;
  }

  async #load(): Promise<Stored | undefined> {
    const table = await this.ctx.storage.get<Stored & { previous?: unknown }>("table");
    if (!table || table.played) return table;
    // Opened before there were clocks and a record of games.
    const { previous, ...rest } = table;
    if (previous) await this.ctx.storage.put(stateKey(table.round - 1), previous);
    if (table.state && games.get(table.game)!.outcome(table.state)) await this.ctx.storage.put(stateKey(table.round), table.state);
    for (const chair of rest.chairs) if (chair.kind === "person") chair.missed = 0;
    return { ...rest, clock: 0, movedAt: table.touched, clockFrom: null, played: [] };
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Stores the table, shows everyone their own view, and sets the alarm for what comes next. */
  async #save(table: Stored) {
    table.revision++;
    table.touched = Date.now();
    if (!this.#isAwaited(table)) table.clockFrom = null;
    else table.clockFrom ??= Math.max(table.touched, table.movedAt + games.get(table.game)!.pause(table.state!));
    await this.ctx.storage.put("table", table);
    await this.ctx.storage.setAlarm(this.#nextAlarm(table));
    for (const socket of this.ctx.getWebSockets()) this.#show(table, socket);
  }

  async #delete() {
    for (const socket of this.ctx.getWebSockets()) socket.close(4001, "tableClosed");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  #show(table: Stored, socket: WebSocket) {
    const { hash } = socket.deserializeAttachment() as { hash: string };
    const seat = seatOf(table, hash);
    if (seat === -1) return;
    try {
      socket.send(JSON.stringify(this.#view(table, seat)));
    } catch {
      // The player has gone. They get the current view when they come back.
    }
  }

  /** A replaced or broken connection can stay listed for a while after it stops being open. */
  #socketsOf = (hash: string) => this.ctx.getWebSockets(hash).filter((s) => s.readyState === WebSocket.OPEN);

  /** When a bot may move for this person, if they are not heard from before then. */
  #dueAt(table: Stored, person: Person): number {
    const sockets = this.#socketsOf(person.hash);
    if (sockets.length === 0) return (person.left ?? table.touched) + GRACE;
    const heard = sockets.map((s) => this.ctx.getWebSocketAutoResponseTimestamp(s)?.getTime() ?? (s.deserializeAttachment() as { since: number }).since);
    return Math.max(...heard) + SILENCE;
  }

  #isHere = (table: Stored, person: Person) => this.#socketsOf(person.hash).length > 0 && this.#dueAt(table, person) > Date.now();

  #outcome = (table: Stored): Outcome | null => table.over ?? (table.state && games.get(table.game)!.outcome(table.state));

  #toAct = (table: Stored): number | null => (table.state && !table.over ? games.get(table.game)!.toAct(table.state) : null);

  /** The player whose move it is, if it is a person and someone else is there waiting. */
  #isAwaited(table: Stored): Person | null {
    const seat = this.#toAct(table);
    const chair = seat === null ? undefined : table.chairs[seat];
    if (chair?.kind !== "person") return null;
    return table.chairs.some((c) => c !== chair && c.kind === "person" && this.#isHere(table, c)) ? chair : null;
  }

  /** When the time of the player to move is up. Null if no clock is running. */
  #timeUp(table: Stored): number | null {
    if (!table.clock || table.clockFrom === null) return null;
    return table.clockFrom + table.clock * 1000;
  }

  /** The earliest moment a bot may make the next move, or null if only a person can. */
  #botMoveAt(table: Stored): number | null {
    const rules = games.get(table.game)!;
    const seat = this.#toAct(table);
    if (seat === null) return null;
    const paused = table.movedAt + rules.pause(table.state!);
    if (table.chairs[seat]!.kind === "bot") return paused;
    // Nobody is kept waiting: the game rests until its player comes back.
    const person = this.#isAwaited(table);
    if (!person) return null;
    const due = person.missed >= ASLEEP ? 0 : Math.min(this.#dueAt(table, person), this.#timeUp(table) ?? Infinity);
    return Math.max(paused, due);
  }

  /** When someone else becomes the host, because the host has gone. Null while there is no need. */
  #newHostAt(table: Stored): number | null {
    const host = table.chairs.find((c) => c.kind === "person" && c.host) as Person | undefined;
    if (!host || this.#socketsOf(host.hash).length > 0 || !table.chairs.some((c) => c.kind === "person" && this.#isHere(table, c))) return null;
    return this.#dueAt(table, host);
  }

  /** Who has been away from a ranked game for longest, and when that counts as leaving. */
  #nextGone({ match, chairs, ...rest }: Stored): { seat: number; at: number } | null {
    if (!match) return null;
    const table = { match, chairs, ...rest };
    const all = chairs.flatMap((c, seat) => (c.kind === "person" ? [{ seat, at: Math.max(this.#dueAt(table, c) - GRACE, match.since) + AWAY }] : []));
    return all.sort((a, b) => a.at - b.at)[0] ?? null;
  }

  #nextAlarm = (table: Stored) =>
    Math.max(Date.now(), Math.min(table.touched + KEEP_FOR, this.#nextGone(table)?.at ?? Infinity, this.#botMoveAt(table) ?? Infinity, this.#newHostAt(table) ?? Infinity, table.unsaved?.length ? table.saveAt! : Infinity));

  /** Puts a new state on the table, and keeps a record when it ends the game. */
  async #moved(table: Stored, state: { version: number }) {
    const rules = games.get(table.game)!;
    if (rules.turnId(state) !== rules.turnId(table.state!)) table.clockFrom = null;
    table.state = state;
    table.movedAt = Date.now();
    const outcome = rules.outcome(state);
    if (!outcome) return;
    await this.#ended(table, table.match ? { ...outcome, places: settle(outcome.places, this.#teams(table), table.match.left.map((at) => at !== null)) } : outcome);
  }

  #teams = (table: Stored) => table.chairs.map((_, i) => games.get(table.game)!.teamOf(i, table.chairs.length));

  /** Writes down a game that is over. */
  async #ended(table: Stored, outcome: Outcome) {
    table.played.push({ round: table.round, ...outcome, players: table.chairs.map((c) => (c.kind === "person" ? c.name : null)) });
    table.played = table.played.slice(-GAMES_KEPT);
    this.#keepResult(table, outcome);
    await this.ctx.storage.put(stateKey(table.round), table.state);
    await this.ctx.storage.delete(stateKey(table.round - GAMES_KEPT));
  }

  #gameId = (table: Stored, round = table.round) => `${this.ctx.id.name ?? this.ctx.id}.${round}`;

  /** Takes someone out of their seat for good. A bot plays on. */
  #vacate(table: Stored, seat: number) {
    const { hash, host } = table.chairs[seat] as Person;
    table.chairs[seat] = { kind: table.state ? "bot" : "free" };
    for (const socket of this.ctx.getWebSockets(hash)) socket.close(4001, "left");
    const people = table.chairs.filter((c) => c.kind === "person");
    if (host && people.length > 0) (people.find((p) => this.#isHere(table, p)) ?? people[0]!).host = true;
  }

  /** Someone leaves a ranked game. That ends it if everyone who is still there is on one side. */
  async #forfeit(table: Stored, seat: number) {
    const match = table.match!;
    this.#vacate(table, seat);
    match.left[seat] = Date.now();
    if (!match.moved.every(Boolean)) {
      // Too early to say anything about anyone's play. It goes on as a normal game.
      table.match = null;
      table.off = "early";
      (table.unsaved ??= []).push({ aborted: this.#gameId(table), leaves: [{ user: match.seats[seat]!.user, at: match.left[seat]! }] });
      table.saveAt = Date.now();
      return;
    }
    const places = walkover(this.#teams(table), match.left.map((at) => at !== null));
    if (!places) return;
    table.over = { places, scores: [] };
    table.clockFrom = null;
    await this.#ended(table, table.over);
  }

  /** The alarm stores it, so that nobody waits for the database and nothing is lost if it is down. */
  #keepResult(table: Stored, outcome: Outcome) {
    const { game, level, chairs, match } = table;
    table.match = null;
    if (!match && !chairs.some((c) => c.kind === "person" && c.member)) return;
    const now = Date.now();
    (table.unsaved ??= []).push({
      id: this.#gameId(table),
      game, level, at: now, places: outcome.places, scores: outcome.scores,
      teams: this.#teams(table),
      seats: match ? match.seats.map(({ user }) => ({ user })) : chairs.map((c) => (c.kind !== "person" ? "bot" : c.member ? { user: c.member.id } : "guest")),
      ...(match && { left: match.left }),
    });
    if (match) table.sat = match.seats.map((s) => s.name);
    table.saveAt = now;
  }

  /** Moves results to the database. True once none are left. */
  async #storeResults(table: Stored): Promise<boolean> {
    while (table.unsaved?.length) {
      try {
        const next = table.unsaved[0]!;
        if ("aborted" in next) await saveAborted(this.env, next);
        else {
          const changes = await saveResult(this.env, next);
          if (changes) {
            table.changes = next.id === this.#gameId(table) ? changes.map((c, i) => ({ name: table.sat![i]!, ...c })) : null;
            for (const chair of table.chairs) {
              const seat = next.seats.findIndex((s) => typeof s === "object" && chair.kind === "person" && s.user === chair.member?.id);
              if (chair.kind === "person" && seat !== -1) chair.rating = { value: changes[seat]!.after, provisional: changes[seat]!.provisional };
            }
          }
        }
        table.unsaved.shift();
        table.saveFailed = 0;
      } catch (e) {
        console.error("result not stored", e);
        table.saveAt = Date.now() + retryIn(table.saveFailed ?? 0);
        table.saveFailed = (table.saveFailed ?? 0) + 1;
        return false;
      }
    }
    return true;
  }

  /** How many games each person here has won at this table, best first. */
  #wins(table: Stored) {
    const here = new Set(table.chairs.flatMap((c) => (c.kind === "person" ? [c.name] : [])));
    return [...here]
      .map((name) => ({ name, wins: table.played.filter((g) => g.players.some((p, seat) => p === name && g.places[seat] === 1)).length }))
      .sort((a, b) => b.wins - a.wins);
  }

  /** Time is sent as what is left of it, because clocks on phones differ. */
  #clock(table: Stored) {
    const timeUp = this.#timeUp(table);
    const person = this.#isAwaited(table);
    if (timeUp === null || !person || person.missed >= ASLEEP) return null;
    return { left: Math.max(0, timeUp - Date.now()), of: table.clock * 1000 };
  }

  #view(table: Stored, seat: number) {
    const rules = games.get(table.game)!;
    const outcome = this.#outcome(table);
    return {
      game: table.game,
      seat,
      revision: table.revision,
      friends: table.friends,
      round: table.round,
      level: table.level,
      options: table.options,
      players: table.chairs.map((c) => (c.kind === "person" ? { kind: c.kind, name: c.name, host: c.host, here: this.#isHere(table, c), asleep: c.missed >= ASLEEP, ...(c.member && { username: c.member.card.username, face: c.member.card.face }), ...(table.ranked && c.rating && { rating: c.rating }) } : { kind: c.kind })),
      teams: this.#teams(table),
      moveClock: table.clock,
      clock: this.#clock(table),
      outcome,
      wins: outcome && this.#wins(table),
      ranked: table.ranked ? { off: table.off ?? null, walkover: !!table.over, changes: table.changes ?? null } : null,
      view: table.state && rules.viewFor(table.state, seat),
    };
  }

  /** The table and the caller's seat, or the reply that refuses them. */
  async #enter(token: string): Promise<{ table: Stored; seat: number; refused?: undefined } | { refused: Reply }> {
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return { refused: reply(404, { code: "noTable" }) };
    const seat = seatOf(table, hash);
    return seat === -1 ? { refused: reply(401, { code: "notSeated" }) } : { table, seat };
  }

  #deal(table: Stored) {
    table.state = games.get(table.game)!.create(table.options, cryptoRandom, table.chairs.length);
    table.movedAt = Date.now();
    table.clockFrom = null;
    table.over = null;
    table.changes = null;
    table.round++;
  }

  open(input: { game: string; options?: unknown; bots?: unknown; friends?: unknown; seats?: unknown; clock?: unknown; ranked?: unknown }): Promise<Reply> {
    return this.#alone(async () => {
      if (await this.#load()) return reply(409, { code: "tableExists" });
      const rules = games.get(input.game);
      if (!rules) return reply(400, { code: "unknownGame" });
      const { ranked = false } = input;
      if (typeof ranked !== "boolean" || (ranked && input.friends !== true)) return reply(400, { code: "badRequest" });
      // A ranked game is the same for everyone, whatever was asked for.
      const parsed = rules.parseOptions(ranked ? undefined : input.options);
      if (!parsed.ok) return reply(400, { code: parsed.code });
      const level = BOT_LEVELS.find((l) => l === (input.bots ?? "easy"));
      if (!level) return reply(400, { code: "badBots" });
      const { friends = false } = input;
      const seats = rules.seats.find((n) => n === (input.seats ?? rules.seats[0]));
      const clock = CLOCKS.find((c) => c === (input.clock ?? 0));
      if (typeof friends !== "boolean" || seats === undefined || clock === undefined) return reply(400, { code: "badRequest" });
      await this.#save({
        game: input.game,
        options: parsed.value,
        friends,
        level: ranked ? RANKED_LEVEL : level,
        // The person who opens the table takes the first seat.
        chairs: Array.from({ length: seats }, (_, seat) => ({ kind: friends || seat === 0 ? "free" : "bot" })),
        state: null,
        clock: ranked ? RANKED_CLOCK : clock,
        ranked,
        movedAt: 0,
        clockFrom: null,
        played: [],
        round: 0,
        revision: 0,
        touched: 0,
      });
      return reply(201, {});
    });
  }

  /** What someone with the link may know before they sit down. */
  invite(): Promise<Reply> {
    return this.#alone(async () => {
      const table = await this.#load();
      if (!table?.friends) return reply(404, { code: "noTable" });
      return reply(200, {
        game: table.game,
        names: table.chairs.flatMap((c) => (c.kind === "person" ? [c.name] : [])),
        started: table.state !== null,
        full: table.chairs.every((c) => c.kind === "person"),
        ranked: table.ranked === true,
      });
    });
  }

  /** The game played here, if this account sits at the table and friends can come. */
  gameFor(member: string): Promise<string | null> {
    return this.#alone(async () => {
      const table = await this.#load();
      return table?.friends && table.chairs.some((c) => c.kind === "person" && c.member?.id === member) ? table.game : null;
    });
  }

  /** An account plays under its own name. A guest gives one. */
  join(wanted: unknown, member: Member | null = null): Promise<Reply> {
    return this.#alone(async () => {
      const token = crypto.randomUUID() + crypto.randomUUID();
      const hash = await digest(token);
      const table = await this.#load();
      if (!table) return reply(404, { code: "noTable" });
      if (table.ranked && !member) return reply(403, { code: "needsAccount" });
      const name = !table.friends ? "" : member ? member.card.name : cleanName(wanted);
      if (name === null) return reply(400, { code: "badName" });

      const { chairs } = table;
      const same = (c: Chair) => c.kind === "person" && !c.member && c.name.toLocaleLowerCase() === name.toLocaleLowerCase();
      // Someone who came back in another browser has no token. Their name and the
      // secret link give them their seat back, once a bot would be moving for them.
      // An account gets its own seat back at once, and nobody else can.
      let seat = member && table.friends ? chairs.findIndex((c) => c.kind === "person" && c.member?.id === member.id) : -1;
      const mine = chairs[seat];
      if (mine?.kind === "person") for (const socket of this.ctx.getWebSockets(mine.hash)) socket.close(4000, "openedElsewhere");
      let rating: Shown | null = null;
      if (table.ranked) {
        // A ranked game goes on with those who started it.
        if (seat === -1 && table.match) return reply(409, { code: "rankedRunning" });
        try {
          const minutes = seat === -1 ? await pauseOf(this.env, [member!.id]) : 0;
          if (minutes > 0) return reply(403, { code: "paused", minutes });
          rating = await ratingIn(this.env, table.game, member!.id);
        } catch (e) {
          console.error(e);
          return reply(503, { code: "accountsDown" });
        }
      }
      if (seat === -1 && table.friends && !member) seat = chairs.findIndex((c) => same(c) && c.kind === "person" && this.#dueAt(table, c) <= Date.now());
      if (seat === -1) seat = chairs.findIndex((c) => c.kind === "free");
      if (seat === -1 && table.friends) seat = chairs.findIndex((c) => c.kind === "bot");
      if (seat === -1) return reply(409, { code: "tableFull" });

      const before = chairs[seat]!;
      const host = before.kind === "person" ? before.host : !chairs.some((c) => c.kind === "person");
      chairs[seat] = { kind: "person", hash, name, host, left: Date.now(), missed: 0, ...(member && { member }), ...(rating && { rating }) };
      if (!table.friends) this.#deal(table);
      await this.#save(table);
      return reply(200, { token, ...this.#view(table, seat) });
    });
  }

  look(token: string): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      return entered.refused ?? reply(200, this.#view(entered.table, entered.seat));
    });
  }

  /** Moves to a free seat before the game. The host may also change places with someone. */
  sit(token: string, to: unknown): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      if (table.state) return reply(409, { code: "alreadyStarted" });
      const { chairs } = table;
      const me = chairs[seat] as Person;
      const target = typeof to === "number" ? chairs[to] : undefined;
      if (!target) return reply(400, { code: "badSeat" });
      if (target.kind !== "free" && !me.host) return reply(409, { code: "seatTaken" });
      chairs[seat] = target;
      chairs[to as number] = me;
      await this.#save(table);
      return reply(200, this.#view(table, to as number));
    });
  }

  /** The host starts the first game and bots take the empty seats. After that anyone may start the next. */
  start(token: string): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      if (table.state && !this.#outcome(table)) return reply(409, { code: "alreadyStarted" });
      if (!table.state && !(table.chairs[seat] as Person).host) return reply(403, { code: "notHost" });
      if (table.ranked) {
        const refused = await this.#enterRanked(table);
        // The first game waits until it can count. Later ones are played anyway, and everyone sees that they do not.
        if (refused && refused !== "often" && !table.state) return refused === "accountsDown" ? reply(503, { code: refused }) : reply(409, { code: refused });
        table.off = refused;
      }
      table.chairs = table.chairs.map((c) => (c.kind === "free" ? { kind: "bot" } : c));
      this.#deal(table);
      await this.#save(table);
      return reply(200, this.#view(table, seat));
    });
  }

  /** Makes the next game a ranked one, or says why it cannot be. */
  async #enterRanked(table: Stored): Promise<Off | null> {
    const people = table.chairs.flatMap((c) => (c.kind === "person" && c.member ? [c] : []));
    if (people.length < table.chairs.length) return "notFull";
    // Nobody should lose points in a game they do not know has started.
    if (!people.every((p) => this.#isHere(table, p))) return "notHere";
    // The last game first, since it may change what counts now.
    if (table.unsaved?.length && !(await this.#storeResults(table))) return "accountsDown";
    const seats = people.map((p) => ({ user: p.member!.id, name: p.name }));
    try {
      const entered = await enterRanked(this.env, this.#gameId(table, table.round + 1), seats.map((s) => s.user), this.#teams(table));
      if (entered !== "ok") return entered;
    } catch (e) {
      console.error(e);
      return "accountsDown";
    }
    table.match = { seats, left: seats.map(() => null), moved: seats.map(() => false), since: Date.now() };
    return null;
  }

  /** Gives up the seat for good. A bot plays on, until someone with the link takes over. */
  leave(token: string): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      if (table.match) await this.#forfeit(table, seat);
      else this.#vacate(table, seat);
      if (table.chairs.every((c) => c.kind !== "person") && !table.unsaved?.length) await this.#delete();
      else await this.#save(table);
      return reply(200, {});
    });
  }

  /** Someone who had stopped playing is back, and moves for themselves again. */
  back(token: string): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      (table.chairs[seat] as Person).missed = 0;
      await this.#save(table);
      return reply(200, this.#view(table, seat));
    });
  }

  /** The host takes someone out of the lobby. Once a game runs, bots cover for the missing. */
  remove(token: string, wanted: unknown): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      if (!(table.chairs[seat] as Person).host) return reply(403, { code: "notHost" });
      const target = typeof wanted === "number" && wanted !== seat ? table.chairs[wanted] : undefined;
      if (target?.kind !== "person") return reply(400, { code: "badSeat" });
      if (table.state) return reply(409, { code: "alreadyStarted" });
      table.chairs[wanted as number] = { kind: "free" };
      for (const socket of this.ctx.getWebSockets(target.hash)) socket.close(4001, "removed");
      await this.#save(table);
      return reply(200, this.#view(table, seat));
    });
  }

  /** Shows everyone a reaction. It is not stored, so it is gone once seen. */
  react(token: string, wanted: unknown): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      const reaction = REACTIONS.find((r) => r === wanted);
      if (!reaction || !table.friends) return reply(400, { code: "badReaction" });
      const { hash } = table.chairs[seat] as Person;
      if (Date.now() - (this.#reacted.get(hash) ?? 0) < REACTION_GAP) return reply(429, { code: "tooFast" });
      this.#reacted.set(hash, Date.now());
      // Pages opened before reactions existed take every message for a view. This number makes them skip it.
      const message = JSON.stringify({ reaction, seat, revision: -1 });
      for (const chair of table.chairs) {
        if (chair.kind !== "person") continue;
        for (const socket of this.#socketsOf(chair.hash)) socket.send(message);
      }
      return reply(200, {});
    });
  }

  async #tooManyQuestions(table: Stored, seat: number) {
    return !(await this.env.COACH.limit({ key: (table.chairs[seat] as Person).hash })).success;
  }

  /** Help comes from the server, which works it out from only what this player knows. */
  hint(token: string): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      if (!table.state) return reply(409, { code: "notStarted" });
      // Against other people, a hint would be cheating.
      if (table.match || table.chairs.filter((c) => c.kind === "person").length > 1) return reply(403, { code: "noHints" });
      if (await this.#tooManyQuestions(table, seat)) return reply(429, { code: "tooMany" });
      const hint = games.get(table.game)!.hint(table.state, seat, cryptoRandom);
      return hint ? reply(200, { version: table.state.version, hint }) : reply(409, { code: "notYourTurn" });
    });
  }

  review(token: string, round: number, hand: number): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      // A finished hand never changes, so its review is worked out once.
      const key = `review:${round}:${seat}:${hand}`;
      let review = await this.ctx.storage.get(key);
      if (!review) {
        if (await this.#tooManyQuestions(table, seat)) return reply(429, { code: "tooMany" });
        const state = round === table.round ? table.state : await this.ctx.storage.get<{ version: number }>(stateKey(round));
        review = (state && games.get(table.game)!.review(state, seat, hand)) ?? undefined;
        if (!review) return reply(404, { code: "noHand" });
        await this.ctx.storage.put(key, review);
      }
      return reply(200, { review });
    });
  }

  /** The seat always comes from the token, never from what the player sends. */
  act(token: string, body: string): Promise<Reply> {
    return this.#alone(async () => {
      const entered = await this.#enter(token);
      if (entered.refused) return entered.refused;
      const { table, seat } = entered;
      if (!table.state) return reply(409, { code: "notStarted" });

      let input: { version?: unknown; action?: unknown } | null;
      try {
        input = JSON.parse(body);
      } catch {
        return reply(400, { code: "badAction" });
      }
      const rules = games.get(table.game)!;
      const action = rules.parseAction(input?.action);
      if (!action.ok) return reply(400, { code: action.code });
      // A double tap, or a move based on an old screen.
      if (table.over || input?.version !== table.state.version) return reply(409, { code: "outOfDate", ...this.#view(table, seat) });

      const next = rules.apply(table.state, seat, action.value, cryptoRandom);
      if (!next.ok) return reply(422, { code: next.code });
      (table.chairs[seat] as Person).missed = 0;
      if (table.match) table.match.moved[seat] = true;
      await this.#moved(table, next.value);
      await this.#save(table);
      return reply(200, this.#view(table, seat));
    });
  }

  /** Opens the live connection that pushes this player's view after every move. */
  override fetch(request: Request): Promise<Response> {
    return this.#alone(async () => {
      const refuse = (status: number, code: string) => Response.json({ code }, { status });
      if (request.headers.get("upgrade") !== "websocket") return refuse(426, "needsWebSocket");
      const [protocol, token = ""] = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((s) => s.trim());
      if (protocol !== LIVE) return refuse(400, "badRequest");
      const hash = await digest(token);
      const table = await this.#load();
      if (!table) return refuse(404, "noTable");
      const seat = seatOf(table, hash);
      if (seat === -1) return refuse(401, "notSeated");

      const { 0: client, 1: server } = new WebSocketPair();
      // One live screen for each person: the newest one wins.
      for (const old of this.ctx.getWebSockets(hash)) old.close(4000, "openedElsewhere");
      server.serializeAttachment({ hash, since: Date.now() });
      this.ctx.acceptWebSocket(server, [hash]);
      Object.assign(table.chairs[seat] as Person, { left: null, missed: 0 });
      await this.#save(table);
      return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": LIVE } });
    });
  }

  /** Moves are sent as normal requests, so nothing a socket says matters. */
  override webSocketMessage() {}

  override webSocketClose(socket: WebSocket) {
    return this.#alone(async () => {
      const { hash } = socket.deserializeAttachment() as { hash: string };
      const table = await this.#load();
      const chair = table?.chairs[seatOf(table, hash)];
      if (!table || chair?.kind !== "person") return;
      // They may already be back on a new connection.
      if (this.#socketsOf(hash).some((s) => s !== socket)) return;
      chair.left = Date.now();
      await this.#save(table);
    });
  }

  override webSocketError(socket: WebSocket) {
    return this.webSocketClose(socket);
  }

  /** A bot is due to move, someone may have gone or run out of time, or the table has been idle too long. */
  override alarm() {
    return this.#alone(async () => {
      const table = await this.#load();
      if (!table) return;
      const now = Date.now();
      if (now >= table.touched + KEEP_FOR) return this.#delete();
      // The same object unless a ranked game was stored.
      const { changes } = table;
      if (table.unsaved?.length && table.saveAt! <= now) {
        const stored = await this.#storeResults(table);
        if (stored && !table.chairs.some((c) => c.kind === "person")) return this.#delete();
        // Without new ratings, nothing changed for the players, and nobody is shown anything new.
        await this.ctx.storage.put("table", table);
      }

      const hostGone = (this.#newHostAt(table) ?? Infinity) <= now;
      if (hostGone) {
        const people = table.chairs.filter((c) => c.kind === "person");
        const next = people.find((p) => this.#isHere(table, p))!;
        for (const person of people) person.host = person === next;
      }

      let news = hostGone || changes !== table.changes;
      for (let gone = this.#nextGone(table); gone && gone.at <= now; gone = this.#nextGone(table)) {
        await this.#forfeit(table, gone.seat);
        news = true;
      }

      const rules = games.get(table.game)!;
      const seat = this.#toAct(table);
      const chair = seat === null ? undefined : table.chairs[seat];
      const standIn = chair?.kind === "person" && (this.#botMoveAt(table) ?? Infinity) <= now;
      if (seat !== null && (chair?.kind === "bot" || standIn)) {
        const action = rules.botAction(table.state!, seat, table.level, cryptoRandom);
        const next = rules.apply(table.state!, seat, action, cryptoRandom);
        if (!next.ok) throw new Error(`${table.level} bot made an illegal move: ${next.code}`);
        if (standIn && rules.turnId(next.value) !== rules.turnId(table.state!)) chair.missed++;
        await this.#moved(table, next.value);
        if (table.match && standIn && chair.missed >= GONE) await this.#forfeit(table, seat);
      } else if (!news) {
        await this.ctx.storage.setAlarm(this.#nextAlarm(table));
        return;
      }
      await this.#save(table);
    });
  }
}
