import type { z } from "zod";
import type { Area, Citation, ClientAction, Level, User } from "../shared";
import type { Service } from "../google/oauth";

export interface ToolContext {
  env: Env;
  user: User;
  conversationId: string;
  /** True once this run has read content written by third parties (email, web, calendar invites). */
  tainted: boolean;
  /** Pages the model cited so far in this run. */
  citations: Citation[];
  /** Offers something for the user to tap on their own device. */
  offer(action: ClientAction): void;
  /** Whether what is offered opens without a tap: the user spoke to their iPhone, and its shortcut opens it. */
  opensItself?: boolean;
}

export interface Tool<S extends z.ZodType = z.ZodType> {
  name: string;
  area: Area;
  /** 1 read, 2 prepare (drafts and JARVIS's own records), 3 execute (affects the outside world or destroys data) */
  level: Exclude<Level, 0>;
  /** Shown to the user while it runs. */
  label: string;
  description: string;
  schema: S;
  requires?: Service;
  /** Results contain text written by third parties. */
  untrusted?: boolean;
  /** Results are private to the user. Google services always are. */
  private?: boolean;
  /** When this returns a summary the call is held until the user approves it. */
  confirm?(args: z.infer<S>, ctx: ToolContext): Promise<Confirmation | null> | Confirmation | null;
  run(args: z.infer<S>, ctx: ToolContext): Promise<unknown>;
}
export interface Confirmation { title: string; details: { label: string; value: string }[] }

/** Keeps `args` typed inside each definition while the registry stores them uniformly. */
export const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

/** An error whose message is safe and useful to show to the model and user. */
export class ToolError extends Error {}
