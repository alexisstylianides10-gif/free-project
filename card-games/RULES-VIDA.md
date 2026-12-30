# Vida (Βίδα): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/vida` follows this document.

Vida is Bourloto with bidding. It is played above all in northern Greece, and is close to Cypriot Pilotta.

## 1. Players and cards

- **4 players in two pairs**, partners opposite each other. 32 cards, 7 to ace, 8 each.
- Order and points of the cards are those of [Bourloto](RULES-BOURLOTO.md#1-players-and-cards).
- Play runs **counter-clockwise**, like the other games on the site.

## 2. Bidding

The player after the dealer speaks first. In turn you say pass, or a number of points and a trump suit: **80 or more, in tens**. Each bid must be higher than the last, whatever the suit. A pass does not shut you out. Three passes after a bid end the bidding. If all four pass, new cards are dealt.

## 3. What the buyers must do

They must reach their bid, with their runs, fours and the bourlot, **and** have more than the others.

## 4. Vida

If you don't believe a bid of the other side, say **vida**. After that nobody can bid higher, and only the next answer or a pass is possible.

| Call | Who | The bid counts |
|---|---|---|
| Vida | the others | 2 times |
| Kontra | the buyers | 4 times |
| Third | the others | 6 times |
| Fourth | the buyers | 8 times |

## 5. Runs and fours

| What | Points |
|---|---|
| Four jacks | 200 |
| Four nines | 150 |
| Four aces, 10s, kings or queens | 100 |
| 5 or more in a row | 100 |
| 4 in a row | 50 |
| 3 in a row | 20 |

Only the side with the **best** one counts what it has. Fours beat runs. Of two runs the longer one is better, then the one with the higher top card, then the one in trumps. If they are still equal, nobody counts.

King and queen of trumps, the **bourlot**, are 20 points for whoever holds them. They are announced when the first of the two is played.

## 6. Playing

Follow suit. Without the suit you must play a trump. **In trumps** you must go higher if you can. In other suits you need not.

## 7. Counting

The cards and 10 for the last trick make 162. First the app checks whether the bid was reached. Then points are rounded: 1 to 5 down, 7 to 9 up, and with a 6 only the side that took the jack of trumps goes up. That makes 160.

- **The bid was made:** the buyers write the bid and their points, the others write their own points.
- **The bid was lost:** the others write the bid, 160, and all runs and fours. The bourlot stays with whoever held it.
- **After a vida:** the winning side writes everything, also the bourlot, and the bid 2, 4, 6 or 8 times.
- **All eight tricks:** 250 instead of 160.

The first side with **1000 points** wins (or 2000 or 3550). If both get there, the higher score wins.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How long is a game? | ★ **1000, 2000 or 3550 points**, chosen at the start. |
| What does a vida multiply? | ★ **Only the bid.** · All points of the hand. |
| After all four said pass | ★ **New cards, next dealer.** · The same dealer again. |
| Highest bid | ★ **400.** It only keeps the list of moves short. · No limit. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Greek Wikipedia, *Βίδα (παιχνίδι)*: https://el.wikipedia.org/wiki/Βίδα_(παιχνίδι)

- That is the only source I found with full rules. Whether groups in Thessaloniki count the vida like this should be checked with somebody who plays there.
- The page says once that the player on the dealer’s left opens the bidding, and once that the player on the right leads. The app lets the same player do both.
