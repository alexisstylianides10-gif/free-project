# Koum Kan (Κουμκάν): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/koumkan` follows this document.

Koum Kan is the Greek rummy with two packs. Put sets and runs on the table and empty your hand first.

## 1. Players and cards

- **2 to 4 players**, each alone.
- Two packs of 52 cards and **2 jokers**, 106 cards.
- Play runs **counter-clockwise**, like the other games on the site.

## 2. The deal

Everyone gets 10 cards. One card is turned up and starts the pile of thrown cards. The player after the dealer starts.

## 3. Groups

- **A set:** 3 or 4 cards of one rank in different suits.
- **A run:** 3 or more cards in a row in one suit. The ace is low (A 2 3) or high (Q K A), never in the middle.
- **A joker** stands for any card. A group holds only one.

## 4. Your turn

1. Take one card: the top of the pack, or the top of the pile.
2. If you like, put groups on the table. Once you have a group of your own there, you may add cards to **any** group.
3. Throw one card. A card you just took from the pile can't go back at once, unless it is your last one.

You are out as soon as your hand is empty, also without throwing a card.

When the pack is gone, the pile is shuffled and turned over once. When it is gone again, everybody counts.

## 5. Points

Whoever goes out writes nothing. The others write what they still hold:

| Card | Points |
|---|---|
| 2 to 10 | their number |
| King, queen, jack | 10 |
| Ace | 1 |
| Joker | 20 |

The game ends when somebody has **100 points** (or 200). The **fewest** points win. If two share the lowest score, another hand is played.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| Aces in the hand | ★ **1 each.** · The first 1, every other one 11 (Greek Wikipedia). |
| Taking a joker from the table for the real card | ★ **Not possible.** · Allowed (Greek Wikipedia). |
| Cards at the start | ★ **10** (Greek Wikipedia). · 11 (Pagat’s list of Greek games). |
| How many jokers in a group? | ★ **One.** · Any number. |
| End of the game | ★ **100 or 200 points.** · A player with too many points drops out and can buy back in. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Greek Wikipedia, *Κουμ Καν*: https://el.wikipedia.org/wiki/Κουμ_Καν
- Read on 30 December 2026: Pagat’s page on Greece, which has no rules for it: https://www.pagat.com/national/greece.html
- Seen only as a search summary: https://kanones.gr/trapoula/koum-kan/

- The Wikipedia page names no sources itself, and says little about the end of the pack, the length of a game or the suits in a set. Those parts are my choices.
