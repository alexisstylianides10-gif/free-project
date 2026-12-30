# 66, Eksintaeksi (Εξηνταέξι): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/eksintaeksi` follows this document.

A quick duel for two. Reach 66 card points first.

## 1. Players and cards

- **2 players**, 24 cards: A 11 points, 10 10, K 4, Q 3, J 2, 9 0. This is also their order, in every suit.

## 2. The deal

Both get 6 cards. The next card is turned up and shows the trumps. It lies under the pack and is drawn last. The player who did not deal leads.

## 3. While there is a pack

- You may play **any** card. The higher card of the suit led wins, and a trump beats other suits.
- After each trick both draw a card, the winner first.
- **King and queen of one suit:** lead one of them and get **20 points**, or **40** in trumps. They count once you have won a trick.
- **The 9 of trumps:** when it is your turn to lead and you have won a trick, you may swap it for the card turned up.

## 4. Closing

When it is your turn to lead you may **close** the pack. Nobody draws any more, and the rules of section 5 apply.

## 5. When the pack is empty or closed

You must follow suit, and win the trick if you can. Without the suit you must play a trump. Kings and queens bring no extra points any more. If the pack is empty and not closed, the last trick brings 10 points.

## 6. Winning a hand

The app ends the hand as soon as somebody has 66 points. You don't have to say it.

| The other player has | You get |
|---|---|
| 33 points or more | 1 |
| fewer than 33 | 2 |
| no trick | 3 |

If you closed and the other player reaches 66 first, or nobody does, the other gets 2 points, or 3 if the other had no trick when you closed. If the cards run out without closing and nobody has 66, more points win, and equal points win nothing.

The first with **7 points** wins the game (or 11).

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How long is a game? | ★ **7 or 11 points**, chosen at the start. |
| Saying "66" | ★ **Not needed**, the app counts. · You must say it, and lose points if you are wrong. |
| King and queen after closing | ★ **No points.** · They still count (as in Schnapsen). |
| The other player’s 9 of trumps after closing | ★ **Can’t be swapped any more.** · Can be swapped at once. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Pagat, *66*: https://www.pagat.com/marriage/66.html
- Read on 30 December 2026: Pagat, *Schnapsen*, for comparison: https://www.pagat.com/marriage/schnaps.html

- These are the rules as they are played in Germany. I found no page with rules that are special to Greece.
