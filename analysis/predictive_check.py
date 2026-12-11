"""Predictive check: what do the fitted models predict round by round, vs what players did?

For every player and every round they actually played, the model drills on that exact mine
(node_values), with the player's time left in the shift (rush term), the night lantern, and for
belief learning the tunnel totals the player had seen so far. Each round is simulated many times;
the mean number of drills is the model's prediction for that round.
Models: M0 (no learning), M2 (belief learning) and M5 (tunnels more different + spots noisier), fitted parameters from results/learning/fits.csv.
Run: python analysis/predictive_check.py -> results/learning/predictive_check.csv, .png
"""
import json
import numpy as np, pandas as pd
import matplotlib.pyplot as plt, matplotlib as mpl
from scipy.stats import norm
from scipy.special import expit
import learning as Lm
from task import RESULTS, ROOT
S, V = Lm.S, Lm.V
NP, ST, SD, M = Lm.NP, Lm.ST, Lm.SD, Lm.M
K = Lm.K; SIMS = 30
L = {'A': 0, 'B': 1, 'C': 2}


def tunnel_net(n, s, sig2, ce, sd=SD):
    """Best net value (max over k of VOC_k - k ce) for each tunnel; -inf if full."""
    prec = 1 / sig2 + n / sd ** 2; mu = (M / sig2 + s / sd ** 2) / prec; var = 1 / prec; Vt = s + (ST - n) * mu
    out = np.full(NP, -np.inf)
    for x in range(NP):
        u = ST - n[x]
        if u == 0: continue
        k = K[:int(u)]; other = np.delete(Vt, x).max()
        b = 1 + (u - k) * (1 / sd ** 2) / (1 / var[x] + k / sd ** 2); sdp = b * np.sqrt(k * sd ** 2 + k ** 2 * var[x])
        d = (Vt[x] - other) / sdp
        v = other + (Vt[x] - other) * norm.cdf(d) + sdp * norm.pdf(d) - max(Vt[x], other)
        out[x] = np.max(v - k * ce)
    return out


def predict_round(rng, vals, sig2, c, tau, delta, t_start, lantern_s, sd=SD):
    tot = 0
    for _ in range(SIMS):
        n, s = np.zeros(NP), np.zeros(NP); k = 0
        while n.min() < ST:
            if S.T_FIRST + (k + 1) * (S.TAU + S.T_THINK) > lantern_s: break
            el = S.T_FIRST + k * (S.TAU + S.T_THINK)
            ce = c + delta * np.clip(1 - (t_start - el) / 30, 0, 1)
            net = tunnel_net(n, s, sig2, ce, sd); D = net.max()
            if rng.random() >= expit(D / tau): break
            x = int(np.argmax(net)); s[x] += vals[x][int(n[x])]; n[x] += 1; k += 1
        tot += k
    return tot / SIMS


