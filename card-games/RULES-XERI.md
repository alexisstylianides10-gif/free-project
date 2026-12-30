# Xeri (Ξερή): rules for the app

**Status: approved on 30 December 2026, with every ★ default.** The engine in `packages/xeri` follows this document.

Xeri is a quick game of matching. Everyone plays cards onto one pile. Match the top card and the whole pile is yours. Match a card that lies there **alone** and you make a *xeri*, which is worth the most.

- Rules marked **[Qn]** differ between sources. The text shows the approved default. The choices are in [section 7](#7-house-rules).
- The rules follow Pagat's page on Xeri, written with two Greek players. Cyprus also has a related game, Bastra. See **[Q1]**.

---

## 1. Players and cards

- **2 players**, or **4 in two teams** with partners opposite each other. **[Q2]**
- One pack of 52 cards, no jokers. Suits and ranks have no order: only equal ranks matter.
- Play runs **counter-clockwise**.

## 2. The deal

1. The first dealer is chosen at random. The deal passes to the next player after each round.
2. Each player gets **6 cards**. Four cards go face up on the table, one on top of the other. They start the pile.
3. If the top card of the four is a jack, or the top two are equal, the cards are shuffled and dealt again. **[Q3]**
4. The player after the dealer starts.
5. When all hands are empty, everyone gets 6 new cards from the pack. No new cards go to the table. With 2 players this makes 4 deals in a round, with 4 players 2 deals.

## 3. Playing a card

On your turn you play one card, any card you like, on top of the pile.

- **Same rank as the top card:** you take the whole pile, with your own card.
- **A jack:** takes the whole pile, whatever is on top.
- **Anything else:** it stays on top, and the next player goes.
- **On an empty table** every card just stays there, a jack too.

Cards you take go face down. With 4 players, partners share what they take.

After the last card of the round, whoever took a pile last also gets the cards left on the table. That is never a xeri.

## 4. The xeri

If exactly **one** card lies on the table and you take it with a card of the **same rank**, you make a xeri: **10 points**.

- A jack on a lone jack: **20 points**. **[Q4]**
- A jack on any other lone card takes it, but is no xeri.
- A xeri counts right up to the last card of the round. **[Q5]**

## 5. Points in a round

| What you took | Points |
|---|---|
| Each ace, king, queen, jack and 10 | 1 (20 together) |
| 10♦, "the good ten" | 1 more, so 2 in all |
| 2♣, "the good two" | 1 |
| Most cards (27 or more) | 3, or nobody if both have 26 **[Q6]** |
| Each xeri | 10 |
| Each xeri with a jack | 20 |

Without xeris a round has **25 points**, or 22 if both have 26 cards.

### Example

Ana takes 30 cards. Among them are 11 aces, kings, queens, jacks and tens, one of which is the 10♦. She made one xeri. Bill takes 22 cards with the other 9, and the 2♣.

- Ana: 11 + 1 (10♦) + 3 (most cards) + 10 (xeri) = **25**
- Bill: 9 + 1 (2♣) = **10**

## 6. Winning

The first side to have **101 points** at the end of a round wins. **[Q7]** If both have 101 or more, the higher score wins. If they are equal, another round is played.

## 7. House rules

★ is the approved default.

| | Question | Options |
|---|---|---|
| **Q1** | Greek Xeri or Cypriot Bastra? | ★ **Greek Xeri**, as you asked. · **Bastra**: 4 cards each, all cards lie side by side, and you may also take cards that add up to yours (a 9 takes 5 and 4). That is a different game, not a house rule. It could come later as a game of its own. |
| **Q2** | How many players? | ★ **2, or 4 in two teams.** · Only 2. · 4 players, each for themselves. |
| **Q3** | A jack or a pair on top of the first four cards | ★ **Shuffle and deal again** (Pagat's main rule), so that nobody starts with a lucky gift. · Play on. |
| **Q4** | Jack on a lone jack | ★ **20 points** (most sources). · 25 (Pagat, variant). · 30 (some Greek sites). · Nothing (Bastra). |
| **Q5** | Can the dealer's very last card make a xeri? | ★ **Yes** (Pagat's main rule). · No (variant). |
| **Q6** | Both sides have 26 cards | ★ **Nobody gets the 3 points.** · Both get 3 (Bastra). |
| **Q7** | How long is a game? | ★ **101 points**, about 4 rounds. · 51, about 2 rounds. · 151, about 6 rounds. · A fixed number of rounds, and whoever wins more of them wins. |
| **Q8** | Is the bottom card of the pack shown at the start? | ★ **No.** · Yes, everyone may see it (Pagat, variant). |

The lengths in Q7 come from a quick simulation with simple players: 20,000 rounds, and 5,000 games for each length. They made about 2 xeris in a round.

## 8. What the app does by itself

- It shuffles, deals, takes and counts.
- Everyone sees the top card, how many cards are in the pile, how many cards each side has taken, and each xeri.
- As at a real table, you may **not** look back through the pile or the cards that were taken. Remembering them is the skill in this game. The points for cards are therefore shown only when the round ends.
- Hints and the hard bot only use cards that have been face up. They never see hidden cards.
- Bots, lessons, friends rooms and the clock work as in the other games.

## 9. Sources and doubts

Read on 30 December 2026:

- Pagat, *Xeri*: https://www.pagat.com/fishing/xeri.html
- Wikipedia, *Bastra*: https://en.wikipedia.org/wiki/Bastra

Seen only as search summaries, because this environment can't open the pages: kanones.gr, zizanio.gr, foxbet.gr, cardgamesgr.blogspot.com.

What is less certain:

- **101 points** comes from those summaries. Pagat names an agreed number of rounds, or 151 points.
- **Two sources disagree on small things:** one gives 4 points for most cards, and one names the 2♠ instead of the 2♣. I kept Pagat's values.
- **Cyprus:** I found no source for Xeri as played there, only Bastra, and that part of Wikipedia's page has no references. A Cypriot player should say which of the two people expect.
