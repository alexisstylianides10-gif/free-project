import { DurableObject } from "cloudflare:workers";
import { cryptoRandom } from "@cards/core";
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
  /** Null until every seat is taken. Secret: never send it. */
  state: { version: number } | null;
}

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
  #save = (table: Stored) => this.ctx.storage.put("table", table);

  #view(table: Stored, seat: number) {
    return {
      seat,
      seated: table.seats.filter((s) => s !== null).length,
      view: table.state && games.get(table.game)!.viewFor(table.state, seat),
    };
  }

  async open(game: string, options: unknown): Promise<Reply> {
    if (await this.#load()) return reply(409, { code: "tableExists" });
    const rules = games.get(game);
    if (!rules) return reply(400, { code: "unknownGame" });
    const parsed = rules.parseOptions(options);
    if (!parsed.ok) return reply(400, { code: parsed.code });
    await this.#save({ game, options: parsed.value, seats: Array(rules.seats).fill(null), state: null });
    return reply(201, {});
  }

  async join(): Promise<Reply> {
    const token = crypto.randomUUID() + crypto.randomUUID();
    const hash = await digest(token);
    const table = await this.#load();
    if (!table) return reply(404, { code: "noTable" });
    const seat = table.seats.indexOf(null);
    if (seat === -1) return reply(409, { code: "tableFull" });
    table.seats[seat] = hash;
    if (!table.seats.includes(null)) table.state = games.get(table.game)!.create(table.options, cryptoRandom);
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
}
