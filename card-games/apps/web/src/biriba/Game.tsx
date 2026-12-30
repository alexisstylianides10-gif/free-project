import {
  type Action,
  type Card,
  type Event,
  type Group,
  type Hint,
  type LayError,
  type View,
  bonusOf,
  isBiriba,
  lay,
  placements,
  positionIn,
  teamOf,
} from "@cards/biriba";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { CardFace, SmallCard, SuitMark, cardName } from "../Card.tsx";
import { ClockBar, type Countdown, useClock } from "../Clock.tsx";
import { Company } from "../Company.tsx";
import { Face, type Mood } from "../Face.tsx";
import { FACES, ReactionRow, type Said } from "../Reactions.tsx";
import { REGULARS } from "../regulars.ts";
import { Rich } from "../Rich.tsx";
import { Score } from "../Score.tsx";
import { play } from "../sound.ts";
import type { Language, Strings } from "../strings.ts";
import type { AnySeat, Player, Screen, Seat as TableSeat } from "../table.ts";
import { company, useDealing, useFinishedHand, useNext, useNotice, useSending } from "../table-hooks.ts";
import { moveText, whyText } from "./advice.ts";
import { type Order, sortHand } from "./sort.ts";
import { Strip } from "./Strip.tsx";
import { Summary } from "./Summary.tsx";
import { type Words, words } from "./words.ts";

interface Props {
  screen: Screen<View> & { view: View };
  seat: TableSeat<View, Action, Hint, never>;
  t: Strings;
  language: Language;
  said: Said;
  onLeave: () => void;
}

/** How long the last card is seen before the score sheet covers the table. */
const REST = 1300;
/** The least that must show of a card in the hand, so that a finger can hit it. */
const TOUCH = 27;

export function Game(props: Props) {
  const { screen, t, language } = props;
  const b = words[language];
  const { hand, movedOn, close } = useFinishedHand(screen, REST);
  const { next, busy, problem } = useNext(props.seat as unknown as AnySeat, hand, movedOn, close);
  const names = screen.players.map((p, seat) => (seat === screen.seat ? t.you : (p.kind === "person" && p.name) || REGULARS[seat]!.name[language]));
  useEffect(() => {
    if (!hand) return;
    const us = teamOf(hand.view.seat);
    const { sheet } = hand.view.result!;
    if (hand.view.winner !== null) play(hand.view.winner === us ? "gameWon" : "handLost");
    else play(sheet[us].total > sheet[us === 0 ? 1 : 0].total ? "handWon" : "handLost");
  }, [hand?.key]);
  return (
    <>
      <Play key={screen.round} {...props} names={names} b={b} />
      {hand && (
        <Summary key={hand.key} view={hand.view} names={names} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} b={b} onNext={next} onLeave={props.onLeave}>
          <Company screen={screen} names={names} said={props.said} onReact={props.seat.react} t={t} />
        </Summary>
      )}
    </>
  );
}

/** Sounds for what happened since the last view, and the big news shown over the table. */
function useNews(view: View, names: string[], b: Words) {
  const [news, setNews] = useState<{ id: number; title: string; note: string; ours: boolean } | null>(null);
  const before = useRef(view);
  useEffect(() => {
    const last = before.current;
    before.current = view;
    if (last.deal !== view.deal) return setNews(null);
    const fresh = view.events.slice(Math.max(0, view.events.length - (view.eventCount - last.eventCount)));
    if (view.eventCount === last.eventCount) return;
    const us = teamOf(view.seat);
    for (const team of [0, 1] as const) {
      const made = view.groups[team].find((g, i) => isBiriba(g) && !(last.groups[team][i] && isBiriba(last.groups[team][i])));
      if (made) {
        play(team === us ? "ourTrick" : "theirTrick");
        setNews({ id: view.version, title: b.biriba, note: `+${bonusOf(made, view.kozi)}`, ours: team === us });
        return;
      }
    }
    const packet = fresh.find((e) => e.type === "biribaki");
    if (packet) {
      play("deal");
      setNews({ id: view.version, title: b.biribaki, note: names[packet.seat]!, ours: teamOf(packet.seat) === us });
      return;
    }
    play(fresh.some((e) => e.type === "lay" || e.type === "discard") ? "card" : "call");
  }, [view.version]);
  return news;
}

