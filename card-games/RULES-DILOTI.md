# Diloti (Δηλωτή): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/diloti` follows this document.

Diloti is the big brother of Xeri and Kontsina. You take cards by their sum, and you can declare a number and come back for it.

## 1. Players and cards

- **2 players**, or **4 in two pairs** with partners opposite each other.
- One pack of 52 cards. An ace counts 1, and 2 to 10 count their number. Pictures have no number.
- Play runs **counter-clockwise**, like the other games on the site.

## 2. The deal

Everyone gets 6 cards, and 4 lie open on the table. When all hands are empty everyone gets 6 new ones, until the pack is gone. If three or four of the first cards on the table are the same picture, the cards are dealt again, because they could never all be taken.

## 3. Taking

- **A number** takes every card and every sum that makes its number, all at once. A 9 takes 9, 5 and 4, and 8 and 1 together. You may also take less.
- **A picture** takes exactly one equal picture. If there is one, you **must** take it.
- A card that takes nothing is laid on the table. You may lay a number even when it could take something.

## 4. Declaring

You may put your card together with cards from the table and declare a number from 1 to 10. You must hold a card with that number.

- **A simple declaration** is one sum, like 3 and 5 for 8. The other side may **raise** it: with a 2 it becomes 10, if they hold a 10.
- **A group** has several parts that each make the number, like 8, and 5 and 3. Nobody can raise it.
- Anybody with the right card can take a declaration. It is always taken whole.
- There is only one declaration for each number. A second one for the same number joins it.

## 5. Keeping your word

While your declaration lies on the table, you may only take cards or add to a declaration for the same number. You may not lay a card down, and you must keep the card you need until you use it for your declaration.

## 6. Xeri

If you take **everything** that lies on the table, that is a xeri: **10 points**. It does not count with the very first card of a round. The cards left at the end go to whoever took last, and are no xeri.

## 7. Points in a round

| What you took | Points |
|---|---|
| Most cards | 4, or nobody if both have 26 |
| Each ace | 1 |
| 10♦, "the good ten" | 2 |
| 2♣, "the good two" | 1 |
| Each xeri | 10 |

## 8. Winning

The first side with **61 points** wins (or 121). If both get there, the higher score wins. If they are equal, another round is played.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How long is a game? | ★ **61 or 121 points**, chosen at the start. |
| Lay a number although it could take something | ★ **Allowed.** · Not allowed. |
| A xeri with the very first card | ★ **Does not count.** · Counts. |
| Two equal pictures on the table | ★ **Take one.** · Take both. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Pagat, *Diloti*: https://www.pagat.com/fishing/diloti.html

- Details of declaring differ between groups. Somebody who plays Diloti should try the raising and the groups.
