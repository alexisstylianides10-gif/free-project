# Prefa (Πρέφα): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/prefa` follows this document.

Prefa is the Greek game of bidding for three. One player buys and promises tricks. The other two decide whether to play against it.

## 1. Players and cards

- **3 players**, each alone.
- 32 cards, 7 to ace. The order is A K Q J 10 9 8 7 in every suit.
- Play runs **counter-clockwise**, like the other games on the site.

## 2. The deal and the pot

Everyone puts the same number of points into the pot (κάσα): **100**, or 50 or 300 if you choose that. Those points are only for the score, never money. Everyone gets 10 cards, and 2 stay face down on the table.

## 3. Bidding

Contracts climb in steps: 6♠, 6♣, 6♦, 6♥, 6 without trumps, 7♠, and so on up to 10 without trumps. The player after the dealer speaks first.

- You bid the next step or pass. Whoever passes is out of the bidding.
- A player who speaks **earlier** in the order may hold the same bid instead of going higher.
- If all three pass, new cards are dealt and the pot stays.

## 4. The buyer

The buyer takes the two cards, puts two away, and names the contract. It must be at least as high as the bid.

## 5. The defence

Each of the others says whether they play.

- Nobody plays: the buyer is paid at once.
- Both play: each has a number of tricks to make.
- Only one plays: that one may play alone, or call the other in ("together") and answer for both.

| Contract | First defender | Second defender |
|---|---|---|
| 6 | 2 | 2 |
| 7 | 2 | 1 |
| 8 | 1 | 1 |
| 9 | 1 | 0 |
| 10 | 0 | 0 |

## 6. Playing

The player after the dealer leads, if that player takes part. You must follow suit. If you can't, you must play a trump. You need not play higher. The highest trump wins, or else the highest card of the suit led.

## 7. Settling

Worth of a contract: 6♠ 2, 6♣ 3, 6♦ 4, 6♥ 5, 6 without trumps 6. With 7 tricks 7, with 8 tricks 8, with 9 tricks 9, and one more for 7, 8 and 9 without trumps. All contracts for 10 tricks are worth 10.

| What happened | Buyer | Defenders |
|---|---|---|
| Nobody played | gets 10 × worth from the pot | nothing |
| Made | gets 10 × worth from the pot, and pays the defenders | get worth × their tricks from the buyer |
| One trick short | pays 10 × worth into the pot, and the defenders | get worth × their tricks |
| Two or more short ("solo") | pays double | get double |

If the defence makes too few tricks together, the defender who is short pays the buyer: 10 × worth less the own tricks for one missing trick, 20 × worth for two or more. In that case nothing comes out of the pot.

## 8. The end

The game ends when the pot is empty, or after 40 hands. The most points win.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How much goes into the pot? | ★ **100 each**, or 50 for a short game, or 300. Greek Wikipedia mentions pots of 30 and 50, which take 40 minutes to an hour. |
| The pot | ★ **Never holds more than at the start**, and the game stops after 40 hands. That is my own rule, so that no game goes on for ever. · No limit. |
| Playing only a pass-out hand | ★ **New cards.** · All play for the fewest or most tricks. |
| Four players | ★ **No.** · Yes, the dealer sits out. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Greek Wikipedia, *Πρέφα*: https://el.wikipedia.org/wiki/Πρέφα
- Read on 30 December 2026: Pagat, *Prefa*, which has no rules of its own: https://www.pagat.com/preference/prefa.html

- Prefa has many local rules for the defence and for paying. A regular player should check sections 5 and 7.
- The Wikipedia page names its sources only in general.
