# Cypriot Pilotta (Πιλόττα): rules for version 1

**Status: approved on 30 December 2026, with every ★ default.** The engine in `packages/pilotta` follows this document.

This describes the *palaristi* (παλαριστή) game: four players, two partnerships, bidding in points.

- Rules marked **[Qn]** differ between sources, or no source settles them. The text shows the approved default. The choices are in [section 12](#12-house-rules).
- Rules without a mark are agreed by the sources that cover them, apart from the outliers listed in section 13.

---

## 1. Players and cards

- 4 players in 2 teams. Partners sit opposite each other.
- 32 cards: 7, 8, 9, 10, J, Q, K, A in ♠ ♥ ♦ ♣.
- Everything (dealing, bidding, playing) runs **counter-clockwise**, so the next player is the one on your right.

## 2. Deal

- The first dealer is chosen at random.
- Each player gets 8 cards, dealt **3, then 2, then 3**, starting with the player on the dealer's right.
- The deal passes to the player on the dealer's right for the next hand. **[Q1]**

## 3. Bidding (ποντάρισμα)

1. The player on the dealer's right speaks first.
2. On your turn you **bid** a number and a trump suit ("90 spades"), **pass** (πάσο), or **close** the other team's bid (section 4).
3. The lowest bid is **80**. Every bid is a multiple of 10 and higher than the last one. Players often say "8, 9, 10" for 80, 90, 100.
4. You may bid again after passing. **[Q2]**
5. The auction ends when a bid is followed by **three passes in a row**.
6. If all four players pass at the start, nobody scores and the next dealer deals.
7. There is no "no trumps" or "all trumps" bid. No source mentions one.
8. There is no separate "capot" bid. You can bid any number up to 820, the most one team can make in a hand (250 for capot + 550 declarations + 20 pilotta).

The last bidder's team are the **bidders**. The other team are the **defenders**.

## 4. Closed game: the Cypriot contra (κλειστό)

- A defender who thinks the bid will fail can **close** the game. This doubles the bid (×2).
- The bidding team can answer by **reopening** it, which makes the bid ×4. Sources call this "ανοίγω" or "ξανακλείνω".
- You can close only on your own turn, and only the other team's current bid. No further bids are allowed. The bidder and then their partner may reopen, and then play starts. **[Q3]**

Scoring for a closed game is in section 9.

## 5. Card ranking and points

| Trumps (κόζια), high to low | Points | | Other suits, high to low | Points |
|---|---|---|---|---|
| J | 20 | | A | 11 |
| 9 | 14 | | 10 | 10 |
| A | 11 | | K | 4 |
| 10 | 10 | | Q | 3 |
| K | 4 | | J | 2 |
| Q | 3 | | 9 | 0 |
| 8 | 0 | | 8 | 0 |
| 7 | 0 | | 7 | 0 |

The cards total 152 (62 in trumps, 30 in each other suit). The last trick (πίσω / πατινή) adds 10, so each hand is worth **162**.

## 6. Playing the tricks (μπάζες)

The player on the **dealer's right** leads the first trick, whoever won the auction. **[Q4]** The winner of a trick leads the next.

What you may play:

1. **You have the suit that was led:** you must play it.
   - If the suit is not trumps, any card of it is allowed. You never have to beat anything, even if someone has already trumped.
   - If the suit **is** trumps, you must beat the highest trump in the trick if you can. If you can't, play any trump.
2. **You don't have that suit but you have trumps:** you must trump (τσακίζω).
   - If the trick already has a trump, you must play a higher one if you can.
   - If you can't, you must still play one of your lower trumps.
3. **You have neither:** play anything. You cannot win the trick.

**There is no exception when your partner is winning.** You must still trump, and still go higher. This is a real difference from French Belote.

The highest trump wins the trick. If there are no trumps, the highest card of the suit led wins.

## 7. Declarations (δηλώσεις)

Runs use the normal order: **A K Q J 10 9 8 7**.

| Declaration | Cards | Points |
|---|---|---|
| Τρίτη / τιέρτσα | 3 in a row, same suit | 20 |
| Πενήντα / τετάρτη | 4 in a row, same suit | 50 |
| Εκατό / πέμπτη | 5 or more in a row, same suit | 100 |
| Four of a kind | four A, 10, K or Q | 100 |
| Four of a kind | four 9s | 150 |
| Four of a kind | four Js | 200 |

- Four 7s or four 8s score nothing.
- A player can have several declarations, but one card cannot be used in two of them. (Pilotta is the exception, section 8.) If four of a kind uses a card from a run, what is left of the run still counts if it is 3 cards or more. No source covers this.
- A run of 6, 7 or 8 is one declaration worth 100. It beats a shorter run. **[Q5]**

**When:** announce during the first trick, before you play your card. Show the cards in the second trick, before you play your card. A declaration that is not announced and shown does not count. How the app handles this: **[Q6]**

**Who scores:** only the team with the single **highest** declaration. That team scores **all** of its declarations, from both partners. The other team scores none.

**Which is highest,** compared in this order:

1. Four Js, then four 9s, then four of a kind worth 100, then runs, longer before shorter. Four of a kind beats a run of 5, although both are worth 100.
2. Between two fours worth 100: A, then 10, then K, then Q. **[Q7]**
3. Between runs of the same length: the one with the higher top card.
4. Same length and same top card: the one in **trumps** wins.
5. Still equal: **neither team** scores any declarations. **[Q8]**

## 8. Pilotta (πιλόττα)

- One player holds both the **K and Q of trumps**: **20 points**.
- Say "pilotta" when you play the first of the two and "re-pilotta" when you play the second. It is not announced in the first trick like the others.
- A higher declaration by the other team **never cancels it**.
- Its cards can also be part of another declaration. For example, A K Q of trumps is 20 + 20.
- What happens to it when the bidders fail: **[Q9]**

## 9. Scoring a hand

### Did the bidders make it?

Add the bidders' trick points, their valid declarations and their pilotta. If the total is **equal to or more than the bid**, they made it. **[Q10]**

This is checked on the **exact points, before rounding**. 79 does not make 80.

Bidders who win no trick at all have failed, even if their declarations alone reach the bid.

### What each team writes down

The score sheet is in tens, so a bid of 100 is written as 10.

| Result | Bidders | Defenders |
|---|---|---|
| **Made** | bid + own trick points + own declarations and pilotta | own trick points + own declarations and pilotta |
| **Failed** (μέσα) | 0 | bid + 16 + all declarations and pilotta from both teams |
| **Closed, made** | bid ×2 + 16 + all declarations and pilotta | 0 |
| **Closed, failed** | 0 | bid ×2 + 16 + all declarations and pilotta |
| **Reopened** | the winners score as for closed, with bid ×4 | the losers score 0 |

"All declarations" means the ones that were valid under section 7. Cancelled declarations score for nobody.

### Rounding

| Last digit | Rounds |
|---|---|
| 0 to 5 | down (85 → 8) |
| 7 to 9 | up (87 → 9) |
| 6 | see below |

Two trick totals that add to 162 always round to **16**, except when both end in 6 (such as 126 and 36). Then one team rounds up and the other down. The bidders round **up**. **[Q11]**

### Capot (καπό): one team wins all 8 tricks

- Tricks count **25** on the sheet instead of 16, and 250 when checking whether the bid was made.
- If the bidders do it, the defenders still score their own valid declarations and pilotta, unless the game was closed.
- If the **defenders** do it (ανάποδο καπό), the bid has failed and they score bid + 25 + all declarations and pilotta. **[Q12]**
- In a closed game, 25 also replaces 16. The sources don't cover this. **[Q13]**

## 10. Examples

These use the defaults.

| # | Situation | Bidders | Defenders |
|---|---|---|---|
| 1 | Bid 100. Tricks 112 – 50. | 10 + 11 = **21** | **5** |
| 2 | Bid 100. Tricks 98 – 64. Failed. | **0** | 10 + 16 = **26** |
| 3 | Bid 120. Tricks 96 – 66, bidders have a run of 3. 96 + 20 = 116, so it failed, even though 116 would round to 12. | **0** | 12 + 16 + 2 = **30** |
| 4 | Bid 90. Tricks 101 – 61, defenders have pilotta. | 9 + 10 = **19** | 6 + 2 = **8** |
| 5 | Bid 110. Tricks 126 – 36 (both end in 6). | 11 + 13 = **24** | **3** |
| 6 | Bid 100, bidders win every trick and have a run of 4. | 10 + 25 + 5 = **40** | **0** |
| 7 | Bid 100, closed, made. | 20 + 16 = **36** | **0** |
| 8 | Bid 100, closed and reopened, failed. | **0** | 40 + 16 = **56** |

## 11. End of the game

- The first team to reach **301** on the score sheet wins. **[Q14]**
- Every hand is played to the end. You cannot stop early to claim a win.
- If both teams pass the target in the same hand, the higher total wins. If the totals are equal, play another hand. **[Q15]**

---

## 12. House rules

**★** is the default, and the one in use. The engine can also be switched to the other option for Q9, Q10, Q11 and Q12, and to the targets in Q14. The rest are fixed. "Nobody covers it" means I found no source and the default is my own judgement.

### Most important: these change scores or strategy

| | Question | Options | What the sources say |
|---|---|---|---|
| **Q14** | Play to how many points? | **★ A: 301**, with 151, 251 and 351 as options · B: 351, same options | 301: pilotta.io, Pilotta Cyprus. 351: English Wikipedia, pilotta.com.cy, GameRules. Greek Wikipedia: over 3550 unrounded. |
| **Q10** | Is reaching the bid enough? | **★ A: yes** · B: the bidders must also have more points than the defenders | A: pilotta.io, pilotta.com.cy, Pilotta Cyprus. B: Greek Wikipedia. |
| **Q11** | Both trick totals end in 6. Who rounds up? | **★ A: the bidders** · B: the team that won the J of trumps | A: pilotta.io. B: Greek Wikipedia. Pilotta Cyprus says 96 → 9, without covering this case. |
| **Q12** | The defenders win all 8 tricks. | **★ A: 25 instead of 16** · B: they win the whole game at once | A: pilotta.io ("they take everything"); Greek Wikipedia gives 250 to whoever wins all 8. B: pilotta.com.cy. |
| **Q9** | The bidders have pilotta but fail. | **★ A: its 20 goes to the defenders** · B: the bidders always keep it | A: pilotta.io. B: English Wikipedia says nobody can take it away. |
| **Q3** | When can you close, and what happens to the auction? | **★ A: on your turn; bidding stops** · B: any defender, at any time, out of turn; bidding stops · C: only after the auction has finished | "Bidding stops": pilotta.com.cy. "During the auction": pilotta.io. Pilotta Cyprus suggests C. On-turn or out of turn: nobody covers it. |

### Smaller points

| | Question | Options | What the sources say |
|---|---|---|---|
| **Q1** | Who deals next? | **★ A: the player on the dealer's right** · B: on the left | A: Pilotta Cyprus ("the next position"). B: English Wikipedia, GameRules. |
| **Q2** | Can you bid again after passing? | **★ A: yes** · B: no | A: pilotta.io, Greek Wikipedia. B: GameRules. |
| **Q4** | Who leads the first trick? | **★ A: the dealer's right** · B: the winner of the auction | A: pilotta.io, both Wikipedias. B: GameRules. |
| **Q5** | Can a long run be split (8 in a row as 5 + 3 = 120)? | **★ A: no, always 100** · B: yes | A: Greek Wikipedia, for runs of 6 and 7. A run of 8: nobody covers it. |
| **Q6** | Announcing and showing declarations. | **★ A: the app offers it in trick 1 and you can decline; the winning team's cards are shown automatically in trick 2; "pilotta" is said for you** · B: strict: you must remember, and forgetting loses the points | The table rule is strict (show in trick 2; pilotta.com.cy allows 2 or 3). A is easier for beginners. |
| **Q7** | Order of the fours worth 100. | **★ A: A, 10, K, Q** · B: A, K, Q, 10 | A: the order of Greek Wikipedia's table. Nobody states it as a rule. |
| **Q8** | Best declarations exactly equal, neither in trumps. | **★ A: nobody scores declarations** · B: the team that announced first wins | A: pilotta.io, Greek Wikipedia, pilotta.com.cy. B: common in other Belote games. |
| **Q13** | Capot in a closed game. | **★ A: 25** · B: 16 | Nobody covers it. |
| **Q15** | Both teams pass the target in one hand. | **★ A: higher total wins** · B: the bidders win | A: pilotta.io. B: my suggestion, not from a source. |

## 13. Sources and confidence

| Source | Notes |
|---|---|
| [pilotta.io](https://pilotta.io/en/rules/): rules, [bidding](https://pilotta.io/en/bidding/), [declarations](https://pilotta.io/en/declarations/), [score](https://pilotta.io/en/score/) | The most complete. Describes the palaristi game. A commercial site. |
| [pilotta.com.cy academy](https://pilotta.com.cy/academy) | Greek and English. Detailed on card play. |
| [Greek Wikipedia](https://el.wikipedia.org/wiki/Πιλόττα) | Detailed, but marked as lacking citations. |
| [Pilotta Cyprus](https://pilottacyprus.blogspot.com/p/blog-page.html) and its [tournament rules](https://pilottacyprus.blogspot.com/p/blog-page_9.html) | A Cypriot players' site. The tournament rules cover conduct, not scoring. |
| [English Wikipedia](https://en.wikipedia.org/wiki/Pilotta), [Cyprus Alive](https://www.cyprusalive.com/files/media/pilottadetailspdf.pdf) | Nearly the same text, so counted as one source. |
| [GameRules](https://gamerules.com/rules/pilotta/) | Often the odd one out. |
| [Pagat](https://www.pagat.com/jass/pilotta.html) | Only links to rules by I. K. Zapitis, which I did not read. |

I found **no official federation rulebook**. Where sources agree, that is a consensus of websites. An experienced Cypriot player should read this before it is final.

Outliers I did not follow:

- GameRules gives K = 3 and Q = 2 in trumps. That would not add up to 162, a total GameRules itself uses.
- GameRules lets a team stop mid-hand to claim a win. The Pilotta Cyprus tournament rules say every hand must be finished.
- pilotta.com.cy does not say that the trump run wins a tie. pilotta.io and Greek Wikipedia do.
- Greek Wikipedia says in one place that the player on the dealer's *left* bids first. Every other source says the right, and so does its own section on play.
- pilotta.io says the bidders' declarations count only if they win at least one trick. With no tricks they have failed anyway, so this only matters for Q9.
