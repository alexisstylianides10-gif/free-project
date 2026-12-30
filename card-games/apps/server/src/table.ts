import { DurableObject } from "cloudflare:workers";
import { BOT_LEVELS, type BotLevel, REACTIONS, cryptoRandom } from "@cards/core";
import { games } from "./games.ts";

export interface Env {
  /** Tables opened and seats taken from one address. */
  VISITORS: RateLimit;
  TABLES: DurableObjectNamespace<Table>;
}

/** `body` is JSON text that is safe to send to the player who asked. */
export interface Reply {
  status: number;
  body: string;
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
}
type Chair = { kind: "free" } | { kind: "bot" } | Person;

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
  /** The game before this one, for people still looking back at it. Just as secret. */
  previous: { version: number } | null;
  /** How many games have started at this table. */
  round: number;
  /** Grows with every change, so a late message never replaces a newer one. */
  revision: number;
  touched: number;
}

/** A table nobody has touched for this long is deleted. */
const KEEP_FOR = 7 * 24 * 60 * 60 * 1000;
/** Someone who lost the connection gets this long before a bot moves for them. */
const GRACE = 45 * 1000;
/** Browsers ping every 15 s, or once a minute in the background. Silence longer than this is a dead line. */
const SILENCE = 90 * 1000;
const MAX_NAME = 16;
/** One reaction from each person in this time. */
const REACTION_GAP = 1000;

/** The WebSocket sub-protocol. The token travels beside it, so it never appears in a URL or log. */
export const LIVE = "cards.live";

const reply = (status: number, body: unknown): Reply => ({ status, body: JSON.stringify(body) });

async function digest(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const seatOf = (table: Stored, hash: string) => table.chairs.findIndex((c) => c.kind === "person" && c.hash === hash);

/** A name that is safe to show: one line, no invisible characters, not too long. */
function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.normalize("NFC").replace(/\s/gu, " ").replace(/\p{C}/gu, "").replace(/ +/g, " ").trim();
  return [...text].slice(0, MAX_NAME).join("").trim() || null;
}

/**
 * One table. It is the only place that holds the cards, and it handles one
 * request at a time, so two moves can never be applied to the same state.
 */
export class Table extends DurableObject<Env> {
  /** Only in memory: losing it costs nothing. */
  #reacted = new Map<string, number>();

  #load = () => this.ctx.storage.get<Stored>("table");

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Stores the table, shows everyone their own view, and sets the clock for what comes next. */
  async #save(table: Stored) {
    table.revision++;
    table.touched = Date.now();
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

