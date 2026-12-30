import { cryptoRandom } from "@cards/core";
import { SUITS, pilotta } from "@cards/pilotta";

const $ = (id) => document.getElementById(id);
const NAMES = ["Andreas", "Maria", "Nikos", "Eleni"];
const SUIT = { S: "♠", H: "♥", D: "♦", C: "♣" };
const REASONS = {
  notYourTurn: "It is not this player's turn.",
  wrongPhase: "You cannot do that now.",
  bidTooLow: "The bid must be higher than the last one.",
  bidInvalid: "Bids are multiples of 10, from 80 to 820.",
  cannotClose: "Only the other team's bid can be closed.",
  cannotDeclare: "That declaration is not allowed.",
  cardNotInHand: "This player does not hold that card.",
  cardNotAllowed: "Not allowed: follow suit, or trump, and go higher in trumps if you can.",
};

let state;
let eye = 0;
let message = "";
let bad = false;

const name = (card) => card[0].replace("T", "10") + SUIT[card[1]];
const red = (suit) => "HD".includes(suit);
const face = (card, tag = "div", extra = "") =>
  `<${tag} class="card${red(card[1]) ? " r" : ""} ${extra}" ${tag === "button" ? `data-card="${card}" aria-label="${name(card)}"` : ""}>${card[0].replace("T", "10")}<span>${SUIT[card[1]]}</span></${tag}>`;
const team = (t) => `${NAMES[t]} & ${NAMES[t + 2]}`;
const times = { 1: "", 2: ", closed ×2", 4: ", reopened ×4" };
const callText = (a) => (a.type === "bid" ? `${a.points} ${SUIT[a.trump]}` : a.type);

function send(seat, action) {
  const result = pilotta.apply(state, seat, action, cryptoRandom);
  bad = !result.ok;
  message = result.ok ? "" : `Referee: ${REASONS[result.code]}`;
  if (result.ok) {
    const deal = state.deal;
    state = result.value;
    if (state.deal !== deal && action.type === "pass") message = "Everybody passed, so the next dealer dealt again.";
    if (state.phase !== "handOver" && state.phase !== "gameOver") eye = state.turn;
  }
}

/** A legal move, chosen without any skill. */
function autoMove() {
  const seat = state.turn;
  const { legal, hand } = pilotta.viewFor(state, seat);
  if (!legal) return send(seat, { type: "nextHand" });
  if (legal.phase === "playing") {
    if (legal.declarations.length) return send(seat, { type: "declare", picks: legal.declarations.map((_, i) => i) });
    return send(seat, { type: "play", card: legal.cards[cryptoRandom(legal.cards.length)] });
  }
  const length = (s) => hand.filter((c) => c[1] === s).length;
  const trump = [...SUITS].sort((a, b) => length(b) - length(a))[0];
  send(seat, state.contract ? { type: "pass" } : { type: "bid", points: 80, trump });
}

function resultText({ result }) {
  const { contract, made, reached, capot } = result;
  const bidders = team(contract.seat % 2);
  return `${bidders} bid ${contract.points} ${SUIT[contract.trump]}${times[contract.multiplier]} and reached ${reached}: ${made ? "made" : "failed"}.${capot === null ? "" : ` Capot for ${team(capot)}.`}`;
}

