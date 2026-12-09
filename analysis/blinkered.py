"""Non-myopic ("blinkered") VOC, and a myopic-vs-blinkered comparison on the current game (v4.x rules).

Myopic VOC (v3_sim.voc): "how much better does my final pick get, on average, if I drill ONE more spot
in tunnel X?"  Blinkered VOC: the same question for k = 1, 2, ... more spots in tunnel X (one tunnel at a
time, Callaway et al. 2022). It sees value in drills that only pay off together: one spot can't overturn
the leader, three could.

Maths (same as the myopic version, k drills instead of 1). For tunnel X with u undrilled spots, current
belief about its average N(mu, var), spot noise SD:
  Y = sum of the k new spots ~ N(k mu, k SD^2 + k^2 var)
  V_X' = drilled sum + Y + (u - k) mu'   is linear in Y, slope b = 1 + (u - k)(1/SD^2) / (1/var + k/SD^2)
  so V_X' ~ N(V_X, b^2 (k SD^2 + k^2 var))   and
  VOC_k(X) = E[max(V_X', best other)] - max(V_X, best other)   (closed form for a normal).
At k = 1 this is exactly v3_sim.voc (checked in check()).

Policy: drill while  max over X, k of [VOC_k(X) - k c] > 0 ; the drill goes to the best X.
Then pick with softmax(beta V), as before.

Run: python analysis/blinkered.py  -> results/blinkered/ (summary.txt, sim.csv, figures)
"""
import numpy as np, pandas as pd
import matplotlib.pyplot as plt
from scipy.stats import norm
import v3_sim as V
import v4_sim as S                       # sets the game constants on V from config.js
from task import CFG, RESULTS, ROOT

OUT = RESULTS / 'blinkered'


def voc_k(rev, vals):
    """VOC of drilling k = 1..u more spots in each tunnel. Array (tunnels, STOPS); nan where k > u."""
    mu, var, Vh, n, s = V.beliefs(rev, vals)
    out = np.full((V.N_PATHS, V.STOPS), np.nan)
    for x in range(V.N_PATHS):
        u = V.STOPS - n[x]; c = np.delete(Vh, x).max()
        for k in range(1, u + 1):
            b = 1 + (u - k) * (1 / V.SD ** 2) / (1 / var[x] + k / V.SD ** 2)
            sd_v = b * np.sqrt(k * V.SD ** 2 + k ** 2 * var[x])
            d = (Vh[x] - c) / sd_v
            out[x, k - 1] = c + (Vh[x] - c) * norm.cdf(d) + sd_v * norm.pdf(d) - max(Vh[x], c)
    return out


def next_drill(rev, vals, cost, blinkered):
    """Tunnel to drill next, or None (= DONE)."""
    if not blinkered:
        v = V.voc(rev, vals); x = int(np.argmax(v))
        return x if v[x] > cost else None
    net = voc_k(rev, vals) - cost * np.arange(1, V.STOPS + 1)
    if np.all(np.isnan(net)) or np.nanmax(net) <= 0: return None
    return int(np.unravel_index(np.nanargmax(net), net.shape)[0])


def play_round(rng, g, cost, blinkered, lantern=np.inf):
    """Same as v4_sim.play_round, with the stopping rule swappable."""
    vals, means = V.make_round(rng, g)
    rev = np.zeros((V.N_PATHS, V.STOPS), bool); clicks = 0; by_lantern = False
    while True:
        x = next_drill(rev, vals, cost, blinkered)
        if x is None: break
        if S.T_FIRST + (clicks + 1) * (S.TAU + S.T_THINK) > lantern: by_lantern = True; break
        rev[x, np.where(~rev[x])[0][0]] = True; clicks += 1
    Vh = V.beliefs(rev, vals)[2]
    p = np.exp(S.BETA * (Vh - Vh.max())); p /= p.sum(); ch = rng.choice(V.N_PATHS, p=p)
    totals = vals.sum(1); drill_s = S.T_FIRST + clicks * (S.TAU + S.T_THINK)
    return dict(clicks=clicks, drill_s=drill_s, round_s=drill_s + S.T_PICK + S.T_POST, ended_by_lantern=by_lantern,
                chose_best=ch == int(np.argmax(totals)), points=totals[ch])


