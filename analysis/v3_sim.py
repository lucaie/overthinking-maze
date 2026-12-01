"""Design check for task v3 (not the game yet): reward gap x deadline, clicks cost time.

Task v3 (proposed):
  3 paths x 8 stops. Path averages per stop: m+g, m, m-g (shuffled). Stop value = round(N(average, SD)).
  g = 1 (similar) or 4 (different), mixed within blocks. Clicking a stop takes TAU s (lock-out).
  Two timed blocks of BLOCK_S seconds each: play as many rounds as you can.
  Block B adds a per-round deadline on the whole decision (start -> choice) = DL_FRAC x the agent's
  own median decision time. Decision time = base + clicks x (TAU + T_THINK); then T_POST outside it.
  Base = T_BASE without a deadline, T_BASE_DL with one (people think faster under pressure).

Agent (simplest Bayesian VOC):
  Prior per path average: N(m, SIG_MU^2), independent across paths (doesn't know the gap).
  Path value = revealed sum + unrevealed stops x posterior mean.
  Myopic VOC of one more reveal on path k: closed form, E[max(V_k', best other)] - max(V_k, best other).
  Clicks while  VOC > c  (c = subjective cost per click, in points) and decision time is left;
  when the deadline hits it chooses with what it has seen.
  Choice: softmax(beta * V).
  Balanced = the c that maximises points per second; overthinker = c / 10; under-thinker = c x 2.

Run: python analysis/v3_sim.py   -> results/v3_summary.txt, results/v3_sim.csv
"""
import numpy as np, pandas as pd
from scipy.stats import norm
from task import RESULTS

# ---------------- design (edit here) ----------------
N_PATHS, STOPS = 3, 8
M, GAPS, SD = 2.0, {'similar': 1.0, 'different': 4.0}, 2.0
TAU = 1.0          # s per reveal (lock-out)
T_THINK = 0.5      # s of thinking per click, on top of the reveal
T_BASE = 5.0       # s per decision without clicks (look at the board, pick), no deadline
T_BASE_DL = 2.0    # same under a deadline: thinking compresses under pressure
T_POST = 5.0       # s after the decision (confidence rating, feedback): outside the deadline
BLOCK_S = 360      # 6-minute blocks
DL_FRAC, DL_MIN = 0.75, T_BASE_DL
BETA = 0.5
SESSIONS = 300
# prior SD of a path average = spread of the true averages across conditions
SIG_MU = np.sqrt(np.mean([2 / 3 * g ** 2 for g in GAPS.values()]))


def make_round(rng, g):
    means = rng.permutation(np.array([M + g, M, M - g]))
    vals = np.round(rng.normal(means[:, None], SD, size=(N_PATHS, STOPS)))
    return vals, means


def beliefs(rev, vals):
    """Posterior mean/var of each path average, and each path's expected total."""
    n = rev.sum(1); s = (vals * rev).sum(1)
    prec = 1 / SIG_MU ** 2 + n / SD ** 2
    mu = (M / SIG_MU ** 2 + s / SD ** 2) / prec
    V = s + (STOPS - n) * mu
    return mu, 1 / prec, V, n, s


def voc(rev, vals):
    """Myopic VOC of revealing one more stop on each path (-inf if path fully revealed)."""
    mu, var, V, n, s = beliefs(rev, vals)
    out = np.full(N_PATHS, -np.inf)
    for k in range(N_PATHS):
        u = STOPS - n[k]
        if u == 0: continue
        prec_new = 1 / var[k] + 1 / SD ** 2
        b = 1 + (u - 1) * (1 / SD ** 2) / prec_new          # dV_k'/dx
        sd_v = abs(b) * np.sqrt(var[k] + SD ** 2)           # spread of V_k' (mean V_k)
        c = np.delete(V, k).max(); d = (V[k] - c) / sd_v
        e_max = c + (V[k] - c) * norm.cdf(d) + sd_v * norm.pdf(d)
        out[k] = e_max - max(V[k], c)
    return out


