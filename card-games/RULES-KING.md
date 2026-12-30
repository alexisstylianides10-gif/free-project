# King (Κινγκ): rules for the app

**Status: approved on 30 December 2026, with every ★ default.** The engine in `packages/king` follows this document.

King is a set of small trick-taking games in a row. First you try **not** to win certain things, then you choose trumps and try to win tricks.

- Rules marked **[Qn]** differ between sources. The text shows the approved default. The choices are in [section 8](#8-house-rules).
- **I found no source for how King is played in Greece or Cyprus.** This draft combines the Turkish and Flemish versions on Pagat. See [section 11](#11-sources-and-doubts).

---

## 1. Players and cards

- 4 players, **everyone for themselves**. No partners. **[Q1]**
- One pack of 52 cards, no jokers. Each player gets 13.
- Cards rank A K Q J 10 9 8 7 6 5 4 3 2, ace highest.
- Play runs **counter-clockwise**, so the next player is the one on your right. **[Q2]**

## 2. The ten hands [Q3]

Six hands take points away, in this order. Then come four trump hands.

| Hand | Name | What it costs or brings | Whole hand |
|---|---|---|---|
| 1 | No tricks (Όχι μπάζες) | −20 for each trick | −260 |
| 2 | No hearts (Όχι κούπες) | −20 for each heart | −260 |
| 3 | No queens (Όχι ντάμες) | −50 for each queen | −200 |
| 4 | No kings or jacks (Όχι ρηγάδες και βαλέδες) | −30 for each king or jack | −240 |
| 5 | No king of hearts (Όχι ρήγας κούπα) | −160 for K♥ | −160 |
| 6 | No last two (Όχι οι δύο τελευταίες) | −90 for each of the last two tricks | −180 |
| 7–10 | Trumps (Κόζια) | **+25** for each trick | +325 each |

The six cost 1300 together and the four bring 1300, so the four final scores always add up to **0**. **[Q4]**

## 3. The deal

1. The first dealer is chosen at random. The deal passes to the right after each hand.
2. The player to the dealer's right leads to the first trick.
3. In hands 7 to 10 that player looks at their cards and **chooses the trump suit**, then leads. Everyone chooses exactly once. **[Q5]**

## 4. Playing a trick

- Any card may be led, apart from hearts in hands 2 and 5 (section 5).
- You must **follow suit** if you can.
- The highest card of the suit led wins, unless a trump was played. Then the highest trump wins.
- The winner leads to the next trick.

## 5. Extra rules in the hands that cost points

- **Leading hearts:** in "No hearts" and "No king of hearts" you may not lead a heart while you have any other suit. **[Q6]**
- **No holding back:** in hands 2 to 5 you may not save a card that costs points in order to give it to someone you pick. **[Q7]**
  - If you can't follow suit, you must throw a card that costs points if you have one.
  - If you hold such a card in the suit led, and a higher card of that suit is already in the trick, you must play it.
- **Early end:** hands 2 to 5 stop after the trick in which the last costly card falls.

## 6. Extra rule in the trump hands

- If you can't follow suit, you must play a trump if you have one. It doesn't have to beat the trumps already played. **[Q8]**

## 7. Winning

After ten hands the highest score wins. Equal scores share the place. **[Q9]**

### Example

| | Ana | Bill | Chris | Dora | Sum |
|---|---|---|---|---|---|
| No tricks: 2, 5, 3, 3 | −40 | −100 | −60 | −60 | −260 |
| No queens: 0, 1, 3, 0 | 0 | −50 | −150 | 0 | −200 |
| Trumps: 6, 3, 2, 2 | +150 | +75 | +50 | +50 | +325 |

## 8. House rules

★ is the approved default.

| | Question | Options |
|---|---|---|
| **Q1** | How many players? | ★ **4.** · Also 3, with 36 cards and other values (Wikipedia): possible later. |
| **Q2** | Direction | ★ **Counter-clockwise**, as in Pilotta, Biriba and Turkish King. · Clockwise (Flemish and Russian King). |
| **Q3** | Which hands, and how many? | ★ **10 hands in a fixed order.** Easiest to learn, and the shortest. · 20 hands as in Turkey: each player chooses 3 costly hands and 2 trump hands, and no costly hand is played more than twice. Better tactics, about twice as long. · 12 hands: the six costly ones, then the same six again bringing points (Russian). |
| **Q4** | Values | ★ **As in section 2.** · Turkish: tricks −50, hearts −30, queens −100, kings and jacks −60, K♥ −320, last two −180 each, trump tricks +50. These only add up to 0 over 20 hands. · Flemish: small numbers from 1 to 5. |
| **Q5** | Who chooses trumps? | ★ **The player to the dealer's right, who also leads.** · The dealer chooses and the next player leads. · The last card dealt decides. |
| **Q6** | When may hearts be led in hands 2 and 5? | ★ **Only when you have nothing else** (Flemish club rules and Wikipedia). · Also once a heart has been thrown (Turkish). · Always. |
| **Q7** | Must you give away costly cards? | ★ **Yes, both rules in section 5** (Turkish; Flemish club rules are close). It stops two players from teaming up on a third, which matters for ranked games later. · No, throw what you like. |
| **Q8** | No card of the suit led in a trump hand | ★ **You must trump, but needn't go higher** (Turkish). · You must also go higher if you can, as in Pilotta. · Play anything (basic Flemish). |
| **Q9** | Equal scores at the end | ★ **They share the place.** My choice: no source says. · One more trump hand. |

## 9. Rules left out

- Playing a trump hand without trumps. Turkish King forbids it.
- Buying the right to choose trumps by giving away tricks (some Flemish groups).
- Asking for a new deal with a bad hand, for example no card above the 10 in a trump hand (Turkish, on Wikipedia).
- 7th and last trick instead of the last two (Flemish).

## 10. What the app does by itself

- It shuffles, deals and counts, shows which hand is being played, and only allows legal cards. If a card is refused, it says which rule is in the way.
- Everyone can see the costly cards each player has taken, and the last trick.
- Bots, hints, lessons, friends rooms and the clock work as in the other games.

## 11. Sources and doubts

Read on 30 December 2026:

- Pagat, *Rıfkı (Turkish King)*: https://www.pagat.com/compendium/rifki.html
- Pagat, *Kingen* (Flemish King): https://www.pagat.com/compendium/kingen.html
- Wikipedia, *King* and *Turkish king*: https://en.wikipedia.org/wiki/King_(card_game), https://en.wikipedia.org/wiki/Turkish_king

What is less certain:

- **Greece and Cyprus:** Pagat's list of countries for King names neither, and searches in Greek found nothing. Someone who plays it there should check this file, above all Q3, Q4, Q6 and Q8.
- **The values in section 2** are not from the pages above. I only saw most of them in search summaries of pages I couldn't open. The −90 for each of the last two tricks is my own: it is what makes the total 0.
- **The Greek names** of the hands are my translations.
