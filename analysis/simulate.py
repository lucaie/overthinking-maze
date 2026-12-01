"""Simulate agents on the task, with and without a deadline.

Run:  python analysis/simulate.py
Out:  results/sim_results.csv (one row per simulated round) and results/summary.txt
Then: python analysis/plots.py
"""
import numpy as np, pandas as pd
from agents import play
from task import make_maze, COSTS, RESULTS

# --- Simulation settings: edit here ---
# Only the ratio r = w / kappa matters (click while VOC > r * price), so cost blindness (w<1) and
# belief error (kappa>1) predict the same behaviour. Payoff-maximising threshold in this task: r ~ 0.5
# (myopic VOC under-rates a click), so r = 0.5 is the balanced benchmark.
AGENTS = {'Balanced (r=0.5)': dict(w=0.5, kappa=1), 'Overthinker (r=0.05)': dict(w=0.05, kappa=1),
          'Under-thinker (r=1.5)': dict(w=1.5, kappa=1)}
N = 3000          # mazes per agent x price
DL_FRAC = 0.6     # deadline = DL_FRAC x the agent's own mean planning time (like the game)


def run(seed=1):
    rows = []
    for name, par in AGENTS.items():
        for price in COSTS:
            rng = np.random.default_rng(seed)
            mazes = [make_maze(rng) for _ in range(N)]          # identical mazes in both conditions (matched pairs)
            free = [play(rng, price=price, maze=m, **par) for m in mazes]
            natural = np.mean([r['time'] for r in free])
            budget = max(1.0, DL_FRAC * natural)                # per-agent deadline, like the game
            dl = [play(rng, price=price, maze=m, budget=budget, **par) for m in mazes]
            for cond, res in (('none', free), ('deadline', dl)):
                for j, r in enumerate(res):
                    rows.append(dict(agent=name, price=price, deadline=cond, maze=j, budget=budget, **r))
    return pd.DataFrame(rows)


def summarise(df):
    s = df.groupby(['agent', 'price', 'deadline']).agg(clicks=('clicks', 'mean'), payoff=('exp_payoff', 'mean'),
        best=('chose_best', 'mean'), same_gut=('same_as_gut', 'mean'), nats=('chosen_nats', 'mean')).round(2)
    piv = df.pivot_table(index=['agent', 'price', 'maze'], columns='deadline', values='choice')
    same = (piv['none'] == piv['deadline']).groupby(level=[0, 1]).mean().round(2)
    return s.to_string() + '\n\nmatched pairs, same choice with vs without deadline:\n' + same.to_string()


if __name__ == '__main__':
    RESULTS.mkdir(exist_ok=True)
    df = run()
    df.to_csv(RESULTS / 'sim_results.csv', index=False)
    text = summarise(df)
    (RESULTS / 'summary.txt').write_text(text + '\n')
    print(text)
