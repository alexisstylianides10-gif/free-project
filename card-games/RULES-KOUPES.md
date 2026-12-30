# Koupes (Κούπες): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/koupes` follows this document.

Koupes is Hearts. Avoid the hearts and the queen of spades.

## 1. Players and cards

- **4 players**, each alone. One pack of 52 cards, ace high.
- Play runs **counter-clockwise**, like the other games on the site.

## 2. The deal and passing

Everyone gets 13 cards. Before playing, everyone passes 3 cards on: in the first hand to the right, then to the left, then across, and in the fourth hand nobody passes. Then it starts again.

## 3. The lead

Whoever holds the 2♣ leads it to the first trick.

## 4. Which cards you may play

- Follow suit if you can. If you can't, play anything.
- In the first trick you may not throw a card with points, unless you have nothing else.
- You may lead hearts only after a heart has been thrown, or when you have only hearts.

There are no trumps. The highest card of the suit led takes the trick.

## 5. Points

Each heart costs 1 point and the Q♠ costs 13. If one player takes all 26, that player gets nothing and the others get 26 each.

The game ends when somebody has **50 points** (or 100). The **fewest** points win. If two share the lowest score, another hand is played.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How long is a game? | ★ **50 or 100 points**, chosen at the start. |
| Passing | ★ **Right, left, across, none.** · Always to the same side. · Never. |
| The jack of diamonds | ★ **Nothing special.** · Takes 10 points away. |
| All 26 points | ★ **The others get 26.** · The player may take 26 off instead. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Greek Wikipedia, whose page *Κούπες* leads to Microsoft Hearts: https://el.wikipedia.org/wiki/Microsoft_Hearts

- You called it "a Greek version of Hearts". I found no source for rules that are special to Greece, so this is Hearts as it is commonly played. If you know a Greek rule, tell me.