  /** The earliest moment a bot may make the next move, or null if only a person can. */
  #botMoveAt(table: Stored): number | null {
    const rules = games.get(table.game)!;
    const seat = table.state && rules.toAct(table.state);
    if (seat === null) return null;
    const chair = table.chairs[seat]!;
    const paused = Date.now() + rules.pause(table.state!);
    if (chair.kind === "bot") return paused;
    // Nobody is kept waiting: the game rests until its player comes back.
    if (chair.kind === "free" || !table.chairs.some((c) => c !== chair && c.kind === "person" && this.#isHere(table, c))) return null;
    return Math.max(paused, this.#dueAt(table, chair));
  }

  #nextAlarm = (table: Stored) => Math.min(table.touched + KEEP_FOR, this.#botMoveAt(table) ?? Infinity);

  #view(table: Stored, seat: number) {
    return {
      seat,
      revision: table.revision,
      friends: table.friends,
      round: table.round,
      level: table.level,
      options: table.options,
      players: table.chairs.map((c) => (c.kind === "person" ? { kind: c.kind, name: c.name, host: c.host, here: this.#isHere(table, c) } : { kind: c.kind })),
      view: table.state && games.get(table.game)!.viewFor(table.state, seat),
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
    table.previous = table.state;
    table.state = games.get(table.game)!.create(table.options, cryptoRandom);
    table.round++;
  }

  async open(input: { game: string; options?: unknown; bots?: unknown; friends?: unknown }): Promise<Reply> {
    if (await this.#load()) return reply(409, { code: "tableExists" });
    const rules = games.get(input.game);
    if (!rules) return reply(400, { code: "unknownGame" });
    const parsed = rules.parseOptions(input.options);
    if (!parsed.ok) return reply(400, { code: parsed.code });
    const level = BOT_LEVELS.find((l) => l === (input.bots ?? "easy"));
    if (!level) return reply(400, { code: "badBots" });
    const { friends = false } = input;
    if (typeof friends !== "boolean") return reply(400, { code: "badRequest" });
    await this.#save({
      game: input.game,
      options: parsed.value,
      friends,
      level,
      // The person who opens the table takes the first seat.
      chairs: Array.from({ length: rules.seats }, (_, seat) => ({ kind: friends || seat === 0 ? "free" : "bot" })),
      state: null,
      previous: null,
      round: 0,
      revision: 0,
      touched: 0,
    });
    return reply(201, {});
  }

  /** What someone with the link may know before they sit down. */
  async invite(): Promise<Reply> {
    const table = await this.#load();
    if (!table?.friends) return reply(404, { code: "noTable" });
    return reply(200, {
      names: table.chairs.flatMap((c) => (c.kind === "person" ? [c.name] : [])),
      started: table.state !== null,
      full: table.chairs.every((c) => c.kind === "person"),
    });
  }

  async join(wanted: unknown): Promise<Reply> {
    const token = crypto.randomUUID() + crypto.randomUUID();
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const name = table.friends ? cleanName(wanted) : "";
    if (name === null) return reply(400, { code: "badName" });

    const { chairs } = table;
    const same = (c: Chair) => c.kind === "person" && c.name.toLocaleLowerCase() === name.toLocaleLowerCase();
    // Someone who came back in another browser has no token. Their name and the
    // secret link give them their seat back, once a bot would be moving for them.
    let seat = table.friends ? chairs.findIndex((c) => same(c) && c.kind === "person" && this.#dueAt(table, c) <= Date.now()) : -1;
    if (seat === -1) seat = chairs.findIndex((c) => c.kind === "free");
    if (seat === -1 && table.friends) seat = chairs.findIndex((c) => c.kind === "bot");
    if (seat === -1) return reply(409, { code: "tableFull" });

    const before = chairs[seat]!;
    const host = before.kind === "person" ? before.host : !chairs.some((c) => c.kind === "person");
    chairs[seat] = { kind: "person", hash, name, host, left: Date.now() };
    if (!table.friends) this.#deal(table);
    await this.#save(table);
    return reply(200, { token, ...this.#view(table, seat) });
  }

  async look(token: string): Promise<Reply> {
    const entered = await this.#enter(token);
    return entered.refused ?? reply(200, this.#view(entered.table, entered.seat));
  }

  /** Moves to a free seat before the game. The host may also change places with someone. */
  async sit(token: string, to: unknown): Promise<Reply> {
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
  }

  /** The host starts the first game and bots take the empty seats. After that anyone may start the next. */
  async start(token: string): Promise<Reply> {
    const entered = await this.#enter(token);
    if (entered.refused) return entered.refused;
    const { table, seat } = entered;
    if (table.state && !games.get(table.game)!.isOver(table.state)) return reply(409, { code: "alreadyStarted" });
    if (!table.state && !(table.chairs[seat] as Person).host) return reply(403, { code: "notHost" });
    table.chairs = table.chairs.map((c) => (c.kind === "free" ? { kind: "bot" } : c));
    this.#deal(table);
    await this.#save(table);
    return reply(200, this.#view(table, seat));
  }

  /** Gives up the seat for good. A bot plays on, until someone with the link takes over. */
  async leave(token: string): Promise<Reply> {
    const entered = await this.#enter(token);
    if (entered.refused) return entered.refused;
    const { table, seat } = entered;
    const { hash, host } = table.chairs[seat] as Person;
    table.chairs[seat] = { kind: table.state ? "bot" : "free" };
    for (const socket of this.ctx.getWebSockets(hash)) socket.close(4001, "left");
    const people = table.chairs.filter((c) => c.kind === "person");
    if (people.length === 0) await this.#delete();
    else {
      if (host) (people.find((p) => this.#isHere(table, p)) ?? people[0]!).host = true;
      await this.#save(table);
    }
    return reply(200, {});
  }

  /** Shows everyone a reaction. It is not stored, so it is gone once seen. */
  async react(token: string, wanted: unknown): Promise<Reply> {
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
  }

  /** Help comes from the server, which works it out from only what this player knows. */
  async hint(token: string): Promise<Reply> {
    const entered = await this.#enter(token);
    if (entered.refused) return entered.refused;
    const { table, seat } = entered;
    if (!table.state) return reply(409, { code: "notStarted" });
    // Against other people, a hint would be cheating.
    if (table.chairs.filter((c) => c.kind === "person").length > 1) return reply(403, { code: "noHints" });
    const hint = games.get(table.game)!.hint(table.state, seat, cryptoRandom);
    return hint ? reply(200, { version: table.state.version, hint }) : reply(409, { code: "notYourTurn" });
  }

  async review(token: string, round: number, hand: number): Promise<Reply> {
    const entered = await this.#enter(token);
    if (entered.refused) return entered.refused;
    const { table, seat } = entered;
    // A finished hand never changes, so its review is worked out once.
    const key = `review:${round}:${seat}:${hand}`;
    let review = await this.ctx.storage.get(key);
    if (!review) {
      const state = round === table.round ? table.state : round === table.round - 1 ? table.previous : null;
      review = (state && games.get(table.game)!.review(state, seat, hand)) ?? undefined;
      if (!review) return reply(404, { code: "noHand" });
      await this.ctx.storage.put(key, review);
    }
    return reply(200, { review });
  }

  /** The seat always comes from the token, never from what the player sends. */
  async act(token: string, body: string): Promise<Reply> {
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
    if (input?.version !== table.state.version) return reply(409, { code: "outOfDate", ...this.#view(table, seat) });

    const next = rules.apply(table.state, seat, action.value, cryptoRandom);
    if (!next.ok) return reply(422, { code: next.code });
    table.state = next.value;
    await this.#save(table);
    return reply(200, this.#view(table, seat));
  }

  /** Opens the live connection that pushes this player's view after every move. */
  override async fetch(request: Request): Promise<Response> {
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
    (table.chairs[seat] as Person).left = null;
    await this.#save(table);
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": LIVE } });
  }

  /** Moves are sent as normal requests, so nothing a socket says matters. */
  override webSocketMessage() {}

  override async webSocketClose(socket: WebSocket) {
    const { hash } = socket.deserializeAttachment() as { hash: string };
    const table = await this.#load();
    const chair = table?.chairs[seatOf(table, hash)];
    if (!table || chair?.kind !== "person") return;
    // They may already be back on a new connection.
    if (this.#socketsOf(hash).some((s) => s !== socket)) return;
    chair.left = Date.now();
    await this.#save(table);
  }

  override webSocketError(socket: WebSocket) {
    return this.webSocketClose(socket);
  }

  /** A bot is due to move, someone may have lost the connection, or the table has been idle too long. */
  override async alarm() {
    const table = await this.#load();
    if (!table) return;
    if (Date.now() >= table.touched + KEEP_FOR) return this.#delete();
    const rules = games.get(table.game)!;
    const seat = table.state && rules.toAct(table.state);
    const chair = seat === null ? undefined : table.chairs[seat];
    const standIn = chair?.kind === "person" && this.#botMoveAt(table) !== null && this.#dueAt(table, chair) <= Date.now();
    if (seat === null || (chair?.kind !== "bot" && !standIn)) {
      await this.ctx.storage.setAlarm(this.#nextAlarm(table));
      return;
    }
    const action = rules.botAction(table.state!, seat, table.level, cryptoRandom);
    const next = rules.apply(table.state!, seat, action, cryptoRandom);
    if (!next.ok) throw new Error(`${table.level} bot made an illegal move: ${next.code}`);
    table.state = next.value;
    await this.#save(table);
  }
}
