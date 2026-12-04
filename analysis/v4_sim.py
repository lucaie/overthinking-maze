"""Simulate the CURRENT game (task/config.js, v4.x) with the v3 agent.

Same agent as v3_sim.py (Bayesian myopic VOC: drill while VOC > c, then softmax(beta * V) choice).
What changes vs v3_sim.py, to match the live game:
  - Mine settings (spots, mu0, gaps, sd, drill time, shift length, lantern) are read from config.js.
  - Session = shiftPlan (day, night, day, night), each shift lasts shiftMs.
  - The night lantern limits DRILLING only: dlFrac x median drilling time of the PREVIOUS day shift
    (clipped to dlMin..dlMax). Looking and picking are not limited.
  - Timings are medians from real players (data/gold_mine_2026-12-03.csv, v4 shift rounds):
      first drill after 0.69 s, 1.43 s per drill (1 s lock + 0.43 s thinking), pick 0.92 s,
      13.8 s per round start-to-start -> 5.3 s after the pick (confidence, dig, feedback).

Run: python analysis/v4_sim.py   -> results/v4_summary.txt, results/v4_sim.csv
"""
import numpy as np, pandas as pd
import v3_sim as V                      # agent: make_round, beliefs, voc
from task import CFG, RESULTS

# ---------------- game settings, from config.js ----------------
V.N_PATHS, V.STOPS = len(CFG['pathLengths']), CFG['pathLengths'][0]
V.M, V.GAPS, V.SD = CFG['mu0'], {k: float(g) for k, g in CFG['gaps'].items()}, CFG['sd']
V.SIG_MU = np.sqrt(np.mean([2 / 3 * g ** 2 for g in V.GAPS.values()]))
TAU = CFG['revealMs'] / 1000
SHIFT_S = CFG['shiftMs'] / 1000
PLAN = CFG['shiftPlan']                 # night = True
DL_FRAC, DL_MIN, DL_MAX = CFG['dlFrac'], CFG['dlMin'] / 1000, CFG['dlMax'] / 1000
DL_MIN_ROUNDS = CFG['dlMinRounds']

# ---------------- timings, from player data (edit here) ----------------
T_FIRST = 0.69          # s from board shown to first drill (or to DONE)
T_THINK = 0.43          # s of thinking per drill, on top of the 1 s lock
T_PICK = 0.92           # s to pick a tunnel after drilling (well inside the 7 s pick window)
T_POST = 5.3            # s after the pick: confidence rating, dig animation, feedback
BETA = V.BETA
SESSIONS = 300


def play_round(rng, g, cost, lantern=np.inf):
    """Drill while VOC > cost and the lantern (drilling time) allows another drill."""
    vals, means = V.make_round(rng, g)
    rev = np.zeros((V.N_PATHS, V.STOPS), bool); clicks = 0; by_lantern = False
    while True:
        v = V.voc(rev, vals); k = int(np.argmax(v))
        if not v[k] > cost: break                                           # agent says DONE
        if T_FIRST + (clicks + 1) * (TAU + T_THINK) > lantern: by_lantern = True; break
        rev[k, np.where(~rev[k])[0][0]] = True; clicks += 1
    Vh = V.beliefs(rev, vals)[2]
    p = np.exp(BETA * (Vh - Vh.max())); p /= p.sum(); ch = rng.choice(V.N_PATHS, p=p)
    totals = vals.sum(1)
    drill_s = T_FIRST + clicks * (TAU + T_THINK)
    return dict(clicks=clicks, drill_s=drill_s, round_s=drill_s + T_PICK + T_POST,
                ended_by_lantern=by_lantern,
                chose_best=ch == int(np.argmax(totals)), chose_best_mean=ch == int(np.argmax(means)),
                points=totals[ch], regret=totals.max() - totals[ch])


def play_shift(rng, cost, lantern=np.inf):
    """Rounds until the shift clock runs out (a round started before the end still counts)."""
    t, rows, r = 0.0, [], 0
    while t < SHIFT_S:
        if r % 2 == 0: order = rng.permutation(list(V.GAPS))
        gname = order[r % 2]
        res = play_round(rng, V.GAPS[gname], cost, lantern)
        t += res['round_s']; r += 1; rows.append(dict(gap=gname, trial=r, lantern_s=lantern, **res))
    return rows


def play_session(rng, cost):
    rows, day_drills = [], []
    for i, night in enumerate(PLAN):
        lantern = np.inf
        if night:
            prev = day_drills[-1] if len(day_drills[-1]) >= DL_MIN_ROUNDS else sum(day_drills, [])
            lantern = float(np.clip(DL_FRAC * np.median(prev), DL_MIN, DL_MAX))
        blk = play_shift(rng, cost, lantern)
        if not night: day_drills.append([x['drill_s'] for x in blk])
        rows += [dict(shift_i=i + 1, shift='night' if night else 'day', **x) for x in blk]
    return rows


def balanced_cost(rng):
    best = None
    for c in [0.1, 0.2, 0.5, 1, 2, 3, 4, 6, 8, 12, 20, 1e6]:   # 1e6 = never drills
        pts = np.mean([sum(x['points'] for x in play_shift(rng, c)) for _ in range(100)])
        print(f'  cost {c:>4}: {pts:6.1f} gold per day shift')
        if best is None or pts > best[1]: best = (c, pts)
    return best[0]


if __name__ == '__main__':
    rng = np.random.default_rng(1)
    print(f"Game {CFG['version']}: {V.STOPS} spots x {V.N_PATHS} tunnels, gaps {V.GAPS}, sd {V.SD}, "
          f"{SHIFT_S:.0f} s shifts {['N' if n else 'D' for n in PLAN]}, lantern {DL_FRAC:.0%} of previous day drilling")
    print('Calibrating the balanced agent (gold per day shift):')
    cb = balanced_cost(rng)
    AGENTS = {'Overthinker': cb / 10, 'Balanced': cb, 'Under-thinker': cb * 2}
    rows = []
    for name, c in AGENTS.items():
        for s in range(SESSIONS):
            rows += [dict(agent=name, cost=c, session=s, **x) for x in play_session(rng, c)]
    df = pd.DataFrame(rows); RESULTS.mkdir(exist_ok=True); df.to_csv(RESULTS / 'v4_sim.csv', index=False)

    per_round = df.groupby(['agent', 'shift', 'gap']).agg(
        clicks=('clicks', 'mean'), drill_s=('drill_s', 'mean'), best=('chose_best', 'mean'),
        gold=('points', 'mean'), lantern_end=('ended_by_lantern', 'mean')).round(2)
    shifts = df.groupby(['agent', 'shift', 'session', 'shift_i']).agg(rounds=('trial', 'max'), gold=('points', 'sum'))
    per_shift = shifts.groupby(['agent', 'shift']).mean().round(1)
    lan = df[df['shift'] == 'night'].groupby('agent').lantern_s.median().round(2)
    text = (f"Game {CFG['version']}. Balanced cost per drill = {cb} gold (maximises gold per day shift). "
            f"SIG_MU = {V.SIG_MU:.2f}\n\nPER ROUND\n{per_round.to_string()}\n\n"
            f"PER {SHIFT_S:.0f}-S SHIFT (mean over {SESSIONS} sessions x 2 shifts)\n{per_shift.to_string()}\n\n"
            f"Median night lantern (s of drilling)\n{lan.to_string()}\n")
    (RESULTS / 'v4_summary.txt').write_text(text); print(text)
