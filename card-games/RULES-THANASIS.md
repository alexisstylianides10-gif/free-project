# Thanasis (Θανάσης): rules for the app

**Status: built on 30 December 2026 with every ★ choice below, not approved yet.** You asked for this game without questions, so I made the choices. Say which ones you want changed. The engine in `packages/thanasis` follows this document.

Thanasis is a rummy where nothing goes on the table. Get all ten cards into groups in your hand, and close.

## 1. Players and cards

- **2 to 4 players**, each alone.
- Two packs of 52 cards and **4 jokers**, 108 cards.
- Play runs **counter-clockwise**, like the other games on the site.

## 2. The deal

Everyone gets 10 cards. One card is turned up. **Every card of its rank is wild**, and so are the jokers. A joker is never turned up.

## 3. Groups

- **A set:** 3 or 4 cards of one rank in different suits.
- **A run:** 3 or more cards in a row in one suit. The ace is low or high.
- A group holds at most **one** wild card.

## 4. Your turn

You draw a card from the pack. The app does that for you, because there is no other choice. Then you throw one card. Thrown cards lie open and are never used again.

If the ten cards you keep are all in groups, you may **close** with the card you throw.

## 5. Points

Whoever closes writes nothing. The others show their hands, and the app finds their best groups. They write the cards that are left over: 2 to 10 their number, pictures 10, an ace 1, a joker 20. If the pack runs out, everybody counts.

The game ends when somebody has **100 points** (or 200). The **fewest** points win. If two share the lowest score, another hand is played.

## House rules

★ is what the app does now.

| Question | Options |
|---|---|
| How many packs? | ★ **Two packs and four jokers.** · One pack for two players. |
| How many wild cards in a group? | ★ **One.** · Any number. |
| What is wild? | ★ **Jokers and the whole rank of the card turned up.** · Jokers and only that one card. |
| End of the game | ★ **100 or 200 points.** · A number of hands agreed before. |

## What the app does by itself

- It shuffles, deals, checks every move and counts. A player's cards are never sent to anyone else.
- Hints and the hard bot use only what that player could know. They deal out hands the others could hold and play them to the end.
- Bots, lessons, friends rooms and the clock work as in the other games. There is no review of finished hands yet.

## Sources and doubts

- Read on 30 December 2026: Greek Wikipedia, *Θανάσης (παιχνίδι)*: https://el.wikipedia.org/wiki/Θανάσης_(παιχνίδι)

- **This is the least certain game of all.** That page is short and names no sources. It gives the ten cards, the groups, drawing one and throwing one, the dead thrown cards, the points and that the fewest win. The number of packs, the limit of one wild card, the ace, the jokers’ 20 points and the length of a game are my choices.
- Please ask somebody who plays it.
