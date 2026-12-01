"""How strict should the deadline be? Sweep the deadline fraction for the v3 design (v3_sim.py).

For each agent and session: one untimed 6-min block, then one timed block per deadline fraction.
Plotted: change in points per block with a deadline vs. without, for each agent, under two assumptions:
  left  = people think faster under pressure (base 5 s -> 2 s)
  right = no speed-up (base stays 5 s), which isolates the overthinking effect

Run: python analysis/v3_sweep.py  -> results/v3_deadline_sweep.png, results/v3_sweep.txt
"""
import numpy as np, pandas as pd, matplotlib
matplotlib.use('Agg'); import matplotlib.pyplot as plt
import v3_sim as V
from task import RESULTS

FRACS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0]
SESSIONS = 100
COST_BAL = 3   # from v3_summary.txt (cost that maximises points per block)
AGENTS = {'Overthinker': COST_BAL / 10, 'Balanced': COST_BAL, 'Under-thinker': COST_BAL * 2}
COL = {'Overthinker': '#257de0', 'Balanced': '#f47230', 'Under-thinker': '#00b894'}
MARK = {'Overthinker': 'o', 'Balanced': 's', 'Under-thinker': '^'}


def sweep(speedup, rng):
    V.T_BASE_DL = 2.0 if speedup else V.T_BASE
    rows = []
    for name, c in AGENTS.items():
        for s in range(SESSIONS):
            free = V.play_block(rng, c)
            pts_free = sum(x['points'] for x in free)
            nat = np.median([x['decision_s'] for x in free])
            for f in FRACS:
                timed = V.play_block(rng, c, max(V.T_BASE_DL, f * nat))
                rows.append(dict(speedup=speedup, agent=name, frac=f, gain=sum(x['points'] for x in timed) - pts_free,
                                 clicks_free=np.mean([x['clicks'] for x in free]), clicks_dl=np.mean([x['clicks'] for x in timed])))
    return rows


if __name__ == '__main__':
    rng = np.random.default_rng(2)
    df = pd.DataFrame(sweep(True, rng) + sweep(False, rng))
    tab = df.groupby(['speedup', 'agent', 'frac']).agg(gain=('gain', 'mean'), clicks_dl=('clicks_dl', 'mean')).round(1).unstack('frac')
    (RESULTS / 'v3_sweep.txt').write_text(tab.to_string() + '\n'); print(tab.to_string())

    plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 13})
    fig, axes = plt.subplots(1, 2, figsize=(14, 5.2), dpi=150, sharey=True)
    for ax, sp, title in zip(axes, (True, False), ('If people think faster under a deadline (5 s → 2 s)',
                                                    'If they don’t (overthinking effect alone)')):
        d = df[df.speedup == sp].groupby(['agent', 'frac']).gain.mean()
        ends = {}
        for a in AGENTS:
            y = d[a]; ax.plot(np.array(FRACS) * 100, y.values, color=COL[a], lw=2, marker=MARK[a], ms=8, mec='white', mew=1.5)
            ends[a] = y.values[-1]
        prev = None                                              # direct labels, nudged apart (min 45 pts)
        for a, yv in sorted(ends.items(), key=lambda kv: kv[1]):
            yv = yv if prev is None else max(yv, prev + 45); prev = yv
            ax.text(FRACS[-1] * 100 + 2, yv, a, color='#191919', va='center', fontsize=12)
        ax.axhline(0, color='#999999', lw=1)
        ax.set_title(title, loc='left', fontsize=13, color='#191919')
        ax.set_xlabel('Deadline (% of own natural decision time)', color='#666666'); ax.set_xlim(35, 118)
        ax.yaxis.grid(True, color='#e6e6e6'); ax.set_axisbelow(True); ax.tick_params(colors='#666666', length=0)
        for s in ('top', 'right', 'left'): ax.spines[s].set_visible(False)
    axes[0].set_ylabel('Change in points per 6-min block\nwith a deadline (vs. none)', color='#666666')
    fig.suptitle('How strict should the deadline be?', x=0.01, ha='left', fontsize=16, color='#191919')
    fig.text(0.01, 0.01, f'Simulated VOC agents, {SESSIONS} sessions each. 3 paths × 8 stops, 1 s per reveal + 0.5 s thinking.',
             color='#666666', fontsize=10)
    fig.tight_layout(rect=(0, 0.03, 1, 0.95)); fig.savefig(RESULTS / 'v3_deadline_sweep.png', facecolor='white')
