import type { Play } from "@cards/kit";
import { useEffect, useRef, useState } from "preact/hooks";
import { CardFace, SmallCard, cardName } from "../Card.tsx";
import { useClock } from "../Clock.tsx";
import type { Mood } from "../Face.tsx";
import { FACES, type Said } from "../Reactions.tsx";
import { REGULARS } from "../regulars.ts";
import { Rich } from "../Rich.tsx";
import { play } from "../sound.ts";
import type { Language, Strings } from "../strings.ts";
import { company, useDealing, useRowLength } from "../table-hooks.ts";
import { REST, Seat, sideOf, useFlight, useRestingTrick } from "../tricks.tsx";
import { type Props, useMoves, useNews, useTurnSound } from "./hooks.ts";
import { Advice, Panel, StatusRow, Top } from "./parts.tsx";
import { type AnyAction, type Item, type Spec, type View, fill, say, sideOfSeat } from "./spec.ts";
import type { Words } from "./words.ts";

export type TableProps = Props & { spec: Spec; names: string[]; sides: string[]; said: Said; t: Strings; x: Words; language: Language };

const NO_TRICKS = { trick: [], lastTrick: null, tricksWon: [0] };

/** Keeps what has just been taken in sight for a moment. */
function useTaking(spec: Spec, view: View) {
  const last = spec.spread?.last(view) ?? null;
  const key = `${view.deal}.${spec.spread?.step(view)}`;
  const [cleared, setCleared] = useState("");
  const taken = last !== null && last.took.length > 0;
  useEffect(() => {
    if (!last) return;
    play("card");
    if (!taken) return;
    const sound = setTimeout(() => play(sideOfSeat(spec, last.seat, view.seats) === sideOfSeat(spec, view.seat, view.seats) ? "ourTrick" : "theirTrick"), 450);
    const timer = setTimeout(() => setCleared(key), REST);
    return () => { clearTimeout(timer); clearTimeout(sound); };
  }, [key]);
  return taken && cleared !== key ? last : null;
}