if __name__ == '__main__':
    rng = np.random.default_rng(3)
    fits = pd.read_csv(RESULTS / 'learning' / 'fits.csv').set_index('game')
    d = pd.read_csv(ROOT / 'data' / 'gold_mine_2026-12-08.csv', low_memory=False)
    d['game'] = d.player + '#' + d.device_session.astype('Int64').astype(str)
    d = d[d.game.isin(fits.index) & d.block.astype(str).str.startswith('shift')].copy()
    d['shift_index'] = d.shift_index.astype(int); d['round'] = d['round'].astype(int)
    rows = []
    for g, df in d.groupby('game'):
        f = fits.loc[g]; seen = []
        for sh, gs in df.sort_values(['shift_index', 'round']).groupby('shift_index'):
            t_start = 150.0
            for i, (_, r) in enumerate(gs.iterrows()):
                nv = json.loads(r.node_values); vals = [nv[t] for t in 'ABC']
                night = str(r.night).lower() == 'true'
                lan = float(r.lantern_ms) / 1000 if night and pd.notna(r.lantern_ms) and str(r.lantern_ms) != '' else np.inf
                p0 = predict_round(rng, vals, Lm.TRUE_SIG ** 2, f.M0_c, np.exp(f.M0_ltau), f.M0_delta, t_start, lan)
                dev = np.array(seen); kap = f.M2_kappa
                sig2 = max((kap * f.M2_s0 ** 2 + dev.sum()) / (kap + len(dev)), 0.05)
                p2 = predict_round(rng, vals, sig2, f.M2_c, np.exp(f.M2_ltau), f.M2_delta, t_start, lan)
                p5 = predict_round(rng, vals, f.M5_s ** 2, f.M5_c, np.exp(f.M5_ltau), f.M5_delta, t_start, lan, f.M5_sd)
                rows.append(dict(game=g, shift_index=sh, r_in_shift=i + 1, actual=r.n_clicks, no_learning=p0, belief_learning=p2, both_wrong=p5))
                for t in 'ABC': seen.append(max(0.0, (float(r['reward_' + t]) / ST - M) ** 2 - SD ** 2 / ST))
                t_start = float(r.shift_ms_left) / 1000 if pd.notna(r.shift_ms_left) else t_start
        print(g, flush=True)
    out = pd.DataFrame(rows); out.to_csv(RESULTS / 'learning' / 'predictive_check.csv', index=False)

    BG, GOLD, INK, MUT, NAVY = '#FAF6EE', '#B7811A', '#2B1D14', '#8a7a6a', '#1E1E2A'
    mpl.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 12, 'axes.edgecolor': MUT, 'axes.labelcolor': INK, 'xtick.color': MUT,
                         'ytick.color': MUT, 'axes.spines.top': False, 'axes.spines.right': False, 'figure.facecolor': BG,
                         'axes.facecolor': BG, 'savefig.facecolor': BG, 'legend.frameon': False})
    fig, ax = plt.subplots(figsize=(9, 3.9)); x0 = 0
    for i, sh in enumerate([1, 2, 3, 4]):
        g_ = out[out.shift_index == sh].groupby('r_in_shift')[['actual', 'no_learning', 'belief_learning', 'both_wrong']].agg(['mean', 'count'])
        g_ = g_[g_[('actual', 'count')] >= 8]; xs = np.arange(1, len(g_) + 1) + x0
        if sh in (2, 4): ax.axvspan(x0 + 0.5, x0 + len(g_) + 0.5, color='#e8e0d0', zorder=0)
        ax.plot(xs, g_[('actual', 'mean')], '-o', color=INK, ms=3.5, lw=2, label='players' if i == 0 else None)
        ax.plot(xs, g_[('no_learning', 'mean')], '--', color=GOLD, lw=2, label='model: no learning' if i == 0 else None)
        ax.plot(xs, g_[('belief_learning', 'mean')], ':', color='#b9a68c', lw=1.8, label='model: belief learning' if i == 0 else None)
        ax.plot(xs, g_[('both_wrong', 'mean')], '-', color='#3E7C8C', lw=2.2, label='model: tunnels + spots' if i == 0 else None)
        ax.text(x0 + len(g_) / 2 + 0.5, 10.3, ['Day 1', 'Night 1', 'Day 2', 'Night 2'][i], ha='center', color=INK, fontsize=11); x0 += len(g_) + 1
    ax.set_ylim(0, 11); ax.set_xticks([]); ax.set_ylabel('drills per round (mean)'); ax.set_xlabel('rounds in order (shaded = lantern shifts)')
    ax.legend(loc='upper right', fontsize=10, bbox_to_anchor=(1, 0.93)); fig.tight_layout()
    fig.savefig(RESULTS / 'learning' / 'predictive_check.png', dpi=200)
    d1 = out[out.shift_index == 1]
    for col in ['actual', 'no_learning', 'belief_learning', 'both_wrong']:
        a = d1[d1.r_in_shift <= 3].groupby('game')[col].mean().mean(); b = d1.groupby('game').tail(3).groupby('game')[col].mean().mean()
        print(f'Day 1 {col}: first 3 rounds {a:.2f} -> last 3 rounds {b:.2f}')