/** What a player did last. */
function Deed({ event, t, b }: { event: Event | undefined; t: Strings; b: Words }) {
  switch (event?.type) {
    case "draw": return <>{b.drew}</>;
    case "take": return <>{b.took(event.count)}</>;
    case "lay": return <>{b.laid}</>;
    case "biribaki": return <>{b.tookBiribaki}</>;
    case "discard": return <>{b.threw} <SmallCard card={event.card} t={t} /></>;
    case "pass": return <>{b.passed}</>;
    default: return null;
  }
}

interface OtherProps {
  view: View;
  seat: number;
  name: string;
  player: Player;
  friends: boolean;
  mood: Mood;
  countdown: Countdown;
  reaction: Said[number] | undefined;
  t: Strings;
  b: Words;
}

function Other({ view, seat, name, player, friends, mood, countdown, reaction, t, b }: OtherProps) {
  const turn = view.turn === seat && view.result === null;
  const partner = teamOf(seat) === teamOf(view.seat);
  const count = view.handSizes[seat]!;
  return (
    <li class={`other ${turn ? "turn" : ""}`}>
      <span class="held">
        {player.kind === "person" ? <span class="initial" aria-hidden="true">{[...name][0]}</span> : <Face look={REGULARS[seat]!.look} mood={mood} />}
        <b class={count <= 3 ? "few" : ""} role="img" aria-label={b.cardsHeld(count)}>{count}</b>
      </span>
      <span class="who">{name}</span>
      <small>
        {player.kind === "person" && !player.here ? t.away : player.kind === "person" && player.asleep ? t.asleep : partner ? t.partner : friends && player.kind === "bot" ? t.bot : ""}
      </small>
      <span class="deed">{turn ? <ClockBar countdown={countdown} /> : null}<Deed event={view.events.findLast((e) => e.seat === seat)} t={t} b={b} /></span>
      {reaction && <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>}
    </li>
  );
}

/** How many cards go in one row of the hand. Every deal puts a new hand on the page. */
function useRowLength(deal: number) {
  const box = useRef<HTMLDivElement>(null);
  const [length, setLength] = useState(11);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => {
      if (element.clientWidth === 0) return;
      const card = parseFloat(getComputedStyle(element.querySelector(".card") ?? element).width);
      setLength(Math.max(6, Math.floor((element.clientWidth - card) / TOUCH) + 1));
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [deal]);
  return { box, length };
}

/** Kept between hands and games. */
let order: Order = "suit";

type Way = { to: number | null; cards: Card[]; group: Group };