/** Games with tricks, and games where cards are taken from the table. */
export function Table({ screen, seat, spec, names, sides, said, t, x, language }: TableProps) {
  const { view, players, friends } = screen;
  const { moves, seats } = view;
  const mine = moves.length > 0 && view.result === null;
  const countdown = useClock(screen);
  const alone = !company(screen);
  const { notice, setNotice, busy, perform, help, asking, advice } = useMoves({ screen, seat }, t);
  const dealt = view.deal * 100 + (spec.spread ? Math.ceil(spec.spread.step(view) / (seats * (spec.id === "diloti" ? 6 : 4)) + 0.001) : 0);
  const dealing = useDealing(dealt);
  useTurnSound(mine);

  // ---- tricks
  const { trick, lastTrick, tricksWon } = spec.tricks?.of(view) ?? NO_TRICKS;
  const resting = useRestingTrick<Play>({ deal: view.deal, trick, lastTrick, tricksWon });
  const plays = resting ?? trick;
  const winner = resting ? spec.tricks!.winner(resting, view) : null;
  const bad = resting !== null && (spec.tricks!.bad?.(resting) ?? false);
  const count = tricksWon.reduce((a, b) => a + b, 0) * seats + trick.length;
  const mySide = sideOfSeat(spec, view.seat, seats);
  const ours = winner !== null && sideOfSeat(spec, winner, seats) === mySide;
  useEffect(() => {
    if (count > 0) play("card");
    if (count === 0 || winner === null) return;
    const timer = setTimeout(() => play(ours !== bad ? "ourTrick" : "theirTrick"), 450);
    return () => clearTimeout(timer);
  }, [count, view.deal]);
  const { from, target } = useFlight(plays.find((p) => p.seat === view.seat)?.card);

  // ---- cards that lie open
  const taking = useTaking(spec, view);
  const items = spec.spread?.items(view) ?? [];
  const [marked, setMarked] = useState<string[]>([]);
  const [lifted, setLifted] = useState<string | null>(null);
  useEffect(() => { setMarked([]); setLifted(null); }, [view.version]);
  // A hint puts the cards it means forward.
  useEffect(() => {
    if (!advice?.action.card) return;
    setLifted(advice.action.card);
    setMarked([]);
  }, [advice]);

  const withCard = moves.filter((m) => m.card !== undefined);
  const without = moves.filter((m) => m.card === undefined);
  const playable = new Set(withCard.map((m) => m.card!));
  const used = (action: AnyAction) => spec.spread?.used(action) ?? [];
  const same = (a: AnyAction, b: AnyAction | undefined) => JSON.stringify(a) === JSON.stringify(b);
  const rank = (m: AnyAction) => (same(m, advice?.action) ? 1000 : 0) + (m.type === "take" ? 500 : m.type === "declare" ? 100 : 0) + used(m).length;
  const all = lifted ? withCard.filter((m) => m.card === lifted).sort((a, b) => rank(b) - rank(a)) : [];
  const ways = all.filter((m) => marked.every((id) => used(m).includes(id)));

  const go = (action: AnyAction, element?: HTMLElement | null) => {
    if (element && action.card) from.current = { card: action.card, box: element.getBoundingClientRect() };
    void perform(action);
  };
  const liftedCard = useRef<HTMLButtonElement>(null);
  const tap = (card: string, element: HTMLElement) => {
    if (!mine || busy || withCard.length === 0) return;
    if (!playable.has(card)) return setNotice(x.notNow);
    if (lifted !== card) {
      setMarked([]);
      return setLifted(card);
    }
    if (ways[0]) go(ways[0], element);
  };
  const mark = (id: string) => {
    if (!lifted) return setNotice(x.pickCards);
    const next = marked.includes(id) ? marked.filter((m) => m !== id) : [...marked, id];
    if (all.some((m) => next.every((i) => used(m).includes(i)))) return setMarked(next);
    if (all.some((m) => used(m).includes(id))) return setMarked([id]);
    setNotice(x.noneFits);
  };
  const aimed = ways.length > 0 ? used(ways[0]!) : [];

  // ---- people
  const taker = winner ?? taking?.seat ?? null;
  const moodOf = (s: number): Mood => {
    if (taker !== null) return sideOfSeat(spec, taker, seats) === sideOfSeat(spec, s, seats) ? (bad ? "sad" : "happy") : "calm";
    return view.turn === s && view.result === null ? "thinking" : "calm";
  };
  const bubble = (s: number) => {
    const reaction = said[s];
    if (reaction) return <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>;
    const text = spec.says?.(view, s);
    return text && <span key={text[0]} class="bubble says"><Rich text={say(text, language)} t={t} /></span>;
  };
  const news = useNews(spec.news?.(view) ?? null);
  const mover = players[view.turn]!;
  const asked = mine ? spec.ask?.(view) : null;
  const status = view.result ? ""
    : !mine ? (mover.kind === "person" && !mover.here ? t.awayTurn(names[view.turn]!) : t.theirTurn(names[view.turn]!))
    : lifted && spec.spread && all.length > 1 ? x.pickItems
    : asked && !lifted ? say(asked, language)
    : lifted ? (withCard.some((m) => m.type === "play" || m.type === "lay") ? t.yourPlayAgain : x.again) : t.yourPlay;

  const hand = spec.sort(view.hand, view);
  const { box, length } = useRowLength(dealt);
  const rowCount = Math.max(1, Math.ceil(hand.length / length));
  const perRow = Math.ceil(hand.length / rowCount);
  const rows = Array.from({ length: rowCount }, (_, i) => hand.slice(i * perRow, (i + 1) * perRow));
  const { Middle } = spec;
  const words = (pair: readonly [string, string]) => say(pair, language);

  return (
    <main class={`game agonia shelf ${spec.id}`}>
      <Top spec={spec} view={view} sides={sides} t={t} language={language} />
      <div class={`felt seats-${seats}`}>
        {names.map((_, i) => (view.seat + i) % seats).reverse().map((s) => (
          <Seat key={s} look={REGULARS[s]!.look} mood={moodOf(s)} view={view} seat={s} name={names[s]!} player={players[s]!} friends={friends} partners={spec.pairs && seats === 4} countdown={countdown} t={t}>{bubble(s)}</Seat>
        ))}
        {Middle && <Middle view={view} words={words} />}
        {spec.tricks && (
          <div class={`trick ${winner === null ? "" : `to-${sideOf(winner, view.seat, seats)}`}`} key={resting ? "rest" : "live"}>
            {plays.map((p, i) => (
              <span
                key={p.card}
                ref={p.seat === view.seat ? target : null}
                role="img"
                aria-label={`${names[p.seat]}: ${cardName(p.card, t)}`}
                class={`card played ${sideOf(p.seat, view.seat, seats)} ${resting ? "still" : ""} ${resting && i === plays.length - 1 ? "last" : ""} ${p.seat === winner ? "winner" : ""}`}
              >
                <CardFace card={p.card} />
              </span>
            ))}
          </div>
        )}
        {spec.spread && (taking ? (
          <div class={`spread taking to-${sideOf(taking.seat, view.seat, seats)}`} key="taking" role="img" aria-label={`${names[taking.seat]}: ${[taking.card, ...taking.took].map((c) => cardName(c, t)).join(", ")}`}>
            {[taking.card, ...taking.took].map((card, i) => <span key={card} class={`card ${i === 0 ? "winner" : ""}`}><CardFace card={card} /></span>)}
          </div>
        ) : (
          <Spread items={items} fresh={spec.spread.last(view)?.card ?? null} aimed={aimed} marked={marked} onTap={mine ? mark : null} t={t} x={x} />
        ))}
        {news && (
          <div class={`splash ${sideOfSeat(spec, news.seat, seats) === mySide ? "ours" : ""}`} key={news.id} role="status">
            <strong><Rich text={say(news.title, language)} t={t} /></strong>
            <span>{news.note ? <Rich text={fill(say(news.note, language), { who: names[news.seat]! }, language)} t={t} /> : names[news.seat]}</span>
          </div>
        )}
      </div>

      <StatusRow text={notice ?? status} mine={mine} alone={alone} countdown={countdown} advice={advice} asking={asking} help={help} react={seat.react} t={t} />
      {advice && <Advice spec={spec} view={view} advice={advice} t={t} language={language} />}
      {mine && lifted && spec.spread && all.length > 1 ? (
        <div class="panel ways-panel" key={lifted}>
          {ways.map((m, i) => (
            <button key={JSON.stringify(m)} type="button" class={i === 0 ? "main" : "plain"} disabled={busy} onClick={() => go(m, liftedCard.current)}><Rich text={say(spec.move(m, view), language)} t={t} /></button>
          ))}
        </div>
      ) : mine && without.length > 0 ? (
        <Panel key={`${view.deal}.${view.version}`} spec={spec} view={view} moves={without} advice={advice} busy={busy} perform={go} t={t} x={x} language={language} />
      ) : null}

      <div class={`fan ${dealing ? "dealing" : ""}`} ref={box} role="group" aria-label={t.hand} key={dealt}>
        {rows.map((row, r) => (
          <div key={r} class="fan-row" style={{ "--n": Math.max(perRow, 6), "--c": row.length }}>
            {row.map((card, i) => (
              <button
                key={card}
                ref={lifted === card ? liftedCard : null}
                type="button"
                style={{ "--i": i }}
                class={`card ${lifted === card ? "lifted" : ""} ${advice?.action.card === card ? "advised" : ""} ${mine && withCard.length > 0 && !playable.has(card) ? "barred" : ""}`}
                aria-label={cardName(card, t)}
                aria-pressed={lifted === card}
                aria-disabled={!playable.has(card)}
                onClick={(e) => tap(card, e.currentTarget)}
              >
                <CardFace card={card} />
              </button>
            ))}
          </div>
        ))}
      </div>
    </main>
  );
}

