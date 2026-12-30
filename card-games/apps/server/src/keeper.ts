import { DurableObject } from "cloudflare:workers";
import { DAY, type Env } from "./env.ts";
import { tidy } from "./players.ts";

/**
 * Cleans the database once a week. There is only one. It has its own alarm,
 * because a free Cloudflare account has just five scheduled jobs for everything.
 */
export class Keeper extends DurableObject<Env> {
  /** Called when someone signs up, since before that there is nothing to clean. */
  async wake() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 7 * DAY);
  }

  override async alarm() {
    // First of all the next one, so that a week with a problem does not end it.
    await this.ctx.storage.setAlarm(Date.now() + 7 * DAY);
    await tidy(this.env);
  }
}

export const keeper = (env: Env) => env.KEEPER.getByName("keeper");
