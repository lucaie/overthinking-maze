# overthinking-maze

A small browser task for studying **overthinking as deliberation beyond the value of computation**. Part of a COGS 118D final project (Option 3, Project B: policy compression, Prof. Lucy Lai, UCSD, fall 2026).

The design is Mouselab-MDP style (Callaway, Lieder, Krueger & Griffiths, 2017), themed as an arcade-style gold mine (original pixel art drawn in code, `task/art.js`). It focuses on **computational cost**: how much do people look before choosing, depending on how different the options are, and does a time limit on looking help those who look too much? Policy complexity and the memory walk (v2.x) are left for future work. Full design: the project design notes (v3 design).

**Current version: v4.2b-mine** (`task/`). Play it at https://lucaie.github.io/overthinking-maze/

v4.1, v4.2 and v4.2b have the same rules (only the look and button positions changed), so their data can be pooled; see the changelog.

## One round
1. **Start:** click your camp.
2. **Drill:** three tunnels (A, B, C) of 8 spots, new shapes every round. Each tunnel has a hidden average per spot (**+2 + gap, +2, +2 − gap**, shuffled); each spot = that average + noise (SD 2): gold (+), plain rock (0) or hard rock (−, dynamite). Test-drilling a spot is free but takes **1 s** (board locked). Press **Done drilling** to stop.
   - **Day shift:** lights on, no limit.
   - **Night shift:** the lantern lasts **60% of the player's median drilling time in the previous day shift** (all day shifts so far if that shift had < 5 rounds; practice night rounds use day practice). Range 2–30 s. The cave darkens as it burns; at zero, drilling stops. Tunnels, spots and drilled values stay visible.
3. **Pick:** **7 s** to choose A/B/C in all shifts (**10 s in practice**, while people learn the controls). No pick = 0 gold.
4. **Confidence:** 1 (guess) – 5 (certain).
5. **Dig + feedback:** the crew digs the chosen tunnel (animation, after all timing), all spots are shown and the A/B/C buttons show each tunnel's total.

**Gap:** *similar* (1) or *different* (4), alternating in shuffled pairs.

## Session
- Intro: **title screen** → the cart rolls into the mine → **How to play** (4 cards: goal, drill, pick, shifts) → **4-question quiz** pop-up. Wrong answers turn red with a hint and can be retried; practice starts only when all 4 are right. The cards state the rules only, with no strategy hint (e.g. nothing like "drill less to earn more"), so they don't bias how much people drill.
- **Practice:** 3 day rounds (calibrate the practice lantern), then 1 night round.
- **Four 2.5-minute shifts: day, night, day, night (DNDN)**, as many rounds as you like. Each night lantern is recalibrated from the day shift just before it, so it follows learning. Analysis: N1 vs the mean of D1 and D2; N2 vs D2 adjusted for the D1→D2 trend. A big shift clock warns at 1 minute and 30 seconds left. (v3.x: two 5-minute shifts in random order, lantern from practice.)
- **Matched mines:** shifts use a fixed bank of **60 mines (M01–M60, same for every player, 30 similar + 30 different; M01–M40 = the v3 bank)**, in one shuffled order per player. Day shifts take fresh bank mines (day 2 never repeats day 1); each night shift replays the previous day shift's mines in a reshuffled order, then gets random unmatched mines (`problem_id` = X). The two copies are rotated/mirrored differently with the A/B/C letters reshuffled, so they look different but match by `problem_id` (`mine_copy` = 1st / 2nd time seen). Practice mines are random.
- **End:** total gold, **surprise leaderboard** (top 10, first *finished* game per device only; optional miner name), summary, the player's code. No leaderboard is mentioned before the end, to avoid competitive pressure during play.
- About 12 minutes.

### Links
| Link | What it does |
|---|---|
| `?src=<tag>` | Saves how the player found the game in the `source` column (e.g. `?src=friends`, `?src=reddit`, `?src=traveller`; letters, digits, `-` and `_`; default `direct`) |
| `?newplayer` | Fresh device code, for a new person playing on the same computer |
| `?demo` | Presenter demo: nothing is saved |
| `?endtest` | Preview of the end screen with the real leaderboard (saves nothing) |

Tags combine, e.g. `?src=traveller&newplayer`.

## Data
- **ID:** a random code made once per browser (e.g. `K7Q2-M9XA`); no personal data. `device_session` = 1 for the first game on that device.
- Leaving or refreshing mid-game triggers the browser's "leave site?" warning. Rounds already finished are saved either way; games without a `leaderboard` row are unfinished (flag them in the analysis).
- Each round is **sent automatically to a Google Sheet** (`submitUrl` in `config.js`; setup in [`sheet/SETUP.md`](sheet/SETUP.md)) and saved in the browser as a backup.