function draw() {
  const view = pilotta.viewFor(state, eye);
  const over = view.phase === "handOver" || view.phase === "gameOver";

  $("score").innerHTML = [0, 1].map((t) => `<div><b>${view.scores[t]}</b>${team(t)}</div>`).join("");
  $("eyes").innerHTML = NAMES.map((n, s) => `<button id="eye${s}" data-eye="${s}" aria-pressed="${s === eye}">${n}<small>${!over && s === view.turn ? "to act" : "look"}</small></button>`).join("");

  const last = (seat) => view.calls.findLast((c) => c.seat === seat)?.action;
  const plays = view.trick.length ? view.trick : (view.lastTrick ?? []);
  $("table").innerHTML = NAMES.map((n, seat) => {
    const at = (seat - eye + 4) % 4;
    const notes = [];
    if (seat === view.dealer) notes.push("dealer");
    if (view.phase === "bidding" || view.phase === "closed") last(seat) && notes.push(callText(last(seat)));
    else if (view.contract.seat === seat) notes.push(`bid ${view.contract.points} ${SUIT[view.contract.trump]}${times[view.contract.multiplier]}`);
    if (view.announced[seat].length) notes.push(`declared ${view.announced[seat].join(" + ")}`);
    if (view.pilotta?.seat === seat) notes.push(view.pilotta.said === "pilotta" ? "“pilotta”" : "“re-pilotta”");
    const played = plays.find((p) => p.seat === seat);
    return `<div class="who p${at} ${!over && seat === view.turn ? "turn" : ""}"><b>${n}</b>${notes.join("<br>")}</div>${played ? face(played.card, "div", `on c${at}`) : ""}`;
  }).join("");

  const allowed = view.legal?.phase === "playing" ? view.legal.cards : view.phase === "playing" ? [] : view.hand;
  const order = [...view.hand].sort((a, b) => "SHCD".indexOf(a[1]) - "SHCD".indexOf(b[1]) || "AKQJT987".indexOf(a[0]) - "AKQJT987".indexOf(b[0]));
  $("hand").innerHTML = order.map((c) => face(c, "button", allowed.includes(c) ? "" : "no")).join("");

  const shown = view.shown.map((s) => `${NAMES[s.seat]} shows ${s.declaration.cards.map(name).join(" ")} (${s.declaration.points}).`).join(" ");
  $("say").className = bad ? "bad" : "";
  $("say").textContent = message || (over ? resultText(view) : view.trick.length === 0 && view.lastTrick ? `${NAMES[view.turn]} won that trick and leads. ${shown}` : shown || `${NAMES[view.turn]} to act.`);

  const legal = view.legal;
  let acts = "";
  if (view.phase === "gameOver") acts = `<strong>${team(view.winner)} win the game.</strong>`;
  else if (over) acts = `<button data-act='{"type":"nextHand"}'>Next hand</button>`;
  else if (!legal) acts = `<button data-eye="${view.turn}">Go to ${NAMES[view.turn]}</button>`;
  else if (legal.phase === "bidding") {
    if (legal.minBid) {
      const steps = Array.from({ length: Math.min(20, (820 - legal.minBid) / 10 + 1) }, (_, i) => legal.minBid + i * 10);
      acts += `<select id="points" aria-label="Points">${steps.map((p) => `<option>${p}`).join("")}</select>`;
      acts += SUITS.map((s) => `<button data-bid="${s}" aria-label="Bid ${SUIT[s]}" style="font-size:24px;color:${red(s) ? "var(--red)" : "var(--ink)"};background:#fff">${SUIT[s]}</button>`).join("");
    }
    acts += `<button data-act='{"type":"pass"}'>Pass</button>`;
    if (legal.canClose) acts += `<button data-act='{"type":"close"}'>Close (×2)</button>`;
  } else if (legal.phase === "closed") {
    acts = `<button data-act='{"type":"reopen"}'>Reopen (×4)</button><button data-act='{"type":"pass"}'>Leave it closed</button>`;
  } else if (legal.declarations.length) {
    acts = `<button data-act='${JSON.stringify({ type: "declare", picks: legal.declarations.map((_, i) => i) })}'>Declare ${legal.declarations.map((d) => `${d.cards.map(name).join(" ")} (${d.points})`).join(" and ")}</button><span>or just play a card</span>`;
  }
  $("acts").innerHTML = acts;

  $("sheet").innerHTML = view.sheet.length === 0
    ? "<p>No finished hands yet. Press “Finish this hand” to see one scored.</p>"
    : `<table><tr><th>Bid</th><th>Result</th><th>${team(0)}</th><th>${team(1)}</th></tr>${view.sheet.map((r) => `<tr><td>${r.contract.points} ${SUIT[r.contract.trump]}${{ 1: "", 2: " ×2", 4: " ×4" }[r.contract.multiplier]}<br>${NAMES[r.contract.seat]}</td><td>${r.made ? "made" : "failed"}${r.capot === null ? "" : ", capot"}</td>${r.sheet.map((s) => `<td><b>${s.total}</b><br>${[[s.bid, "bid"], [s.tricks, "tricks"], [s.declarations, "decl."], [s.pilotta, "pilotta"]].filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(" + ")}</td>`).join("")}</tr>`).join("")}</table>`;

  $("sentTitle").textContent = `What ${NAMES[eye]} is sent`;
  const { result, options, ...rest } = view;
  $("sent").textContent = JSON.stringify(rest, null, 1).replace(/\n\s+(?=[\d"\]](?:[^:]*$|[^:\n]*,?$))/gm, " ");
}

function start() {
  state = pilotta.create(pilotta.parseOptions({ target: Number($("target").value) }).value, cryptoRandom);
  eye = state.turn;
  message = "";
  bad = false;
}

document.body.addEventListener("click", ({ target }) => {
  const button = target.closest("button");
  if (!button) return;
  const { card, eye: look, act, bid } = button.dataset;
  message = "";
  bad = false;
  if (card) send(eye, { type: "play", card });
  else if (look) eye = Number(look);
  else if (act) send(eye, JSON.parse(act));
  else if (bid) send(eye, { type: "bid", points: Number($("points").value), trump: bid });
  else if (button.id === "one") state.phase === "gameOver" || autoMove();
  else if (button.id === "finish") {
    if (state.phase === "handOver") autoMove();
    while (state.phase !== "handOver" && state.phase !== "gameOver") autoMove();
  } else if (button.id === "fresh") start();
  draw();
});

const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ state, eye }));
const boot = (saved) => {
  if (saved?.state) ({ state, eye } = saved);
  else {
    // Open in the middle of a hand, so there is something to try at once.
    start();
    while (state.phase !== "playing" || state.trick.length < 2) autoMove();
  }
  draw();
};
hot?.ready ? hot.ready(boot) : boot();
