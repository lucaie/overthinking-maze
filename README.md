# overthinking-maze

A small browser task for studying **overthinking as deliberation beyond the value of computation**. Part of a COGS 188D final project (Option 3, Project B: policy compression, Prof. Lucy Lai, UCSD, fall 2026).

The design is Mouselab-MDP style (Callaway, Lieder, Krueger & Griffiths, 2017). **v3 focuses on computational cost** (following Prof. Lai's feedback): how much do people look before choosing, depending on how different the options are, and does a deadline help those who look too much? Policy complexity and the memory walk (v2.x) are left for future work.

Current version: **v3.0** (`task/`). Play it at https://lucaie.github.io/overthinking-maze/

## One round
1. **Start:** click the pulsing start square. The decision clock starts here.
2. **Look:** three paths (A, B, C) of 8 stops each, new random shapes every round. Each path has a hidden average per stop (**+2 + gap, +2, +2 − gap**, shuffled); each stop's value = that average + noise (SD 2). Clicking a stop reveals it after **1 s**, during which the board is locked, so **clicks are free but cost time**.
3. **Choose:** the A / B / C buttons, any time. You get the chosen path's total.
4. **Confidence:** "How sure are you that you picked the best path?" 1 (guess) – 5 (certain).
5. **Feedback:** all values and the three path totals are shown; the best path is highlighted.

**Gap:** *similar* (1) or *different* (4), alternating in shuffled pairs.

## Session structure
- **Practice:** 4 untimed rounds (these measure the player's natural decision time), then 2 with the deadline.
- **Two parts of 6 minutes each**, as many rounds as you like (time is the cost of looking). One part has a **decision deadline**, the other none; random order.
- **Deadline:** 60% of the median untimed practice decision time (start → choice), rounded to 0.5 s, kept within 3–20 s. It covers looking and choosing; if it runs out the round scores 0. 60% came from the simulation sweep (`analysis/v3_sweep.py`): the strictness at which a deadline helps overthinkers more than balanced players whether or not people speed up under pressure.
- About 15 minutes. **Demo mode** (3 rounds, nothing saved) on the start screen.

## Data
- Players type their **student number**; the game turns it into a 12-character code (`player`) and never stores or sends the number itself.
- Each finished round is **sent to a Google Sheet** (`submitUrl` in `config.js`; setup in [`sheet/SETUP.md`](sheet/SETUP.md)) and also saved in the browser as a backup. The end screen shows the CSV too.

One CSV row per round. Key columns:
- **Design:** `player`, `session`, `version`, `round`, `block` (practice / part1 / part2), `part`, `deadline`, `deadline_ms`, `natural_decision_ms`, `gap_cond`, `gap`, `sd`, `reveal_ms`
- **Paths:** `mean_*`, `reward_*` (totals), `len_*`, `revealed_*`, `best_path`, `best_mean_path`, `node_values`, `path_cells`
- **Computation:** `n_clicks`, `clicks` (node, value, time), `leader_after_each_click`, `time_first_click_ms`, `inter_click_ms`, `start_wait_ms`, `decision_ms`, `timed_out`
- **Choice:** `chosen_path`, `chosen_mean`, `chose_best`, `chose_best_mean`, `leader_at_choice` (highest revealed average), `chose_leader`, `confidence`, `confidence_ms`
- **Attention:** `away_ms`, `away_events`
- **Outcome:** `points`, `total_points`, `block_ms_left`

## Repo layout
```
index.html          page markup only (GitHub Pages serves this)
task/               the game
  config.js         ← ALL task settings: rewards, gaps, timings, deadline, session, submitUrl
  maze.js           path shapes and hidden values
  game.js           session structure, round flow, drawing, input
  data.js           player code, CSV columns (makeRow), sending, local backup, end summary
  style.css
analysis/           the model and data analysis (Python)
  v3_sim.py         v3 model: Bayesian VOC agents, gap × deadline, clicks cost time
  v3_sweep.py       how strict should the deadline be? → results/v3_deadline_sweep.png
  pilot.py          pilot plots (learning curve)
  task.py           shared helpers; v1 model constants (v2.8 task)
  agents.py, simulate.py, fit.py, plots.py   v1 model (v2.8 task: click prices, big values)
  results/          sim_results.csv, summary.txt, figures
data/               player CSVs (v2.x pilots; v3 data from the Google Sheet)
sheet/              Google Apps Script that receives rounds into a Sheet + setup steps
```

### Where to make common changes
| Change | Edit |
|---|---|
| Gaps, noise, path lengths, reveal time, block length, deadline rule | `task/config.js` (bump `version`) |
| Round flow (e.g. a new rating) | `game.js` (new phase + store it on `T`), then a column in `data.js → makeRow()` |
| Where data goes | `submitUrl` in `config.js`, receiver in `sheet/receiver.gs` |
| v3 model settings / agents | top of `analysis/v3_sim.py` |
| v1 model | `analysis/agents.py`, `simulate.py`, `task.py → vocs()` |

### Run the analysis
```
python analysis/v3_sim.py             # v3 model → results/v3_summary.txt
python analysis/v3_sweep.py           # deadline strictness → results/v3_deadline_sweep.png
python analysis/pilot.py              # pilot learning curve
python analysis/simulate.py && python analysis/plots.py    # v1 model
```
Findings of model v1 are in [`analysis/README.md`](analysis/README.md).

## Changelog
- **v3.0:** computational cost only (memory walk and click prices removed). Paths A/B/C × 8 stops with hidden averages; gap similar (1) vs different (4); SD 2. Free clicks with a 1 s reveal lock-out. Choose with A/B/C buttons; confidence 1–5; feedback shows all path totals (pilot: Bella stopped clicking because rewards "felt random"). Two 6-minute parts (no deadline / 60% decision deadline). Student number → anonymous code; rounds sent to a Google Sheet.
- **Code reorganised (still v2.8, same gameplay and CSV):** game split into `task/` with all settings in `config.js`; `model/` → `analysis/`, with the Python reading the game's config and one shared VOC function.
- **v2.8:** the centre start square becomes the **done** button once planning starts (after the first reveal, or 1 s after start, so a double-click can't skip a round). Side "done" button removed.
- **v2.7:** per-player deadline (see above) plus 2 timed practice rounds; logs `deadline_ms`, `natural_plan_ms`. Click prices 1/3 → 2/4 (simulation: at 1 pt, clicking almost everything is optimal, so over-clicking wasn't diagnostic). Demo mode.
- **v2.6:** click the start square to begin each round; logs `start_wait_ms`.
- **v2.5:** matched-pair problems across blocks; choice cap 3 s → 5 s; side-by-side layout.
- **v2.4:** choice cap in timed rounds (pilot: deliberation leaked into choice time); logs `froze`.
- **v2.3:** 3 s price card; deadline 7 s → 12 s; rewards doubled (pilot total was −64).
- **v2.2:** auto-save per player ID with saved-data panel.
- **v2.1:** red "−price" pop-up on every click (pilot: the price went unnoticed).
- **v2:** random big-value position; random 6-step paths with varied nats; deadline block; prices mixed within blocks; focus-loss logging; player ID.
- **v1:** fixed 3 shapes, big values always at the last stop, 2 cost blocks. Pilot issues: leaf-only shortcut, memory too easy, zigzag chunkable, order confound, distraction counted as thinking.

## Run
Open `index.html` in a browser (keep the `task/` folder next to it), or serve it with GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

> Permission to collect classmates' pilot data for the class project was confirmed (Nov 30).
