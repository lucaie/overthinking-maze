# Model v1: search-side overthinking agents

- `task.py`: one round of the maze task as the model sees it (3 paths × 6 stops, small ±4/8 values, one big ±24/48 per path at a random position; walk accuracy p(I) falls with turn-coded nats), and the myopic value of computation `vocs()`. Rewards, steps and prices come from `task/config.js`.
- `agents.py`: the agent reveals stops while `kappa · VOC > w · price` and time is left, then chooses with softmax over p(I) × estimated reward.
- `simulate.py`: balanced, overthinking and under-thinking agents × price 2/4 × no deadline / per-agent deadline (60% of its own planning time), on 3,000 matched mazes → `results/`.
- `plots.py` → `results/deadline_effect.png`. `fit.py`: fits r and β to player data.

## v1 findings
- **Only the ratio r = w/κ matters**, so cost blindness and belief error predict identical behaviour: they can't be told apart from choices and clicks with this rule.
- **The payoff-maximising threshold is r ≈ 0.5**, not 1: myopic VOC under-rates a click (one reveal rarely flips the choice, several together can). Overthinking is therefore defined against r ≈ 0.5.
- **The overthinker (r = 0.05)** clicks ~8 times vs ~5–6, picks the best path more often (88% vs 70–76%) but earns less at price 4 (−2.3 vs +3.8 points).
- **The deadline costs the overthinker least**, and at price 4 it *raises* its payoff (+1.3), while the balanced agent loses 5–10 points.
- **Chosen path complexity is unchanged** (~0.72–0.75 nats for every agent), so in this model overthinking is wasted computation, not inflated policy complexity.

# v3 Gold Mine pilot (Dec 1)

- Data: `data/gold_mine_pilot_2026-12-01.csv` (Google Sheet `data` tab; leaderboard tab not included).
- Run: `python analysis/v3_analysis.py` → `results/v3_pilot/` (figures, `summary.txt`, `matched_pairs.csv`, `player_checks.csv`, `shift_rounds_clean.csv`).
- Sample: 14 players, 16 games; 8 complete games (both shifts) used for the main analyses. KZZ8#2 (repeat game) dropped in the robustness set.

## Pilot findings (n = 8, exploratory)
- **Checks:** 0% pick timeouts (7 s is fine). 64% of night rounds ended by lantern, but the lantern was set from *practice* drilling: it was 0.5–1.6× players' actual day drilling, so it barely bound for half of them. 3 possible accidental picks in v3.2.
- **Gap:** similar mines get ~1 more click (6/8 players, n.s.) but far worse choices (64% vs 89% best, 8/8 players, p = .008).
- **Lantern:** cuts clicks (~1.4/round, 6/8 players, n.s.). On matched mines, choice changed in 22% of pairs (30% similar, 14% different), and gold per round fell slightly (p = .025, pairs).
- **P(best) vs clicks:** different mines top out by 2–3 clicks; similar mines stay ~65% however much is drilled.
- **Confidence:** higher when right (3.8 vs 3.2, p = .04), unrelated to clicks within player.
- **Prediction 2:** night − day gold follows shift order (day-first +147, night-first −131), not drilling level.
- **Variance:** σ² was fixed (sd = 2) and the gap had only 2 levels, so Lucy's clicks-vs-Δreward and clicks-vs-σ² plots use realized, by-chance values (exploratory).