def play_shift(rng, cost, blinkered, lantern=np.inf):
    t, rows, r = 0.0, [], 0
    while t < S.SHIFT_S:
        if r % 2 == 0: order = rng.permutation(list(V.GAPS))
        gname = order[r % 2]
        res = play_round(rng, V.GAPS[gname], cost, blinkered, lantern)
        t += res['round_s']; r += 1; rows.append(dict(gap=gname, trial=r, **res))
    return rows


def check(rng, n=200):
    """At k = 1 the blinkered VOC must equal the myopic VOC."""
    worst = 0
    for _ in range(n):
        vals, _ = V.make_round(rng, V.GAPS['similar'])
        rev = rng.random((V.N_PATHS, V.STOPS)) < rng.random()
        a, b = V.voc(rev, vals), voc_k(rev, vals)[:, 0]
        ok = np.isfinite(a); worst = max(worst, np.nanmax(np.abs(a[ok] - b[ok])) if ok.any() else 0)
    return worst


def people_clicks():
    """Real players' mean drills per round by gap (day shifts, v4.1-v4.3)."""
    df = pd.read_csv(ROOT / 'data' / 'gold_mine_2026-12-03.csv', low_memory=False)
    df = df[df.version.isin(['v4.1-mine', 'v4.2-mine', 'v4.2b-mine', 'v4.3-mine']) & (df.block != 'practice') & (df['shift'] == 'day')]
    per = df.groupby(['player', 'gap_cond']).n_clicks.mean().unstack()
    return per.mean().round(2), len(per)


if __name__ == '__main__':
    rng = np.random.default_rng(1); OUT.mkdir(parents=True, exist_ok=True); log = []
    say = lambda *a: (print(*a), log.append(' '.join(str(x) for x in a)))
    say(f'Check: max |blinkered(k=1) - myopic| = {check(rng):.2e}  (should be ~0)')

    # 1) drilling vs cost per drill, both models, day shifts (no lantern), by gap
    costs = [0.05, 0.1, 0.2, 0.5, 1, 2, 3, 4, 6, 8]
    rows = []
    for blk in (False, True):
        for c in costs:
            for _ in range(40):
                rows += [dict(model='blinkered' if blk else 'myopic', cost=c, **x) for x in play_shift(rng, c, blk)]
    df = pd.DataFrame(rows); df.to_csv(OUT / 'sim.csv', index=False)
    tab = df.groupby(['model', 'cost', 'gap']).agg(drills=('clicks', 'mean'), best=('chose_best', 'mean')).unstack('gap').round(2)
    gold = df.groupby(['model', 'cost']).points.sum() / 40
    tab[('gold_per_shift', '')] = gold.round(0)
    say('\nPER ROUND, DAY SHIFT (no lantern), 40 shifts per cell\n' + tab.to_string())
    for m in ('myopic', 'blinkered'):
        g = gold[m]; say(f'{m}: gold-maximising cost = {g.idxmax()} (gold/shift {g.max():.0f})')
    pc, npl = people_clicks()
    say(f'\nReal players, day shifts (n = {npl}): mean drills per round  ' + '  '.join(f'{k} {v}' for k, v in pc.items()))

    # 2) figure: drills per round vs cost, both models, by gap, with players' level
    fig, ax = plt.subplots(1, 2, figsize=(10, 3.8), sharey=True)
    for i, gname in enumerate(['similar', 'different']):
        for m, ls in (('myopic', '--'), ('blinkered', '-')):
            d = tab.loc[m][('drills', gname)]
            ax[i].plot(d.index, d.values, ls, marker='o', label=m)
        if gname in pc: ax[i].axhline(pc[gname], color='grey', lw=1.5, label=f'players ({pc[gname]})')
        ax[i].set_xscale('log'); ax[i].set_title(f'{gname} mines'); ax[i].set_xlabel('cost per drill (gold, log scale)')
    ax[0].set_ylabel('drills per round'); ax[1].legend()
    fig.tight_layout(); fig.savefig(OUT / 'drills_vs_cost.png', dpi=180)

    # 3) VOC by number of planned drills for a typical first decision (nothing drilled yet)
    vk = []
    for _ in range(500):
        vals, _ = V.make_round(rng, V.GAPS['similar']); rev = np.zeros((V.N_PATHS, V.STOPS), bool)
        rev[:, 0] = True                                          # after one drill in each tunnel
        vk.append(np.nanmax(voc_k(rev, vals), axis=0))
    vk = np.nanmean(vk, axis=0)
    say('\nMean best VOC by planned drills k, similar mine after 1 drill per tunnel:  ' + '  '.join(f'k={k + 1}: {v:.2f}' for k, v in enumerate(vk[:7])))
    (OUT / 'summary.txt').write_text('\n'.join(log) + '\n')


