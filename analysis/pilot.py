"""Pilot data plots.

Run:  python analysis/pilot.py            (reads every data/*.csv)
Out:  results/pilot_learning_curve.png

Figure 1, learning curve: clicks on every round (practice included, since learning starts at
round 1), one panel per session. Filled blue = chose the best path, hollow orange = didn't.
Grey line = rolling mean of clicks over 5 rounds.
"""
import pandas as pd, numpy as np, matplotlib
matplotlib.use('Agg'); import matplotlib.pyplot as plt
from task import ROOT, RESULTS

BEST, NOT, ROLL = '#257de0', '#f47230', '#8c8c8c'          # categorical slots 1-2, neutral grey
INK, SOFT, GRID = '#191919', '#666666', '#e6e6e6'


def load(folder=ROOT / 'data'):
    """All session CSVs in data/, one dataframe, with `label` = player (version)."""
    ds = []
    for f in sorted(folder.glob('*.csv')):
        d = pd.read_csv(f)
        d['label'] = f'{d.player.iloc[0]} ({d.version.iloc[0]})'
        d['chose_best'] = d.chose_best.astype(str).str.lower() == 'true'
        ds.append(d)
    return pd.concat(ds, ignore_index=True)


def learning_curve(df, out=RESULTS / 'pilot_learning_curve.png', window=5):
    labels = df.label.unique()
    plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 13})
    fig, axes = plt.subplots(1, len(labels), figsize=(5.2 * len(labels), 4.6), dpi=150, sharey=True)
    axes = np.atleast_1d(axes); ymax = df.n_clicks.max() + 1
    for ax, lab in zip(axes, labels):
        d = df[df.label == lab].sort_values('round')
        n_prac = (d.block == 'practice').sum()
        ax.axvspan(0.5, n_prac + 0.5, color='#f3f3f3', zorder=0)
        ax.text(n_prac / 2 + 0.5, ymax - 0.3, 'practice', ha='center', va='top', color=SOFT, fontsize=11)
        ax.plot(d['round'], d.n_clicks.rolling(window, min_periods=1).mean(), color=ROLL, lw=2, zorder=2)
        b, nb = d[d.chose_best], d[~d.chose_best]
        ax.scatter(b['round'], b.n_clicks, s=64, color=BEST, edgecolor='white', lw=1.5, zorder=3, label='Chose best path')
        ax.scatter(nb['round'], nb.n_clicks, s=64, facecolor='white', edgecolor=NOT, lw=2, zorder=3, label='Did not')
        mb, mn = b.n_clicks.mean(), nb.n_clicks.mean()
        ax.set_title(f'{lab}\nmean clicks: best {mb:.1f} · not best {mn:.1f}', loc='left', color=INK, fontsize=12)
        ax.set_xlabel('Round', color=SOFT); ax.set_xlim(0.5, d['round'].max() + 0.5); ax.set_ylim(-0.6, ymax)
        ax.yaxis.grid(True, color=GRID); ax.set_axisbelow(True); ax.tick_params(colors=SOFT, length=0)
        for s in ('top', 'right', 'left'): ax.spines[s].set_visible(False)
        ax.spines['bottom'].set_color(GRID)
    axes[0].set_ylabel('Clicks (stops revealed)', color=SOFT)
    h, l = axes[0].get_legend_handles_labels()
    h.append(plt.Line2D([], [], color=ROLL, lw=2)); l.append(f'Rolling mean ({window} rounds)')
    fig.legend(h, l, loc='upper right', ncol=3, frameon=False, fontsize=12, bbox_to_anchor=(1, 1.0))
    fig.suptitle('Bella stopped clicking after round 1; Luca kept clicking about 5–6 times a round', x=0.01, ha='left', color=INK, fontsize=16, y=0.99)
    fig.text(0.01, 0.005, 'Pilot sessions played on different versions (click price 1/3 in v2–v2.5, 2/4 in v2.8; '
             'some rounds had a deadline). n = 3 sessions, 2 players.', color=SOFT, fontsize=10)
    fig.tight_layout(rect=(0, 0.03, 1, 0.94)); fig.savefig(out, facecolor='white')
    return out


if __name__ == '__main__':
    df = load()
    print('saved', learning_curve(df))