def play_round(rng, g, cost, budget=np.inf):
    base = T_BASE if budget == np.inf else T_BASE_DL
    vals, means = make_round(rng, g)
    rev = np.zeros((N_PATHS, STOPS), bool); clicks = 0
    while base + (clicks + 1) * (TAU + T_THINK) <= budget:
        v = voc(rev, vals); k = int(np.argmax(v))
        if not v[k] > cost: break
        i = np.where(~rev[k])[0][0]; rev[k, i] = True; clicks += 1
    V = beliefs(rev, vals)[2]
    p = np.exp(BETA * (V - V.max())); p /= p.sum(); ch = rng.choice(N_PATHS, p=p)
    totals = vals.sum(1)
    return dict(clicks=clicks, decision_s=base + clicks * (TAU + T_THINK), chose_best=ch == int(np.argmax(totals)),
                chose_best_mean=ch == int(np.argmax(means)), points=totals[ch],
                regret=totals.max() - totals[ch])


def play_block(rng, cost, deadline_s=np.inf):
    """Play rounds until the block clock runs out. Gaps alternate in shuffled pairs (balanced)."""
    t, rows, r = 0.0, [], 0
    while True:
        if r % 2 == 0: order = rng.permutation(list(GAPS))
        gname = order[r % 2]
        res = play_round(rng, GAPS[gname], cost, deadline_s)
        dur = res['decision_s'] + T_POST
        if t + dur > BLOCK_S: break
        t += dur; r += 1; rows.append(dict(gap=gname, round=r, **res))
    return rows


def balanced_cost(rng):
    best = None
    for c in [0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4]:
        pts = np.mean([sum(x['points'] for x in play_block(rng, c)) for _ in range(60)])
        print(f'  cost {c:>4}: {pts:6.1f} points per block')
        if best is None or pts > best[1]: best = (c, pts)
    return best[0]


if __name__ == '__main__':
    rng = np.random.default_rng(1)
    print('Calibrating the balanced agent (points per 6-min block, no deadline):')
    cb = balanced_cost(rng)
    AGENTS = {'Overthinker': cb / 10, 'Balanced': cb, 'Under-thinker': cb * 2}
    rows = []
    for name, c in AGENTS.items():
        for s in range(SESSIONS):
            free = play_block(rng, c)
            natural = np.median([x['decision_s'] for x in free])
            dl = max(DL_MIN, DL_FRAC * natural)                  # per-agent deadline, like the game
            timed = play_block(rng, c, dl)
            for cond, blk in (('none', free), ('deadline', timed)):
                for x in blk: rows.append(dict(agent=name, cost=c, session=s, deadline=cond, deadline_s=dl, **x))
    df = pd.DataFrame(rows); RESULTS.mkdir(exist_ok=True); df.to_csv(RESULTS / 'v3_sim.csv', index=False)

    per_round = df.groupby(['agent', 'deadline', 'gap']).agg(clicks=('clicks', 'mean'), dec_s=('decision_s', 'mean'), best=('chose_best', 'mean'),
                    points=('points', 'mean'), regret=('regret', 'mean')).round(2)
    blocks = df.groupby(['agent', 'deadline', 'session']).agg(rounds=('round', 'max'), pts=('points', 'sum'))
    per_block = blocks.groupby(['agent', 'deadline']).mean().round(1)
    dl = df.groupby('agent').deadline_s.median().round(2)
    text = (f'Balanced cost per click = {cb} points (maximises points per block). SIG_MU = {SIG_MU:.2f}\n\n'
            f'PER ROUND\n{per_round.to_string()}\n\nPER 6-MIN BLOCK (mean over {SESSIONS} sessions)\n{per_block.to_string()}\n\n'
            f'Median per-round decision deadline (s)\n{dl.to_string()}\n')
    (RESULTS / 'v3_summary.txt').write_text(text); print(text)