function Play({ screen, t, b, names, said, seat: { send, hint: askHint, react } }: Props & { names: string[]; b: Words }) {
  const { view, players, friends } = screen;
  const countdown = useClock(screen);
  const alone = !company(screen);
  const us = teamOf(view.seat);
  const them = us === 0 ? 1 : 0;
  const { legal } = view;
  const playing = legal?.phase === "play" ? legal : null;
  const drawing = legal?.phase === "draw" ? legal : null;

  const news = useNews(view, names, b);
  const [notice, setNotice] = useNotice();
  const [reacting, setReacting] = useState(false);
  const [sorted, setSorted] = useState(order);
  const [chosen, setChosen] = useState<string[]>([]);
  const [ways, setWays] = useState<Way[] | null>(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useSending(view.version);
  const [hint, setHint] = useState<{ version: number; hint: Hint } | null>(null);
  const [asking, setAsking] = useState(false);
  const { box, length } = useRowLength(view.deal);

  const dealing = useDealing(view.deal);
  useEffect(() => setChosen([]), [view.deal]);
  useEffect(() => setWays(null), [view.version]);
  useEffect(() => {
    if (!drawing) return;
    const timer = setTimeout(() => play("turn"), 250);
    return () => clearTimeout(timer);
  }, [drawing === null]);

  const hand = sortHand(view.hand, sorted);
  const picked = hand.filter(({ key }) => chosen.includes(key));
  const cards = picked.map(({ card }) => card);
  // Of two copies the last one counts as new.
  const isNew = new Set<string>();
  for (const card of view.picked) {
    const twin = hand.findLast((h) => h.card === card && !isNew.has(h.key));
    if (twin) isNew.add(twin.key);
  }
  const advice = hint?.version === view.version ? hint.hint : null;
  const position = positionIn(view);

  const perform = async (action: Action) => {
    if (busy) return;
    setBusy(true);
    const used = chosen;
    const error = await send(view.version, action);
    setBusy(false);
    // What has been picked since then stays.
    if (!error) setChosen((now) => now.filter((key) => !used.includes(key)));
    else if (error !== "outOfDate") setNotice(t.moveFailed);
  };
  const help = async () => {
    setAsking(true);
    try {
      const found = await askHint(view.version);
      if (found) {
        setHint({ version: view.version, hint: found });
        const { action } = found;
        const wanted = action.type === "lay" ? [...action.cards] : action.type === "discard" ? [action.card] : [];
        const keys: string[] = [];
        for (const { card, key } of hand) {
          const at = wanted.indexOf(card);
          if (at === -1) continue;
          wanted.splice(at, 1);
          keys.push(key);
        }
        setChosen(keys);
      }
    } catch {
      setNotice(t.noHint);
    }
    setAsking(false);
  };

  /** All ways to put the picked cards there, or why there is none. */
  const tryLay = (to: number | null): Way[] | LayError => {
    let reason: LayError = "notAGroup";
    const found: Way[] = [];
    for (const group of placements(position, to, cards)) {
      const result = lay(position, { to, cards, ...(group.kind === "run" ? { low: group.low } : {}) });
      if (result.ok) found.push({ to, cards, group });
      else reason = result.code;
    }
    return found.length > 0 ? found : reason;
  };
  const commit = ({ to, cards, group }: Way) => void perform({ type: "lay", to, cards, ...(group.kind === "run" ? { low: group.low } : {}) });
  const put = (found: Way[] | LayError) => {
    if (!Array.isArray(found)) setNotice(b.problems[found]);
    else if (found.length === 1) commit(found[0]!);
    else setWays(found);
  };

  const fresh = playing && cards.length >= 3 ? tryLay(null) : ("notAGroup" as const);
  const fits = playing && cards.length > 0 ? view.groups[us].map((_, i) => tryLay(i)) : [];
  const fitting = fits.filter((f) => Array.isArray(f));
  const adding = !Array.isArray(fresh) && fitting.length > 0;
  const putDown = () => {
    if (cards.length === 0) setNotice(b.problems.pickSome);
    else if (!adding) put(Array.isArray(fresh) || fresh !== "notAGroup" ? fresh : (fits.find((f) => f !== "notAGroup") ?? fresh));
    else if (fitting.length > 1) setNotice(b.problems.manyGroups);
    else put(fitting[0]!);
  };
  const discard = () => {
    const [card] = cards;
    if (cards.length !== 1 || !card) setNotice(b.problems.pickOne);
    else if (playing!.mustUse.length > 0) setNotice(b.problems.useThePile);
    else if (card === playing!.barred) setNotice(b.problems.barred);
    else if (!playing!.discard) setNotice(b.problems.needsBiriba);
    else void perform({ type: "discard", card });
  };

  // What the player who moved last has put down in this turn.
  const latest = new Map<string, Card[]>();
  const mover = view.events.at(-1)?.seat;
  for (const e of [...view.events].reverse()) {
    if (e.seat !== mover) break;
    if (e.type === "lay") latest.set(`${teamOf(e.seat)}.${e.at}`, [...(latest.get(`${teamOf(e.seat)}.${e.at}`) ?? []), ...e.cards]);
  }

  // Whatever was just put down should be in sight, and so should the group a hint is about.
  const lawn = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = lawn.current!.querySelector(".strip.advised") ?? lawn.current!.querySelector(".fresh")?.closest(".strip");
    strip?.scrollIntoView({ block: "nearest" });
  }, [view.eventCount, advice === null]);

  const status = view.result
    ? ""
    : drawing
      ? drawing.pass ? (drawing.take ? b.yourLate : b.yourLatePass) : drawing.take ? b.yourDraw : b.yourDrawOnly
      : playing
        ? ways ? b.whichEnd : playing.mustUse.length > 0 ? b.mustUse : cards.length > 0 ? b.pickedSome(cards.length) : b.yourPlay
        : players[view.turn]!.kind === "person" && !(players[view.turn] as Extract<Player, { kind: "person" }>).here ? t.awayTurn(names[view.turn]!) : t.theirTurn(names[view.turn]!);

  const seats = view.handSizes.length;
  // Left, opposite and right, as they sit. Play goes to the right.
  const others = Array.from({ length: seats - 1 }, (_, i) => (view.seat + seats - 1 - i) % seats);
  const moodOf = (seat: number): Mood => (news && news.id === view.version ? (news.ours === (teamOf(seat) === us) ? "happy" : "sad") : view.turn === seat && !view.result ? "thinking" : "calm");
  const noteOf = (team: 0 | 1) => (view.biribaki[team] !== null ? b.hasBiribaki : view.groups[team].some(isBiriba) ? b.hasBiriba : b.noBiriba);
  const area = (team: 0 | 1) => (
    <section class={`groups ${team === us ? "ours" : ""}`} aria-label={team === us ? b.ourGroups : b.theirGroups}>
      <h2>{team === us ? b.ourGroups : b.theirGroups}</h2>
      {view.groups[team].length === 0 && <p>{b.nothingYet}</p>}
      {view.groups[team].map((group, i) => (
        <Strip
          key={i}
          group={group}
          kozi={view.kozi}
          t={t}
          b={b}
          fresh={latest.get(`${team}.${i}`) ?? []}
          fits={team === us && Array.isArray(fits[i])}
          advised={team === us && advice?.action.type === "lay" && advice.action.to === i}
          onTap={team === us && playing ? () => (cards.length === 0 ? setNotice(b.problems.pickSome) : put(fits[i]!)) : undefined}
        />
      ))}
    </section>
  );

  const rowCount = Math.max(1, Math.ceil(hand.length / length));
  const perRow = Math.ceil(hand.length / rowCount);
  const rows = Array.from({ length: rowCount }, (_, i) => hand.slice(i * perRow, (i + 1) * perRow));
  const top = view.pile.at(-1);

  return (
    <main class="game biriba">
      <header class="scores">
        <Score name={t.we} score={view.scores[us]} target={view.options.target} note={noteOf(us)} />
        <div class="contract">
          {view.kozi ? <><span>{b.kozi}</span><strong><SuitMark suit={view.kozi} label={t.suits[view.kozi]} /></strong></> : <span>{b.noKozi}</span>}
        </div>
        <Score name={t.they} score={view.scores[them]} target={view.options.target} note={noteOf(them)} />
      </header>

      <ul class="others">
        {others.map((seat) => (
          <Other key={seat} view={view} seat={seat} name={names[seat]!} player={players[seat]!} friends={friends} mood={moodOf(seat)} countdown={countdown} reaction={said[seat]} t={t} b={b} />
        ))}
      </ul>

      <div class="lawn" ref={lawn}>
        {area(them)}
        {area(us)}
      </div>
      {news && (
        <div key={news.id} class={`splash ${news.ours ? "ours" : ""}`} role="status">
          <strong>{news.title}</strong>
          <span>{news.note}</span>
        </div>
      )}

      <div class="controls">
        {ways ? (
          <div class="ways">
            {ways.map((way, i) => (
              <button key={i} type="button" class="plain" disabled={busy} onClick={() => commit(way)}><Strip group={way.group} kozi={view.kozi} t={t} b={b} /></button>
            ))}
            <button type="button" class="plain" onClick={() => setWays(null)}>{b.cancel}</button>
          </div>
        ) : (
          <>
            <span class="deck" role="img" aria-label={b.deckLeft(view.deckLeft)}><i class={view.deckLeft === 0 ? "none" : ""}>{view.deckLeft}</i></span>
            <button type="button" class="pile" disabled={!top} aria-label={top ? `${b.seePile(view.pile.length)}. ${cardName(top, t)}` : b.pileEmpty} onClick={() => setLooking(true)}>
              {view.pile.slice(-3).map((card, i) => <span key={view.pile.length - i} class="card"><CardFace card={card} /></span>)}
              {view.pile.length > 1 && <b>{view.pile.length}</b>}
            </button>
            <div class="moves">
              {drawing && (
                <>
                  {drawing.draw && <button type="button" class={advice?.action.type === "take" ? "plain" : "main"} disabled={busy} onClick={() => perform({ type: "draw" })}>{b.draw}</button>}
                  {drawing.pass && <button type="button" class="main" disabled={busy} onClick={() => perform({ type: "pass" })}>{b.pass}</button>}
                  {top && (
                    <button type="button" class={advice?.action.type === "take" ? "main" : "plain"} aria-disabled={!drawing.take} disabled={busy} onClick={() => (drawing.take ? perform({ type: "take" }) : setNotice(seats === 2 ? b.problems.cannotTake : b.problems.barred))}>
                      {b.take(view.pile.length)}
                    </button>
                  )}
                </>
              )}
              {playing && (
                <>
                  <button type="button" class={fitting.length > 0 || Array.isArray(fresh) ? "main" : "plain"} aria-disabled={fitting.length === 0 && !Array.isArray(fresh)} disabled={busy} onClick={putDown}>{adding ? b.add : b.putDown}</button>
                  <button type="button" class={cards.length === 1 && fitting.length === 0 ? "main" : "plain"} aria-disabled={cards.length !== 1 || !playing.discard} disabled={busy} onClick={discard}>{b.discard}</button>
                </>
              )}
              {!legal && view.turnsLeft !== null && <p>{b.turnsLeft(view.turnsLeft)}</p>}
            </div>
          </>
        )}
      </div>

      <div class="status-row">
        {!alone && (
          <span class="react">
            <button type="button" class="react-button" aria-label={t.react} aria-expanded={reacting} onClick={() => setReacting(!reacting)}>😀</button>
            {reacting && <ReactionRow t={t} onReact={(r) => { react(r); setReacting(false); }} />}
          </span>
        )}
        <p class={`status ${legal ? "mine" : ""}`} role="status">{notice ?? status}</p>
        {legal && <ClockBar countdown={countdown} />}
        {alone && legal && !advice && !ways && <button type="button" class="hint-button" disabled={asking} onClick={help}>{t.hint}</button>}
        <button type="button" class="sort" aria-label={sorted === "suit" ? b.byRank : b.bySuit} onClick={() => setSorted((order = sorted === "suit" ? "rank" : "suit"))}>
          {sorted === "suit" ? <b>7 8 9</b> : <><SuitMark suit="S" /><SuitMark suit="H" /></>}
        </button>
      </div>
      {advice && (
        <div class="hint" role="status">
          <p>
            <strong>{t.suggest} <Rich text={moveText(advice.action, b)} t={t} /></strong>
            <Rich text={whyText(advice.why, b)} t={t} />
          </p>
        </div>
      )}

      <div class={`fan ${dealing ? "dealing" : ""}`} ref={box} role="group" aria-label={t.hand} key={view.deal}>
        {rows.map((row, r) => (
          <div key={r} class="fan-row" style={{ "--n": perRow, "--c": row.length }}>
            {row.map(({ card, key }, i) => (
              <button
                key={key}
                type="button"
                class={`card ${chosen.includes(key) ? "lifted" : ""} ${isNew.has(key) ? "new" : ""}`}
                style={{ "--i": i }}
                aria-label={cardName(card, t)}
                aria-pressed={chosen.includes(key)}
                onClick={() => { setWays(null); setChosen(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...picked.map((p) => p.key), key]); }}
              >
                <CardFace card={card} />
              </button>
            ))}
          </div>
        ))}
      </div>

      {looking && (
        <div class="veil" onClick={() => setLooking(false)}>
          <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="pile-title">
            <h2 id="pile-title">{b.pile}</h2>
            <p class="all-pile">{sortHand(view.pile, "suit").map(({ card, key }) => <SmallCard key={key} card={card} t={t} />)}</p>
            <button type="button" class="main" autofocus onClick={() => setLooking(false)}>{t.close}</button>
          </section>
        </div>
      )}
    </main>
  );
}