One CSV row per round. Key columns:
- **Design:** `player`, `session`, `device_session`, `version`, `source` (from `?src=`), `round`, `block` (practice / shift1–shift4), `shift_index` (0 = practice), `shift` (day/night), `night`, `lantern_ms`, `natural_drill_ms` (day practice), `lantern_basis` (practice / prev_day_shift / all_day_shifts), `lantern_basis_n`, `lantern_basis_median_ms`, `gap_cond`, `gap`, `sd`, `problem_id`, `mine_copy` (1 = first time seen, 2 = second), `rotation`, `mirrored`, `letter_map` (displayed letter → bank tunnel 0–2), `reveal_ms`, `pick_window_ms`, `comp_attempts` (v4.2: 1 + number of wrong quiz answers clicked; before: number of submit attempts)
- **Tunnels:** `mean_*`, `reward_*` (totals), `len_*`, `drilled_*`, `best_path`, `best_mean_path`, `node_values`, `path_cells`
- **Drilling:** `n_clicks`, `clicks` (node, value, time), `leader_after_each_click`, `time_first_click_ms`, `inter_click_ms`, `start_wait_ms`, `drill_ms`, `drill_ended_by` (done / lantern), `lantern_out`
- **Choice:** `pick_ms`, `pick_timed_out`, `decision_ms` (drill + pick), `chosen_path`, `chosen_mean`, `chose_best`, `chose_best_mean`, `leader_at_choice`, `chose_leader`, `confidence`, `confidence_ms`
- **Attention:** `away_ms`, `away_events`
- **Outcome:** `points`, `total_points`, `shift_ms_left`

## Repo layout
```
index.html          page markup only (GitHub Pages serves this)
task/               the game
  config.js         ← ALL task settings: rewards, gaps, timings, deadline, session, submitUrl
  maze.js           path shapes and hidden values
  game.js           session structure, round flow, drawing, input
  intro.js          title screen, cart transition, instructions, quiz (v4.2)
  intro.css         intro layout (fixed 1280×800 stage scaled to the window) and animations
  img/              intro backgrounds, cart, title images, card icons, board tiles (v4.2)
  data.js           device code, CSV columns (makeRow), sending, leaderboard, end summary
  art.js            original pixel-art sprites + tile patterns, generated in code
  fonts/            Press Start 2P, Pixelify Sans, Jersey 15 (SIL Open Font License, self-hosted).
                    The two big titles are images rendered with Pixelcraft (personal-use font, not shipped)
  style.css
analysis/           the model and data analysis (Python)
  v4_sim.py         simulation of the current game (reads config.js): balanced vs overthinker agents
  v4_analysis.py    analysis of v4 data (+ v4_analysis.ipynb): checks, similar vs different, lantern,
                    matched mines → results/<csv name>_v4/
  v4_fit.py         noisy-stop VOC model: parameter recovery and per-player fits → results/v4_fit/
  v3_analysis.py    v3 pilot analysis (+ v3_analysis.ipynb, set DATA_FILE) → results/<csv name>/
  v3_sim.py         v3 model: Bayesian VOC agents, gap × deadline, clicks cost time
  v3_sweep.py       how strict should the deadline be? → results/v3_deadline_sweep.png
  pilot.py          pilot plots (learning curve)
  task.py           shared helpers; v1 model constants (v2.8 task)
  agents.py, simulate.py, fit.py, plots.py   v1 model (v2.8 task: click prices, big values)
  results/          simulation outputs, fits and figures (one folder per data file)
data/               player CSVs (v2.x pilots; v3–v4 data exported from the Google Sheet)
sheet/              Google Apps Script: rounds → Sheet, leaderboard; setup steps
```

### Where to make common changes
| Change | Edit |
|---|---|
| Gaps, noise, tunnel lengths, reveal time, lantern rule, pick window, shift length | `task/config.js` (bump `version`) |
| Round flow (e.g. a new rating) | `game.js` (new phase + store it on `T`), then a column in `data.js → makeRow()` |
| Where data goes | `submitUrl` in `config.js`, receiver in `sheet/receiver.gs` |
| v3 model settings / agents | top of `analysis/v3_sim.py` |
| v1 model | `analysis/agents.py`, `simulate.py`, `task.py → vocs()` |

### Run the analysis
```
python analysis/v4_sim.py             # simulate the current game → results/v4_summary.txt, v4_sim.csv
python analysis/v4_analysis.py data/<file>.csv   # v4 data analysis → results/<file>_v4/
python analysis/v4_fit.py recover     # parameter recovery → results/v4_fit/
python analysis/v4_fit.py players     # fit each player's cost per drill → results/v4_fit/players.csv
python analysis/v3_sim.py             # v3 model → results/v3_summary.txt
python analysis/v3_sweep.py           # deadline strictness → results/v3_deadline_sweep.png
python analysis/pilot.py              # pilot learning curve
python analysis/simulate.py && python analysis/plots.py    # v1 model
```
Findings of model v1 are in [`analysis/README.md`](analysis/README.md).

