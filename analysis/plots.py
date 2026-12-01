"""Figures from the simulation. Run after simulate.py:  python analysis/plots.py
Out: results/deadline_effect.png (+ _slide.png without title) and results/sim_learning_curve.png.
"""
import pandas as pd, numpy as np, matplotlib
from task import RESULTS
matplotlib.use('Agg'); import matplotlib.pyplot as plt

# --- Figure 1: change in payoff with a deadline, per agent and click price ---
df = pd.read_csv(RESULTS / 'sim_results.csv')
m = df.groupby(['agent', 'price', 'deadline']).exp_payoff.mean().unstack('deadline')
d = (m['deadline'] - m['none']).unstack('price')
order = ['Overthinker (r=0.05)', 'Balanced (r=0.5)', 'Under-thinker (r=1.5)']
labels = ['Overthinker', 'Balanced', 'Under-thinker']
d = d.loc[order]
BG, INK, SOFT = '#FAF7F0', '#2B1E16', '#5A4B40'; C = {2: '#A86A1F', 4: '#2E7DB8'}
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 15})
fig, ax = plt.subplots(figsize=(12, 6.2), dpi=150); fig.patch.set_facecolor(BG); ax.set_facecolor(BG)
x = np.arange(3); wd = 0.34
for j, price in enumerate((2, 4)):
    xs = x + (j - 0.5) * (wd + 0.02)
    ax.bar(xs, d[price], wd, color=C[price], label=f'Click price {price} pts', zorder=3)
    for xi, v in zip(xs, d[price]):
        ax.text(xi, v + (0.4 if v >= 0 else -0.4), f'{v:+.1f}', ha='center', va='bottom' if v >= 0 else 'top', color=INK, fontsize=14)
ax.axhline(0, color=SOFT, lw=1, zorder=2); ax.set_ylim(-12.5, 3)
ax.set_xticks(x, labels, color=INK, fontsize=16)
ax.set_ylabel('Change in points per round\nwith a deadline (vs. none)', color=SOFT)
ax.yaxis.grid(True, color='#E4DCCF', lw=1, zorder=0); ax.set_axisbelow(True)
for s in ('top', 'right', 'left'): ax.spines[s].set_visible(False)
ax.spines['bottom'].set_visible(False); ax.tick_params(colors=SOFT, length=0)
ax.legend(frameon=False, loc='lower left', fontsize=14, labelcolor=INK)
ax.set_title('A deadline costs the overthinker least, and at a high click price it helps',
             loc='left', color=INK, fontsize=18, pad=16)
fig.text(0.01, 0.01, 'Simulated agents, 3,000 matched mazes per condition. Deadline = 60% of each agent’s own planning time; 1 s per click.',
         color=SOFT, fontsize=11)
fig.tight_layout(rect=(0, 0.03, 1, 1)); fig.savefig(RESULTS / 'deadline_effect.png', facecolor=BG)
ax.set_title('', loc='left'); fig.texts.clear(); fig.set_size_inches(12, 5.6); fig.tight_layout()
fig.savefig(RESULTS / 'deadline_effect_slide.png', facecolor=BG)
print(d.round(2))


# --- Figure 2: simulated learning curve (same format as the pilot plot in pilot.py) ---
# The 3,000 no-deadline mazes per agent are cut into 125 sessions of 24 rounds, with click price
# 2 or 4 mixed at random as in the game. Lines = mean clicks per round across sessions, split by
# whether the agent chose the best path. Dots = one example session.
BEST, NOT = '#257de0', '#f47230'
INK2, SOFT2, GRID2 = '#191919', '#666666', '#e6e6e6'
ROUNDS = 24
rng = np.random.default_rng(0)
nd = df[df.deadline == 'none']
fig, axes = plt.subplots(1, 3, figsize=(15.6, 4.6), dpi=150, sharey=True); fig.patch.set_facecolor('white')
for ax, agent, lab in zip(axes, order, labels):
    a = nd[nd.agent == agent]
    n_sess = a.maze.nunique() // ROUNDS
    price = rng.choice([2, 4], size=n_sess * ROUNDS)                       # mixed prices, like the game
    a = a.set_index(['price', 'maze']).loc[list(zip(price, range(n_sess * ROUNDS)))].reset_index()
    a['session'] = a.maze // ROUNDS; a['round'] = a.maze % ROUNDS + 1
    for best, col, name in ((True, BEST, 'Chose best path'), (False, NOT, 'Did not')):
        m = a[a.chose_best == best].groupby('round').clicks.mean()
        ax.plot(m.index, m.values, color=col, lw=2, zorder=2, label=f'{name} (mean of {n_sess} sessions)')
    ex = a[a.session == 0]
    ax.scatter(ex[ex.chose_best]['round'], ex[ex.chose_best].clicks, s=50, color=BEST, edgecolor='white', lw=1.2, zorder=3, label='One example session')
    ax.scatter(ex[~ex.chose_best]['round'], ex[~ex.chose_best].clicks, s=50, facecolor='white', edgecolor=NOT, lw=1.8, zorder=3)
    mb, mn = a[a.chose_best].clicks.mean(), a[~a.chose_best].clicks.mean()
    ax.set_title(f'{lab}\nmean clicks: best {mb:.1f} · not best {mn:.1f}', loc='left', color=INK2, fontsize=12)
    ax.set_xlabel('Round', color=SOFT2); ax.set_xlim(0.5, ROUNDS + 0.5); ax.set_ylim(-0.6, 18.6)
    ax.yaxis.grid(True, color=GRID2); ax.set_axisbelow(True); ax.tick_params(colors=SOFT2, length=0)
    for s in ('top', 'right', 'left'): ax.spines[s].set_visible(False)
    ax.spines['bottom'].set_color(GRID2)
axes[0].set_ylabel('Clicks (stops revealed)', color=SOFT2)
h, l = axes[0].get_legend_handles_labels()
fig.legend(h, l, loc='upper left', ncol=3, frameon=False, fontsize=11.5, bbox_to_anchor=(0.005, 0.93))
fig.suptitle('Simulated agents don’t learn: clicks stay flat across rounds', x=0.01, ha='left', color=INK2, fontsize=16, y=0.99)
fig.text(0.01, 0.005, 'VOC agents with a fixed stopping threshold r (overthinker 0.05, balanced 0.5, under-thinker 1.5); '
         'no deadline; click price 2 or 4 at random. Same y-axis as the pilot plot.', color=SOFT2, fontsize=10)
fig.tight_layout(rect=(0, 0.03, 1, 0.86)); fig.savefig(RESULTS / 'sim_learning_curve.png', facecolor='white')
