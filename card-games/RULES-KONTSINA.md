# Kontsina (Κοντσίνα, Κολτσίνα): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/kontsina` follows this document.

Kontsina is the simple Greek fishing game that many learn as children. Play a card, and take cards from the table with it.

## 1. Players and cards

- **2 players**, or **4 in two pairs** with partners opposite each other.
- One pack of 52 cards. An ace counts 1, and 2 to 10 count their number. Kings, queens and jacks have no number.
- Play runs **counter-clockwise**, like the other games on the site.

## 2. The deal

Everyone gets 4 cards, and 4 lie open on the table. When all hands are empty everyone gets 4 new ones, until the pack is gone. No more cards go to the table. The player after the dealer starts.

## 3. Your turn

You play one card, in one of these ways:

- **Take one equal card.** A 7 takes a 7, and a queen takes a queen.
- **Take one sum.** An 8 takes 5 and 3 together. Only numbers add up.
- **Lay the card down.** You may do that even when you could take something.

You take **one** card or **one** sum, never more. After the last card, whoever took last also gets what is left on the table.

## 4. Points in a round

| What you took | Points |
|---|---|
| Most cards | 2, or nobody if both have 26 |
| Most clubs | 1, or nobody if both have the same |
| 2♣, "the good two" | 1 |
| 10♦, "the good ten" | 1 |

## 5. Winning

The first side with **11 points** wins (or 21, if you choose that). If both get there, the higher score wins. If they are equal, another round is played.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How long is a game? | ★ **11 or 21 points**, chosen at the start. · A number of rounds, and whoever wins more of them wins (Pagat’s main rule). |
| How many can one card take? | ★ **One card or one sum** (Pagat). · Everything that fits, as in Diloti. |
| Three players? | ★ **No.** · Yes, each alone (Pagat mentions it). |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Pagat, *Kontsina*: https://www.pagat.com/fishing/kontsina.html

- **11 points** is my own shorter choice. Pagat names 21.
