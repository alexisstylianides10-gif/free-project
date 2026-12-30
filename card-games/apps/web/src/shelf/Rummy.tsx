import { useEffect, useState } from "preact/hooks";
import { CardFace, SmallCard, cardName } from "../Card.tsx";
import { ClockBar, useClock } from "../Clock.tsx";
import { Face, type Mood } from "../Face.tsx";
import { PersonFace } from "../Portrait.tsx";
import { FACES } from "../Reactions.tsx";
import { REGULARS } from "../regulars.ts";
import { Rich } from "../Rich.tsx";
import { play } from "../sound.ts";
import { company, useDealing, useRowLength } from "../table-hooks.ts";
import { useMoves, useTurnSound } from "./hooks.ts";
import { Advice, StatusRow, Top } from "./parts.tsx";
import { type AnyAction, byNumber, say } from "./spec.ts";
import type { TableProps } from "./Table.tsx";

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Games where groups of cards are collected. */
export function RummyTable({ screen, seat, spec, names, sides, said, t, x, language }: TableProps) {
  const { view, players, friends } = screen;
  const { moves, seats } = view;
  const rummy = spec.rummy!;
  const mine = moves.length > 0 && view.result === null;
  const countdown = useClock(screen);
  const alone = !company(screen);
  const { notice, setNotice, busy, perform, help, asking, advice } = useMoves({ screen, seat }, t);
  const dealing = useDealing(view.deal);
  useTurnSound(mine);
  useEffect(() => { if (view.version > 1) play("card"); }, [view.version]);
  const text = (pair: readonly [string, string]) => say(pair, language);

  // Cards that belong together lie together. Two packs hold every card twice.
  const own = rummy.own(view);
  const left = [...view.hand];
  for (const card of own.flat()) left.splice(left.indexOf(card), 1);
  const copies = new Map<string, number>();
  const hand = [...own.map((cards, group) => cards.map((card) => ({ card, group: group as number | null }))), byNumber(left).map((card) => ({ card, group: null }))].flat().map(({ card, group }) => {
    const copy = copies.get(card) ?? 0;
    copies.set(card, copy + 1);
    return { card, group, key: `${card}.${copy}` };
  });
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => setChosen([]), [view.deal]);
  const picked = hand.filter((h) => chosen.includes(h.key));
  const cards = picked.map((h) => h.card);
  const choose = (list: readonly string[]) => {
    const wanted = [...list];
    setChosen(hand.flatMap(({ card, key }) => {
      const at = wanted.indexOf(card);
      if (at === -1) return [];
      wanted.splice(at, 1);
      return [key];
    }));
  };
  useEffect(() => {
    if (advice) choose(advice.action.cards ?? (advice.action.card ? [advice.action.card] : []));
  }, [advice]);
  const go = async (action: AnyAction) => {
    const cardsUsed = chosen;
    if (await perform(action)) setChosen((now) => now.filter((k) => !cardsUsed.includes(k)));
  };

  const drew = rummy.drew(view);
  const newest = drew && hand.findLast((h) => h.card === drew)?.key;
  const adds = cards.length === 1 ? moves.filter((m) => m.type === "add" && m.card === cards[0]) : [];
  const lay = moves.find((m) => m.type === "lay" && (cards.length > 0 ? same(m.cards!, cards) : own[0] && same(m.cards!, own[0])));
  const laying = moves.some((m) => m.type !== "draw" && m.type !== "pick");
  const canLay = moves.some((m) => m.type === "lay");
  const discard = cards.length === 1 ? moves.find((m) => m.type === "discard" && m.card === cards[0]) : undefined;
  const closes = moves.filter((m) => m.type === "close");
  const close = closes.find((m) => m.card === cards[0]) ?? (cards.length === 0 ? closes[0] : undefined);
  const drawing = moves.filter((m) => m.type === "draw" || m.type === "pick");

  const mover = players[view.turn]!;
  const status = view.result ? ""
    : !mine ? (mover.kind === "person" && !mover.here ? t.awayTurn(names[view.turn]!) : t.theirTurn(names[view.turn]!))
    : drawing.length > 0 ? x.yourDraw
    : adds.length > 0 ? x.add
    : cards.length > 0 ? x.pickedSome(cards.length)
    : text(spec.ask?.(view) ?? [x.yourThrow, x.yourThrow]);
  const beside = rummy.beside(view);
  const groups = rummy.groups(view);
  const thrown = rummy.thrown?.(view);
  const others = Array.from({ length: seats - 1 }, (_, i) => (view.seat + seats - 1 - i) % seats);
  const mood = (s: number): Mood => (view.turn === s && view.result === null ? "thinking" : "calm");

  const { box, length } = useRowLength(view.deal);
  const rowCount = Math.max(1, Math.ceil(hand.length / length));
  const perRow = Math.ceil(hand.length / rowCount);
  const rows = Array.from({ length: rowCount }, (_, i) => hand.slice(i * perRow, (i + 1) * perRow));
  const pickCard = moves.find((m) => m.type === "pick");
  const button = (action: AnyAction, style: string) => <button key={JSON.stringify(action)} type="button" class={style} disabled={busy} onClick={() => void go(action)}><Rich text={text(spec.move(action, view))} t={t} /></button>;

  return (
    <main class={`game biriba shelf ${spec.id}`}>
      <Top spec={spec} view={view} sides={sides} t={t} language={language} />
      <ul class="others">
        {others.map((s) => {
          const player = players[s]!;
          const turn = view.turn === s && view.result === null;
          const reaction = said[s];
          const deed = rummy.deed(view, s);
          return (
            <li key={s} class={`other ${turn ? "turn" : ""}`}>
              <span class="held">
                {player.kind === "person" ? <PersonFace name={names[s]!} face={player.face} mood={mood(s)} /> : <Face look={REGULARS[s]!.look} mood={mood(s)} />}
                <b class={view.handSizes[s]! <= 3 ? "few" : ""} role="img" aria-label={x.cardsHeld(view.handSizes[s]!)}>{view.handSizes[s]}</b>
              </span>
              <span class="who">{names[s]}</span>
              <small>{player.kind === "person" && !player.here ? t.away : player.kind === "person" && player.asleep ? t.asleep : friends && player.kind === "bot" ? t.bot : ""}</small>
              <span class="deed">{turn && <ClockBar countdown={countdown} />}{deed && <Rich text={text(deed)} t={t} />}</span>
              {reaction && <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>}
            </li>
          );
        })}
      </ul>

      <div class="lawn">
        <section class="groups ours">
          <h2>{text(rummy.lawn)}</h2>
          {groups.length === 0 && <p>{text(rummy.empty)}</p>}
          {groups.map((group, i) => {
            const add = adds.find((m) => m.to === i);
            const inside = group.cards.map((card, j) => <SmallCard key={j} card={card} t={t} class={j === group.wild ? "wild" : ""} />);
            const name = group.cards.map((c) => cardName(c, t)).join(", ");
            const marks = `${add ? "fits" : ""} ${advice?.action.type === "add" && advice.action.to === i ? "advised" : ""}`;
            return add ? <button key={i} type="button" class={`strip ${marks}`} aria-label={name} onClick={() => void go(add)}>{inside}</button>
              : <span key={i} class={`strip ${marks}`} role="group" aria-label={name}>{inside}</span>;
          })}
        </section>
        {thrown && (
          <section class="groups">
            <h2>{x.thrown}</h2>
            {thrown.length === 0 ? <p>–</p> : <span class="in-text">{[...thrown].reverse().map((card, i) => <SmallCard key={thrown.length - i} card={card} t={t} />)}</span>}
          </section>
        )}
      </div>

      <div class="controls">
        <span class="deck" role="img" aria-label={`${x.deck}: ${rummy.deckLeft(view)}`}><i class={rummy.deckLeft(view) === 0 ? "none" : ""}>{rummy.deckLeft(view)}</i></span>
        <button type="button" class="pile" disabled={!pickCard || busy} aria-label={`${text(beside.label)}${beside.card ? `: ${cardName(beside.card, t)}` : ""}`} onClick={() => pickCard && void go(pickCard)}>
          {beside.card && <span key={`${beside.count}${beside.card}`} class="card"><CardFace card={beside.card} /></span>}
          {beside.count > 1 && <b>{beside.count}</b>}
        </button>
        <div class="moves">
          {!mine && <p>{text(beside.label)}</p>}
          {mine && drawing.map((m) => button(m, (advice ? advice.action.type === m.type : m.type === "draw") ? "main" : "plain"))}
          {mine && laying && (
            <>
              {close && button(close, "main")}
              {canLay && (lay ? button(lay, "main") : <button type="button" class="plain" aria-disabled="true" onClick={() => setNotice(cards.length > 0 ? x.notAGroup : x.pickCards)}>{text(spec.move({ type: "lay", cards: [] }, view))}</button>)}
              {discard ? button(discard, close || lay ? "plain" : "main") : <button type="button" class="plain" aria-disabled="true" onClick={() => setNotice(cards.length === 1 ? x.notNow : x.pickOne)}>{text(spec.move({ type: "discard" }, view))}</button>}
            </>
          )}
        </div>
      </div>

      <StatusRow text={notice ?? status} mine={mine} alone={alone} countdown={countdown} advice={advice} asking={asking} help={help} react={seat.react} t={t} />
      {advice && <Advice spec={spec} view={view} advice={advice} t={t} language={language} />}

      <div class={`fan ${dealing ? "dealing" : ""}`} ref={box} role="group" aria-label={t.hand} key={view.deal}>
        {rows.map((row, r) => (
          <div key={r} class="fan-row" style={{ "--n": Math.max(perRow, 6), "--c": row.length }}>
            {row.map(({ card, key, group }, i) => (
              <button
                key={key}
                type="button"
                class={`card ${chosen.includes(key) ? "lifted" : ""} ${newest === key ? "new" : ""} ${group === null ? "" : `grouped g${group % 2}`}`}
                style={{ "--i": i }}
                aria-label={cardName(card, t)}
                aria-pressed={chosen.includes(key)}
                onClick={() => setChosen(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...picked.map((p) => p.key), key])}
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
