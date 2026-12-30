# Agonia (Αγωνία): rules for the app

**Status: approved on 30 December 2026, with every ★ default.** The engine in `packages/agonia` follows this document.

Agonia is the Greek member of the Crazy Eights family. Match the suit or the rank of the top card, and get rid of your cards first. Some cards hit the next player.

- Rules marked **[Qn]** differ between sources. The text shows the approved default. The choices are in [section 8](#8-house-rules).
- The rules follow the Greek Wikipedia page, which has no references of its own. Every group plays this game a little differently.

---

## 1. Players and cards

- **2, 3 or 4 players**, each for themselves. **[Q1]**
- One pack of 52 cards, no jokers.
- Play runs **counter-clockwise**, as in our other games. **[Q2]**

## 2. The deal

1. The first dealer is chosen at random. The deal passes to the next player after each round.
2. Each player gets **7 cards**.
3. One card goes face up and starts the pile. If it is a 7, 8, 9 or ace, it goes back into the pack and another one is turned up. **[Q3]**
4. The rest of the pack lies face down. The player after the dealer starts.

## 3. Your turn

Play one card on the pile if it has the **same suit** or the **same rank** as the top card.

If you can't, or don't want to:

1. Draw **one** card from the pack.
2. You may then play any card that fits, the new one or another.
3. If you play nothing, you pass. You can only pass after drawing. **[Q4]**

When the pack is empty, the top card of the pile stays and the rest is shuffled into a new pack. If there is still nothing to draw, you may pass without drawing. If every player in a row has to pass like that, the round ends and everyone counts their cards.

## 4. Special cards

| Card | What it does |
|---|---|
| **7** | The next player draws **2 cards**, or answers with another 7. Then the one after draws 4, then 6, then 8. |
| **8** | You **play again**. |
| **9** | The next player **misses a turn**. With 2 players, you play again. |
| **Ace** | Goes on any suit, and you **choose the suit** that comes next. |

In detail:

- **7:** only another 7 stops the draw, not an ace. After drawing you still take your normal turn. A 7 you play then counts as a new one, so the next player draws 2. **[Q5]**
- **8:** you must go on: play a card that fits, or draw one, then play or pass. You can play several 8s in a row.
- **Ace:** never on another ace. After an ace, the next card must have the chosen suit. **[Q6]**

## 5. The last card

- You **can't finish with a 7, 8, 9 or ace**. If one of those is your only card, you must draw. **[Q7]**
- When you have one card left, the app tells everyone. Nobody has to remember to say it. **[Q8]**

The round ends as soon as someone has no cards.

## 6. Points

Points are bad. Whoever finished gets 0. Everyone else counts the cards left in their hand:

| Card | Points |
|---|---|
| 2 to 10 | their number |
| Jack, queen, king | 10 |
| Ace | 11 |

### Example

Bill finishes. Ana still holds A♥, K♣ and 7♦: 11 + 10 + 7 = **28 points**. Chris holds 4♠: **4 points**.

## 7. Winning

The game ends after the round in which someone reaches **100 points**. **[Q9]** Whoever has the **fewest** points wins. If two or more share the fewest, another round is played.

## 8. House rules

★ is the approved default.

| | Question | Options |
|---|---|---|
| **Q1** | How many players? | ★ **2, 3 or 4.** · Up to 6 or 8, as some sources allow. That needs new table screens, and small phones would get crowded. |
| **Q2** | Which way does play run? | ★ **Counter-clockwise**, as in Pilotta, Biriba, King and Xeri. · Clockwise (Greek Wikipedia). |
| **Q3** | The first card is a 7, 8, 9 or ace | ★ **Turn up another.** · It counts: an ace lets the first player choose the suit. |
| **Q4** | May you draw when you could play? | ★ **Yes.** · No, you must play if you can. |
| **Q5** | After drawing for a 7 | ★ **You still take your turn** (Greek Wikipedia). · You miss your turn, as in many Crazy Eights games. |
| **Q6** | Ace on ace | ★ **Never.** · Only as your last card, if it has the chosen suit. |
| **Q7** | Which cards can't be your last? | ★ **7, 8, 9 and ace** (Greek Wikipedia). · Only the 8. · Any card may be the last. |
| **Q8** | Calling the last card | ★ **The app says it for you.** · You must press a button, and draw 2 cards if you forget. |
| **Q9** | How long is a game? | ★ **100 points.** · 50 points, about half as long. · 200 points, about twice as long. · One round. |

These lengths come from a quick simulation with very simple players: 5,000 rounds and 600 games for each number of players.

| Players | Turns in a round, all players together | Rounds to 50 | Rounds to 100 | Rounds to 200 |
|---|---|---|---|---|
| 2 | 32 | 3.7 | 7.3 | 15.1 |
| 3 | 36 | 2.7 | 5.5 | 11.1 |
| 4 | 43 | 2.3 | 4.7 | 9.9 |

With "any card may be the last" (Q7), a round is about 5 turns shorter.

## 9. What the app does by itself

- It shuffles, deals, draws for a 7 when you have no 7 to answer with, reshuffles and counts.
- Everyone sees the top card, the chosen suit, how many cards each player holds and how many are left in the pack.
- Nobody sees which card another player drew. The hard bot and the hints don't either.
- Bots, lessons, hints, friends rooms and the clock work as in the other games. If your time runs out, a bot plays for you.

## 10. Sources and doubts

Read on 30 December 2026:

- Greek Wikipedia, *Αγωνία (παιχνίδι)*: https://el.wikipedia.org/wiki/Αγωνία_(παιχνίδι)
- Pagat, *Crazy Eights*: https://www.pagat.com/eights/crazy8s.html
- Pagat, *Card games in Greece*, which calls Agonia "the Greek version of Crazy Eights, as usual with lots of variations": https://www.pagat.com/national/greece.html

Seen only as search summaries, because this environment can't open the pages: zoo.gr, dod.gr, sentragoal.gr, foxbet.gr, zizanio.gr, cardgamesgr.blogspot.com.

What is less certain:

- **The last card (Q7)** is where groups differ most. Several summaries don't mention any limit.
- **The target:** Wikipedia names 50 or 100 points, another site 100 or 200.
- **Points:** one blog counts 2 points for the low cards and 5 for the high ones. All the others use the values above.
- **My own additions:** what happens when there is nothing left to draw, and that only a 7 answers a 7. The page allows a 7 there and doesn't mention an ace.
- **Cyprus:** I found no source for how Agonia is played there. A Cypriot player should check this file.
