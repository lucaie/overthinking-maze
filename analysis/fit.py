"""Fit the stopping threshold r (and choice precision beta) to a player's own click sequences.

At every decision point the model sees exactly what the player had revealed. It continues with
P(click) = sigmoid((max VOC - r * price) / s); the round's last decision is a stop (left out when
the deadline ended the round). Choice: softmax(beta * U) over p(I) * revealed reward.
Maximum likelihood over r, s (stopping) and beta (choice).

Run:  python analysis/fit.py data/player.csv
Reward sets default to task/config.js. For data played under older settings, pass them:
      python analysis/fit.py data/old.csv '[-8,-4,4,8]' '[-48,-24,24,48]'
"""
import json, sys, numpy as np, pandas as pd
from scipy.optimize import minimize
from task import STEPS, SMALL, BIG, path_values, vocs, round_from_row


def decisions(df, small=SMALL, big=BIG):
    """Every click/stop decision (max VOC, price, clicked?) and every choice (path values, chosen index)."""
    stop_rows, choice_rows = [], []
    for _, r in df.iterrows():
        vals, p, bigpos, clicks = round_from_row(r)
        rev = np.zeros((3, STEPS), bool); bf = np.zeros(3, bool)
        for k, i in clicks:
            stop_rows.append((vocs(rev, vals, bf, p, small, big).max(), r.click_cost, 1))
            rev[k, i] = True; bf[k] |= (i == bigpos[k])
        if not bool(r.get('timed_out', False)):
            stop_rows.append((vocs(rev, vals, bf, p, small, big).max(), r.click_cost, 0))
        if isinstance(r.chosen_path, str) and r.chosen_path in ('low', 'mid', 'high'):
            choice_rows.append((path_values((vals * rev).sum(1), p), ['low', 'mid', 'high'].index(r.chosen_path)))
    return np.array([(a, b, c) for a, b, c in stop_rows if np.isfinite(a)]), choice_rows


def fit(stop, choice):
    v, price, y = stop.T
    def nll_stop(th):
        r, ls = th; z = (v - r * price) / np.exp(ls); pc = 1 / (1 + np.exp(-z))
        return -np.sum(y * np.log(pc + 1e-9) + (1 - y) * np.log(1 - pc + 1e-9))
    best = min((minimize(nll_stop, [r0, 0.5], method='Nelder-Mead') for r0 in (0.1, 0.5, 1, 2)), key=lambda o: o.fun)
    def nll_choice(b):
        return -sum(b[0] * U[c] - np.log(np.exp(b[0] * (U - U.max())).sum()) - b[0] * U.max() for U, c in choice)
    bc = minimize(nll_choice, [0.2], method='Nelder-Mead')
    return dict(r=best.x[0], noise_s=np.exp(best.x[1]), beta=bc.x[0], n_decisions=len(y), n_choices=len(choice))


if __name__ == '__main__':
    path = sys.argv[1]
    small = np.array(json.loads(sys.argv[2])) if len(sys.argv) > 2 else SMALL
    big = np.array(json.loads(sys.argv[3])) if len(sys.argv) > 3 else BIG
    d = pd.read_csv(path); d = d[d.block != 'practice']
    stop, choice = decisions(d, small, big)
    print({k: (round(v, 3) if isinstance(v, float) else v) for k, v in fit(stop, choice).items()})
