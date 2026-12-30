# Bourloto (Μπουρλότο): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/bourloto` follows this document.

Bourloto is the Greek relative of Belote, and close to Pilotta. Two pairs, 32 cards, and one side chooses trumps.

## 1. Players and cards

- **4 players in two pairs**, partners opposite each other. 32 cards, 7 to ace.
- Play runs **counter-clockwise**, like the other games on the site.

| | Order and points |
|---|---|
| Trumps | J 20, 9 14, A 11, 10 10, K 4, Q 3, 8 0, 7 0 |
| Other suits | A 11, 10 10, K 4, Q 3, J 2, 9 0, 8 0, 7 0 |

## 2. Choosing trumps

1. Everyone gets 5 cards and one is turned up. In turn you may take its suit as trumps, or pass.
2. If all four pass, there is a second round in which any suit may be named.
3. If all pass again, new cards are dealt by the next dealer.

Then everyone gets 3 more cards. The dealer's last card is the one turned up.

If its suit became trumps, whoever holds the 7 of that suit gets the turned card, and the dealer gets the 7. The app does this by itself.

## 3. Runs and fours

They are laid open before the first trick, and **both sides count theirs**. For runs the order is A K Q J 10 9 8 7 in every suit.

| What | Points |
|---|---|
| 3 in a row | 20 |
| 4 in a row | 50 |
| 5 or more in a row | 100 |
| Four of a kind, any rank | 100 |
| King and queen of trumps, "bourloto" | 20 |

## 4. Playing

The player after the dealer leads. You must follow suit. Without the suit you must play a trump. In both cases you must go **higher** than the best card so far if you can, also when your partner is winning.

## 5. Counting

The last trick brings 10 points more, or **90** if one side took all eight tricks.

- The side that chose trumps has **more** than the others: each side writes its own points.
- It has the same or less: the others write **everything**. This is called *mesa*.

The first side with **1000 points** wins (or 500). If both get there, the higher score wins. If they are equal, another hand is played.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| Must you beat your own partner? | ★ **Yes** (Pagat’s main rule). · No, only follow suit (common in cafés). |
| How long is a game? | ★ **500 or 1000 points**, chosen at the start. Pagat names 1000. |
| The 7 of the turned suit | ★ **Swapped by the app**, because it almost always helps. · Only if the player wants to. |
| Both sides over the target with equal points | ★ **One more hand.** · Two more (Pagat). |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Pagat, *Mpourloto*: https://www.pagat.com/jass/mpourloto.html

- Pagat plays clockwise and gives a total of 152 card points without saying clearly whether the last trick’s 10 are in it. With the values above they make 162.
- I don’t know how much of this is the same in northern Greece today.