# ================================================================ fitting both models to players
# Soft stop (as in v4_fit.py): P(drill) = sigmoid(D(c) / tau), where
#   myopic:    D(c) = max_X VOC_1(X) - c
#   blinkered: D(c) = max over X, k of [VOC_k(X) - k c]
# Both have the same 2 parameters (c, tau), so log-likelihoods compare directly (same AIC penalty).
def vock_ns(n, s):
    """Best VOC over tunnels for k = 1..STOPS more drills (from drilled counts n and sums s); -inf if impossible."""
    import v4_fit as F
    mu, var, Vk = F.values(n, s); out = np.full(V.STOPS, -np.inf)
    for x in range(V.N_PATHS):
        u = int(V.STOPS - n[x]); c = np.delete(Vk, x).max()
        for k in range(1, u + 1):
            b = 1 + (u - k) * (1 / V.SD ** 2) / (1 / var[x] + k / V.SD ** 2)
            sd_v = b * np.sqrt(k * V.SD ** 2 + k ** 2 * var[x]); d = (Vk[x] - c) / sd_v
            out[k - 1] = max(out[k - 1], c + (Vk[x] - c) * norm.cdf(d) + sd_v * norm.pdf(d) - max(Vk[x], c))
    return out


def decisions(df):
    """Per decision point: VOC_k array and 1 = drilled / 0 = stopped (forced stops skipped)."""
    import json
    L = {'A': 0, 'B': 1, 'C': 2}; X, Y = [], []
    for _, r in df.iterrows():
        n, s = np.zeros(V.N_PATHS), np.zeros(V.N_PATHS)
        for ck in (json.loads(r.clicks) if isinstance(r.clicks, str) else []):
            v = vock_ns(n, s)
            if not np.isfinite(v[0]): break
            X.append(v); Y.append(1); j = L[ck['node'][0]]; s[j] += ck['value']; n[j] += 1
        v = vock_ns(n, s)
        if np.isfinite(v[0]) and r.drill_ended_by != 'lantern': X.append(v); Y.append(0)
    return np.array(X), np.array(Y, float)


def fit_soft(X, Y, blinkered):
    from scipy.optimize import minimize
    from scipy.special import expit
    k = np.arange(1, V.STOPS + 1)
    def nll(p):
        c, tau = p[0], np.exp(p[1])
        D = np.max(X - c * k, axis=1) if blinkered else X[:, 0] - c
        z = D / tau
        return -(Y * np.log(expit(z) + 1e-12) + (1 - Y) * np.log(expit(-z) + 1e-12)).sum()
    best = None
    for c0 in [0.1, 0.5, 2, 6]:
        for lt0 in [np.log(0.3), np.log(1.5)]:
            r = minimize(nll, [c0, lt0], method='L-BFGS-B', bounds=[(-5, 60), (np.log(0.02), np.log(30))])
            if best is None or r.fun < best.fun: best = r
    return best.x[0], np.exp(best.x[1]), best.fun


def fit_players_both(data='gold_mine_2026-12-08'):
    games = pd.read_csv(RESULTS / f'{data}_v4' / 'shift_rounds_clean.csv').game.unique()
    d = pd.read_csv(ROOT / 'data' / f'{data}.csv', low_memory=False)
    d['game'] = d.player + '#' + d.device_session.astype('Int64').astype(str)
    d = d[d.game.isin(games) & d.block.astype(str).str.startswith('shift')]
    rows = []
    for g, df in d.groupby('game'):
        X, Y = decisions(df)
        if Y.mean() > 0.97 or len(Y) < 10 or (1 - Y).sum() < 3: pass
        cm, tm, lm = fit_soft(X, Y, False); cb, tb, lb = fit_soft(X, Y, True)
        rows.append(dict(game=g, decisions=len(Y), c_myopic=cm, tau_myopic=tm, nll_myopic=lm,
                         c_blinkered=cb, tau_blinkered=tb, nll_blinkered=lb))
    return pd.DataFrame(rows)


if __name__ == '__main__' and False:
    pass