## Changelog
- **Presenter demo (`?demo`):** looks like the real task (intro, quiz) but runs one day shift and one night shift, then the leaderboard; a small PREV / NEXT bar (or PageUp / PageDown, e.g. a clicker) jumps between steps. Nothing is saved or sent (the leaderboard is only read). Replaces the old 3-round demo button.
- **Dec 4:** `?src=` recruitment tag (saved as `source`) and `?newplayer` for shared computers. Rules unchanged.
- **v4.2b-mine** (Dec 3, player feedback): A/B/C buttons moved above the message so they no longer appear where DONE DRILLING was, plus a 0.5 s lock after DONE (players were picking a tunnel by accident with a double-click; rounds logged as v4.2-mine may contain some of these accidental picks, mostly very fast choices right after DONE); numbers in Jersey for readability, clock in Jersey 10.
  - Break screen redesign (Dec 3, visuals only): full-screen mine backgrounds from Gemini (day = dim electric ceiling bulbs that flicker; night = power out, only a warm glow from the player's lantern), centred title in the title-page font (rendered as images: the font is personal-use only and is not shipped), 'Shift N of 4', three bullets (duration, lights/lantern, DONE then pick time) and a centred START.
- **v4.2-mine:** new intro and art; rules, timings and data unchanged (except `comp_attempts`, see above). Title screen with the mine entrance (flickering lanterns, flickering dynamite fuse, sparkling cart of gold); "How to play" moves the camera forward into the mine past the cart, and the zoomed title scene becomes the instructions background (one picture, no cut; a sharpened copy of the same view is swapped in when the zoom ends); 4 bullet cards; 4-question quiz pop-up with retry, adding "How many rounds are in a shift?" (an outside reader of the old text thought there was one round per shift). New board tiles: undrilled mound, gold, rock, dynamite (hard rock now shows as dynamite; negative numbers on a dark plate). Background and icon art made with Gemini from our prompts, cut out and placed in code. Fonts: Jersey 15 (body), Pixelify Sans (tagline).
  - Game page redesign (same rules, timings and data): Gemini's rock floor with a rocky rim as the board (fixed proportions) and Gemini's panel frame as a 3-piece stretchable frame (top / middle / bottom) docked on the right; tunnels drawn as pixel shapes with stepped rounded corners, no rails; the camp is the tent on a clearing whose border blinks gold as the START button; bigger spot icons and tunnel letters, plain numbers; A/B/C buttons appear only after DONE DRILLING; DONE / NEXT ROUND are pixel buttons that sink when pressed (also on Space); header = DAY/NIGHT SHIFT + shift number, the lantern icon sits in the night oil box.
- **v4.1-mine / v4-mine:** four 2.5-minute shifts in the order day, night, day, night; each night lantern is set from the day shift just before it. v4-mine (played briefly on Dec 1) had 3-minute shifts and 2 night practice rounds.
- **v3.3-mine:** after pilot feedback (accidental picks when the lantern ran out mid-clicking; accidental DONE on the camp): the board is for drilling only. **DONE** is a button in the panel (or Space); picking only with the A/B/C buttons or keys (hovering a button still highlights its tunnel). Games before this version may contain a few accidental picks/DONEs (`version` column).
- **v3.2-mine:** matched pairs again (fixed bank of 40 mines, rotated/mirrored and re-lettered per shift, matched by `problem_id`); shifts 6 → 5 min; big shift clock with 1-min / 30-s warnings; pick by clicking a tunnel; smooth lantern fade that starts earlier.
- **v3.1-mine (arcade):** full arcade restyle: pixel sprites (ore, rock, hard rock + dynamite, kerosene lantern, pickaxe, cart, gold bars, tent, bulb), dirt-tile board with carved tunnels, stepped lantern darkness, board zooms to fit each round's tunnels (camp centred), pixel UI, high-score table. Numbers use Press Start 2P (unambiguous digits). Rules, timing and data unchanged.
- **v3.1-mine:** gold-mine theme and animations (pickaxe, dust, sparkles, digging cart, gold counter). Separate drilling and picking: **Done drilling**, night-shift **lantern** limits drilling only (cave darkens), then a pick window in both shifts (7 s; 10 s in practice). Comprehension check. Random device code instead of student number. Personal bests during play; surprise leaderboard at the end.
- **v3.0:** computational cost only (memory walk and click prices removed). Paths A/B/C × 8 stops with hidden averages; gap similar (1) vs different (4); SD 2. Free clicks with a 1 s reveal lock-out. Choose with A/B/C buttons; confidence 1–5; feedback shows all path totals (pilot: Bella stopped clicking because rewards "felt random"). Two 6-minute parts (no deadline / 60% decision deadline). Student number → anonymous code; rounds sent to a Google Sheet.
<details><summary>Earlier versions (v1–v2.8): memory-walk task with click prices</summary>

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

</details>

## Run
Open `index.html` in a browser (keep the `task/` folder next to it), or serve it with GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

> Permission to collect classmates' pilot data for the class project was confirmed (Nov 30).