interface SpreadProps {
  items: Item[];
  fresh: string | null;
  /** What the first of the offered moves would use. */
  aimed: string[];
  marked: string[];
  onTap: ((id: string) => void) | null;
  t: Strings;
  x: Words;
}
/** Cards that lie side by side, and piles that were made for a number. */
function Spread({ items, fresh, aimed, marked, onTap, t, x }: SpreadProps) {
  if (items.length === 0) return <div class="spread"><span class="nothing">{x.empty}</span></div>;
  return (
    <div class={`spread ${items.length > 8 ? "crowded" : ""}`}>
      {items.map(({ id, cards, value }) => {
        const style = `${aimed.includes(id) ? "aimed" : ""} ${marked.includes(id) ? "marked" : ""} ${cards.includes(fresh ?? "") ? "fresh" : ""}`;
        const press = { type: "button" as const, disabled: !onTap, "aria-pressed": marked.includes(id), onClick: () => onTap?.(id) };
        return value === undefined ? (
          <button key={id} {...press} class={`card ${style}`} aria-label={cardName(id, t)}><CardFace card={id} /></button>
        ) : (
          <button key={id} {...press} class={`declared ${style}`} aria-label={`${value}: ${cards.map((c) => cardName(c, t)).join(", ")}`}>
            <b>{value}</b>
            <span>{cards.map((c) => <SmallCard key={c} card={c} t={t} />)}</span>
          </button>
        );
      })}
    </div>
  );
}
