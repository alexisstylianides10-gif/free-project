import type { Portrait } from "@cards/core";
import { Accounts, type Answer, type GameRating, type Me, type PastGame, type PlayerCard, type Social, type Stat } from "./accounts.ts";

const face = (style: Portrait["style"], colour: Portrait["colour"], more: Partial<Portrait> = {}): Portrait => ({ style, colour, skin: "#f0c39c", hair: "#5b3a24", beard: "none", glasses: "none", ...more });
const MARIA: PlayerCard = { username: "maria_k", name: "Μαρία", face: face("curly", "#7a4fa3") };
const GIORGOS: PlayerCard = { username: "giorgos77", name: "Giorgos", face: face("short", "#3f9b57", { beard: "both", hair: "#2b2320" }) };
const STELIOS: PlayerCard = { username: "stelios", name: "Στέλιος", face: face("cap", "#0f3d69", { glasses: "clear", hair: "#9aa3ab" }) };
const STATS: Stat[] = [
  { game: "pilotta", versus: "people", played: 24, won: 14, streak: 2, best: 5 },
  { game: "xeri", versus: "people", played: 9, won: 4, streak: 0, best: 3 },
  { game: "agonia", versus: "bots", played: 6, won: 3, streak: 1, best: 2 },
];

const RATINGS: GameRating[] = [
  { game: "pilotta", value: 1614, provisional: false, played: 24 },
  { game: "xeri", value: 1478, provisional: true, played: 6 },
];

/** Accounts that exist only until the page is closed, for previews without a server. */
export function pretendAccounts(): Accounts {
  let me: Me | null = null;
  const social: Social = { friends: [GIORGOS], asking: [STELIOS], asked: [], invitations: [] };
  const known = [MARIA, GIORGOS, STELIOS];
  const sample = (): Me => ({ ...MARIA, language: "el", since: "2027-01", passkeys: [{ id: "a", added: Date.now() }], google: false, recovery: true });
  const past = (): PastGame[] =>
    [[0, "pilotta"], [1, "xeri"], [2, "pilotta"]].map(([n, game]) => ({
      id: `P.${n}`, game: game as string, at: Date.now() - (n as number) * 86_400_000 - 3_600_000, level: "medium", seat: 0, teams: [0, 1, 0, 1],
      places: n === 1 ? [2, 1, 2, 1] : [1, 2, 1, 2], ...(n === 0 && { change: [1602, 1614] as [number, number] }), scores: n === 1 ? [84, 103, 84, 103] : [312, 188, 312, 188],
      players: [{ kind: "account", ...MARIA }, { kind: "account", ...GIORGOS }, { kind: "bot" }, { kind: n === 2 ? "deleted" : "guest" }],
    }));

  const answer = (method: string, path: string, body: any): Answer => {
    const [, area, what, more] = path.split("/");
    const ok = (more: object = {}) => ({ status: 200, ...more });
    if (area === "players") {
      const who = me?.username.toLowerCase() === what!.toLowerCase() ? me : known.find((k) => k.username === what!.toLowerCase());
      if (!who) return { status: 404, code: "noPlayer" };
      if (more) return ok({ games: past() });
      const has = (list: PlayerCard[]) => list.some((p) => p.username === who.username);
      return ok({ ...who, since: "2027-01", stats: me?.passkeys[0]?.id === "new" && who === me ? [] : STATS, ratings: me?.passkeys[0]?.id === "new" && who === me ? [] : RATINGS, relation: who === me ? "me" : has(social.friends) ? "friend" : has(social.asking) ? "asksYou" : has(social.asked) ? "asked" : "none" });
    }
    if (area === "friends") {
      if (method === "GET") return me ? ok(social) : { status: 401, code: "signedOut" };
      const who = known.find((k) => k.username === String(body.username).toLowerCase());
      if (!who) return { status: 404, code: "noPlayer" };
      if (who.username === me?.username) return { status: 400, code: "thatIsYou" };
      const without = (list: PlayerCard[]) => list.filter((p) => p !== who);
      const friend = what === "accept" || (what === "ask" && social.asking.includes(who));
      if (what === "invite" || (what === "ask" && social.friends.includes(who))) return ok({ relation: "friend" });
      Object.assign(social, { friends: without(social.friends), asking: without(social.asking), asked: without(social.asked) });
      if (friend) social.friends = [...social.friends, who];
      else if (what === "ask") social.asked = [...social.asked, who];
      return ok({ relation: friend ? "friend" : what === "ask" ? "asked" : "none" });
    }
    const code = "PREVI-EWK9X-7MNPQ-R2STV";
    switch (what) {
      case undefined:
        return ok({ me, google: true });
      case "challenge":
        return known.some((k) => k.username === body.username?.toLowerCase()) ? { status: 409, code: "usernameTaken" } : ok({ challenge: "", user: "", passkeys: [] });
      case "signup":
        me = { ...sample(), username: body.username, name: body.name, face: body.face, language: body.language, passkeys: [{ id: "new", added: Date.now() }] };
        return ok({ me, code });
      case "signin":
        me = sample();
        return ok({ me });
      case "recover":
        me = sample();
        return ok({ me, code });
      case "profile":
        me = { ...me!, ...body };
        return ok({ me });
      case "passkeys":
        me = { ...me!, passkeys: [...me!.passkeys, { id: String(Date.now()), added: Date.now() }] };
        return ok({ me });
      case "remove-way-in":
        if (me!.passkeys.length < 2) return { status: 409, code: "lastWayIn" };
        me = { ...me!, passkeys: me!.passkeys.filter((p) => p.id !== body.id) };
        return ok({ me });
      case "recovery-code":
        return ok({ me, code });
      case "data":
        return ok({ account: me, stats: STATS });
      default:
        me = null;
        return ok();
    }
  };
  const keys = { create: async () => ({}), get: async () => ({ id: "" }) };
  const accounts = new Accounts(async (method, path, body) => {
    await new Promise((done) => setTimeout(done, 150));
    return answer(method, path, body ?? {});
  }, keys, true);
  // There is no Google in a preview, so this just signs in.
  accounts.goToGoogle = async () => {
    me = { ...(me ?? sample()), google: true };
    return { me };
  };
  return accounts;
}
