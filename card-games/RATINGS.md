# Ratings

Status: **approved and built on 30 December 2026, online since 31 December 2026.** ★ marks a choice. The formula is in `packages/rating`, the database side in `apps/server/src/ranked.ts`, and the rules for tables in `apps/server/src/table.ts`.

## 1. The three numbers

Every account has these for each of the 14 games, separately. One rating covers all table sizes of a game.

| | Meaning | Start |
|---|---|---|
| Rating `r` | How strong you are | 1500 |
| Deviation `RD` | How unsure we are. The true strength is probably within 2 × RD | 350 |
| Volatility `σ` | How much your results jump around | 0.06 |

This is Glicko-2 as published by Mark Glickman (http://www.glicko.net/glicko/glicko2.pdf), with τ = 0.5. A rating never goes below 100.

## 2. The formula, one against one

With `μ = (r − 1500) / 173.7178` and `φ = RD / 173.7178`, against an opponent `j`:

    g(φj) = 1 / √(1 + 3φj² / π²)               an unsure opponent counts less
    E     = 1 / (1 + exp(−g(φj) · (μ − μj)))    your expected score
    v     = 1 / (g² · E · (1 − E))              how little this game tells us
    Δ     = v · g · (s − E)                     s = 1 win, ½ tie, 0 loss

    σ'    from Δ, v, φ and τ, by step 5 of the paper
    φ*    = √(φ² + σ'²)
    φ'    = 1 / √(1/φ*² + 1/v)
    μ'    = μ + φ'² · g · (s − E)

A whole game counts, not a hand. By how much you won does not count. Ratings change right after each game, so a game is one rating period of the paper. ★ When someone does not play, RD also grows by `σ²` for every 5 days, up to 350: from 60 to about 107 in a year.

## 3. Partners

The two sides are compared by the average of their partners. Each player is rated alone:

    d     = average μ of my side − average μ of the other side
    φj²   = (φ² of my partner + φ² of both opponents) / 4
    E     = 1 / (1 + exp(−g(φj) · d))

★ The result is only partly your doing, so it counts for half as much: `1/v = ½ · g² · E · (1 − E)` and `μ' = μ + φ'² · √½ · g · (s − E)`.

## 4. Three or four players, each alone

The final places are read as small duels: you beat everyone below you, lose to everyone above you and tie with those who share your place. With `n` players each duel counts `w = 2 / n`:

    1/v   = Σ w · g² · E · (1 − E)
    μ'    = μ + φ'² · Σ w · g · (s − E)

★ `2/n` because the duels of one game are not independent. With full weight the RD becomes smaller than the real error.

## 5. How it behaves

Computed with a trial version, which gives the results of the example in Glickman's paper (1464.05, 151.52, 0.0600). RD 60 is someone who plays often.

| Game | Change |
|---|---|
| Two new players | +162 / −162 |
| 1600 beats 1600, both RD 60 | +10 / −10 |
| 1600 beats 1400, both RD 60 | +5 / −5 |
| 1400 beats 1600, both RD 60 | +16 / −16 |
| New player beats a 1600 with RD 60 | +232 / −8 |
| 1700 and 1500 beat two 1600s, all RD 60 | +7 each / −7 each |
| 1700, 1600, 1500, 1400 finish in that order | +8, +2, −2, −8 |
| They finish the other way round | 1700: −23, 1600: −8, 1500: +8, 1400: +23 |

Simulated with 240 players, true strengths spread by 150 points and random opponents:

| | Games until RD 110 (middle player) | Real error after 10 / 30 / 100 games |
|---|---|---|
| 1 against 1 | 18 | 137 / 84 / 50 |
| 3 players | 13 | 107 / 64 / 43 |
| 4 players | 11 | 95 / 57 / 38 |
| Partners | 31 | 195 / 139 / 79 |

Real players are not a simulation. The numbers `½`, `2/n` and τ should be checked again once there are some thousand real games.

## 6. New players

★ A rating is provisional and shown with a question mark, such as **1620?**, until RD is 110 or less **and** there were 5 different opponents.

## 7. What counts

- Everyone has an account and nobody is a bot. Games with a guest or a bot at the start never count.
- The table was marked as ranked before it started. Everyone sees that before sitting down.
- Same settings for all: the usual length of the game, 30 seconds a turn, no hints.
- One ranked game at a time.
- The first game at a table waits until every seat is taken by someone with a connection. If a rematch cannot count, for example because someone has gone, it is played for fun and a message says why.
- ★ Friends can mark their own table as ranked now. Ranked games against strangers come with matchmaking in Phase 5.

## 8. Leaving

- Left means: the Leave button, 3 minutes away, or 3 turns in a row played by the bot.
- Whoever leaves gets **a loss, or the last place**, even if their side wins.
- As soon as everyone who is still there is on one side, the game ends and they win. Until then a hard bot plays the seat, and the rest get their real result.
- Whoever left cannot come back, and cannot start another ranked game until this one is over.
- ★ The partner of someone who left loses no points, but still gains if the side wins.
- ★ Pause from ranked games after leaving: first time in 24 hours none, second 10 minutes, third 1 hour, then 24 hours.
- No extra points are taken. The rating should say how well you play. The pause is the punishment.
- If someone leaves before every player has made a move, nobody's rating changes, but it counts for the pause. The game goes on for fun.

## 9. Against farming

- ★ Only the first **3 ranked games in 24 hours** with the same opponent count. The table says so when the next one starts, and it is played for fun. With more than two players, one such pair is enough.
- Beating weak or new accounts gives little: an established 1600 who beats ten new accounts in a row gains 57 points in total, and needs ten accounts to do it.
- A new player who beats one friend 3 times stands at 1753, but provisional. The five opponents of section 6 keep that off the leaderboards.
- What this does not stop: a group of friends who lose on purpose for weeks. Finding that is part of Phase 7.

## 10. What is stored

A row for each account and game with `r`, `RD`, `σ`, the number of ranked games and the last date. The change is kept with each game in the history. The rating is public on the profile, like the stats, and the privacy page will say so. Deleting the account deletes it. It stays on the free plan. The time of leaving is kept for a day, up to a week until the next clean-up.

## 11. What to choose

| | Choice | ★ Chosen | Not chosen |
|---|---|---|---|
| 1 | Ranked games before matchmaking | Friends can mark a table as ranked | Nothing is ranked until Phase 5 |
| 2 | Partners | Result counts half | Counts in full: moves faster, but claims to be surer than it is |
| 3 | Partner of someone who left | Loses no points | Loses like the rest of the side |
| 4 | Same opponent | 3 games a day count | 5, or no limit |
| 5 | Provisional until | RD 110 and 5 opponents | RD only |
| 6 | Pause after leaving | none, 10 min, 1 h, 24 h | Rating points taken as well |
