import { DurableObject } from "cloudflare:workers";
import { BOT_LEVELS, type BotLevel, cryptoRandom } from "@cards/core";
import { games } from "./games.ts";

export interface Env {
  TABLES: DurableObjectNamespace<Table>;
}

/** `body` is JSON text that is safe to send to the player who asked. */
export interface Reply {
  status: number;
  body: string;
}

interface Stored {
  game: string;
  options: unknown;
  /** SHA-256 of each seat's token, so stored data cannot be used to log in. */
  seats: (string | null)[];
  /** Level of the bot in each seat, or null where a person sits. */
  bots: (BotLevel | null)[];
  /** Null until every seat is taken. Secret: never send it. */
  state: { version: number } | null;
}

/** A table nobody has touched for this long is deleted. */
const KEEP_FOR = 7 * 24 * 60 * 60 * 1000;

/** The WebSocket sub-protocol. The token travels beside it, so it never appears in a URL or log. */
export const LIVE = "cards.live";

const reply = (status: number, body: unknown): Reply => ({ status, body: JSON.stringify(body) });

async function digest(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * One table. It is the only place that holds the cards, and it handles one
 * request at a time, so two moves can never be applied to the same state.
 */
export class Table extends DurableObject<Env> {
  #load = () => this.ctx.storage.get<Stored>("table");

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Stores the table, shows everyone their own view, and sets the clock for what comes next. */
  async #save(table: Stored) {
    await this.ctx.storage.put("table", table);
    const wait = this.#botSeat(table) === null ? KEEP_FOR : games.get(table.game)!.pause(table.state!);
    await this.ctx.storage.setAlarm(Date.now() + wait);
    for (const socket of this.ctx.getWebSockets()) this.#show(table, socket);
  }

  #show(table: Stored, socket: WebSocket) {
    const { seat } = socket.deserializeAttachment() as { seat: number };
    try {
      socket.send(JSON.stringify(this.#view(table, seat)));
    } catch {
      // The player has gone. They get the current view when they come back.
    }
  }

  /** The bot that has to move now, if any. */
  #botSeat(table: Stored): number | null {
    if (!table.state) return null;
    const seat = games.get(table.game)!.toAct(table.state);
    return seat !== null && table.bots[seat] ? seat : null;
  }

  #view(table: Stored, seat: number) {
    return {
      seat,
      seated: table.seats.filter((s, i) => s !== null || table.bots[i]).length,
      bots: table.bots,
      view: table.state && games.get(table.game)!.viewFor(table.state, seat),
    };
  }

  async open(game: string, options: unknown, bots: unknown): Promise<Reply> {
    if (await this.#load()) return reply(409, { code: "tableExists" });
    const rules = games.get(game);
    if (!rules) return reply(400, { code: "unknownGame" });
    const parsed = rules.parseOptions(options);
    if (!parsed.ok) return reply(400, { code: parsed.code });
    const level = BOT_LEVELS.find((l) => l === bots) ?? null;
    if (bots !== undefined && level === null) return reply(400, { code: "badBots" });
    await this.#save({
      game,
      options: parsed.value,
      seats: Array(rules.seats).fill(null),
      // The person who opens the table takes the first seat.
      bots: Array.from({ length: rules.seats }, (_, seat) => (seat === 0 ? null : level)),
      state: null,
    });
    return reply(201, {});
  }

  async join(): Promise<Reply> {
    const token = crypto.randomUUID() + crypto.randomUUID();
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const free = (s: string | null, i: number) => s === null && !table.bots[i];
    const seat = table.seats.findIndex(free);
    if (seat === -1) return reply(409, { code: "tableFull" });
    table.seats[seat] = hash;
    if (!table.seats.some(free)) table.state = games.get(table.game)!.create(table.options, cryptoRandom);
    await this.#save(table);
    return reply(200, { token, ...this.#view(table, seat) });
  }

  async look(token: string): Promise<Reply> {
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const seat = table.seats.indexOf(hash);
    return seat === -1 ? reply(401, { code: "notSeated" }) : reply(200, this.#view(table, seat));
  }

  /** Help comes from the server, which works it out from only what this player knows. */
  async hint(token: string): Promise<Reply> {
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const seat = table.seats.indexOf(hash);
    if (seat === -1) return reply(401, { code: "notSeated" });
    if (!table.state) return reply(409, { code: "notStarted" });
    // Against other people, a hint would be cheating.
    if (table.bots.filter((b) => b === null).length > 1) return reply(403, { code: "noHints" });
    const hint = games.get(table.game)!.hint(table.state, seat, cryptoRandom);
    return hint ? reply(200, { version: table.state.version, hint }) : reply(409, { code: "notYourTurn" });
  }

  async review(token: string, hand: number): Promise<Reply> {
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const seat = table.seats.indexOf(hash);
    if (seat === -1) return reply(401, { code: "notSeated" });
    // A finished hand never changes, so its review is worked out once.
    const key = `review:${seat}:${hand}`;
    let review = await this.ctx.storage.get(key);
    if (!review) {
      review = (table.state && games.get(table.game)!.review(table.state, seat, hand)) ?? undefined;
      if (!review) return reply(404, { code: "noHand" });
      await this.ctx.storage.put(key, review);
    }
    return reply(200, { review });
  }

  /** The seat always comes from the token, never from what the player sends. */
  async act(token: string, body: string): Promise<Reply> {
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const seat = table.seats.indexOf(hash);
    if (seat === -1) return reply(401, { code: "notSeated" });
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
    const seat = table.seats.indexOf(hash);
    if (seat === -1) return refuse(401, "notSeated");

    const { 0: client, 1: server } = new WebSocketPair();
    // One live screen for each seat: the newest one wins.
    for (const old of this.ctx.getWebSockets(String(seat))) old.close(4000, "openedElsewhere");
    this.ctx.acceptWebSocket(server, [String(seat)]);
    server.serializeAttachment({ seat });
    this.#show(table, server);
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": LIVE } });
  }

  /** Moves are sent as normal requests, so nothing a socket says matters. */
  override webSocketMessage() {}

  /** Either a bot is due to move, or the table has been idle too long. */
  override async alarm() {
    const table = await this.#load();
    if (!table) return;
    const seat = this.#botSeat(table);
    if (seat === null) {
      for (const socket of this.ctx.getWebSockets()) socket.close(4001, "tableClosed");
      await this.ctx.storage.deleteAll();
      return;
    }
    const rules = games.get(table.game)!;
    const action = rules.botAction(table.state!, seat, table.bots[seat]!, cryptoRandom);
    const next = rules.apply(table.state!, seat, action, cryptoRandom);
    if (!next.ok) throw new Error(`${table.bots[seat]} bot made an illegal move: ${next.code}`);
    table.state = next.value;
    await this.#save(table);
  }
}
