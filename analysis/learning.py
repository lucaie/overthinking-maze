"""Learning models on top of the non-myopic (blinkered) stop rule, fitted to players (v4 game).

Stop rule (all models):  P(drill) = sigmoid(D / tau),  D = max over k of [VOC_k - k * c_eff]
  VOC_k   = blinkered value of k more drills in the best tunnel (see blinkered.py), computed with the
            player's current prior spread sigma_mu on tunnel averages.
  c_eff   = c(n) + delta * rush,   rush = max(0, 1 - time_left / 30 s)   (end-of-shift rush, 0..1)
Models:
  M0  no learning:        c, tau, delta                          (3 parameters)
  M1  cost learning:      c(n) = c_inf + (c0 - c_inf) exp(-n / lam), n = shift rounds played so far
                          c0, c_inf, lam, tau, delta                 (5)
  M4  wrong spot noise:   assumed spot SD fitted (tunnel spread true): sd, c, tau, delta   (4)
  M5  both wrong:         tunnel spread and spot SD fitted: s, sd, c, tau, delta        (5)
  M3  fixed wrong belief: sigma_mu fitted, no learning: s, c, tau, delta   (4)
  M2  belief learning:    c fixed, sigma_mu^2(n) = (kappa s0^2 + sum of squared tunnel deviations seen)
                                                   / (kappa + tunnels seen)
                          after each round all three tunnel totals are shown, so each round adds 3
                          observed tunnel averages (total / 8, minus the noise of 8 spots).
                          s0, kappa, c, tau, delta                   (5)
Forced stops (lantern out, nothing left) give no stop decision, as in v4_fit.py.

Run: python analysis/learning.py [data stem]  -> results/learning/ (fits.csv, summary.txt)
"""
import json, sys
import numpy as np, pandas as pd
from scipy.optimize import minimize
from scipy.special import expit
from scipy.stats import norm
import v4_sim as S
from task import RESULTS, ROOT
V = S.V
NP, ST, M, SD = V.N_PATHS, V.STOPS, V.M, V.SD
TRUE_SIG = V.SIG_MU
OUT = RESULTS / 'learning'; OUT.mkdir(parents=True, exist_ok=True)
K = np.arange(1, ST + 1)
L = {'A': 0, 'B': 1, 'C': 2}


def voc_k(n, s, sig2, sd2=None):
    """Vectorised blinkered VOC. n, s: (D, 3); sig2: (D,). Returns (D, ST): best over tunnels for each k."""
    SD2 = np.full(len(n), SD ** 2) if sd2 is None else np.broadcast_to(sd2, (len(n),)).astype(float)
    prec = 1 / sig2[:, None] + n / SD2[:, None]
    mu = (M / sig2[:, None] + s / SD2[:, None]) / prec
    var = 1 / prec; Vt = s + (ST - n) * mu
    out = np.full((len(n), ST), -np.inf)
    for x in range(NP):
        u = ST - n[:, x]; other = np.max(np.delete(Vt, x, axis=1), axis=1)
        kk = K[None, :]; ok = kk <= u[:, None]
        q = SD2[:, None]
        b = 1 + (u[:, None] - kk) * (1 / q) / (1 / var[:, x, None] + kk / q)
        sd = b * np.sqrt(kk * q + kk ** 2 * var[:, x, None])
        d = (Vt[:, x, None] - other[:, None]) / sd
        v = other[:, None] + (Vt[:, x, None] - other[:, None]) * norm.cdf(d) + sd * norm.pdf(d) - np.maximum(Vt[:, x], other)[:, None]
        out = np.maximum(out, np.where(ok, v, -np.inf))
    return out


def player_decisions(df):
    """Arrays for every drill/stop decision of one game, in order."""
    rows = []; seen = []                                       # seen: squared deviations of observed tunnel averages
    df = df.sort_values(['shift_index', 'round'])
    for (_, sh), g in df.groupby([df.game, df.shift_index], sort=False):
        t_start = 150000.0
        for _, r in g.iterrows():
            n, s = np.zeros(NP), np.zeros(NP)
            clicks = json.loads(r.clicks) if isinstance(r.clicks, str) else []
            dev = np.array(seen) if seen else np.zeros(0)
            for ck in clicks:
                if n.min() == ST: break
                rows.append(dict(round_id=(sh, r['round']), n=n.copy(), s=s.copy(), y=1, tleft=t_start - ck['t'],
                                 ss=dev.sum(), nt=len(dev)))
                j = L[ck['node'][0]]; s[j] += ck['value']; n[j] += 1
            if n.min() < ST and r.drill_ended_by != 'lantern':
                rows.append(dict(round_id=(sh, r['round']), n=n.copy(), s=s.copy(), y=0,
                                 tleft=t_start - float(r.drill_ms), ss=dev.sum(), nt=len(dev)))
            for t in 'ABC':                                     # feedback: all tunnel totals are shown
                seen.append(max(0.0, (float(r['reward_' + t]) / ST - M) ** 2 - SD ** 2 / ST))
            t_start = float(r.shift_ms_left) if pd.notna(r.shift_ms_left) else t_start
    ids = {rid: i for i, rid in enumerate(dict.fromkeys(x['round_id'] for x in rows))}
    return dict(n=np.array([x['n'] for x in rows]), s=np.array([x['s'] for x in rows]),
                y=np.array([x['y'] for x in rows], float), rush=np.clip(1 - np.array([x['tleft'] for x in rows]) / 30000, 0, 1),
                nround=np.array([ids[x['round_id']] for x in rows], float),
                ss=np.array([x['ss'] for x in rows]), nt=np.array([x['nt'] for x in rows], float))


def nll_from_D(D, tau, y):
    z = D / tau
    return -(y * np.log(expit(z) + 1e-12) + (1 - y) * np.log(expit(-z) + 1e-12)).sum()


def make_nll(P, model):
    fixed = voc_k(P['n'], P['s'], np.full(len(P['y']), TRUE_SIG ** 2)) if model in ('M0', 'M1') else None
    def nll(th):
        if model == 'M0':
            c, ltau, delta = th; ce = c + delta * P['rush']; vk = fixed
        elif model == 'M1':
            c0, cinf, llam, ltau, delta = th
            ce = cinf + (c0 - cinf) * np.exp(-P['nround'] / np.exp(llam)) + delta * P['rush']; vk = fixed
        elif model == 'M4':                                    # wrong belief about spot noise
            lsd, c, ltau, delta = th
            ce = c + delta * P['rush']; vk = voc_k(P['n'], P['s'], np.full(len(P['y']), TRUE_SIG ** 2), np.exp(lsd) ** 2)
        elif model == 'M5':                                    # wrong beliefs about tunnel spread AND spot noise
            ls, lsd, c, ltau, delta = th
            ce = c + delta * P['rush']; vk = voc_k(P['n'], P['s'], np.full(len(P['y']), np.exp(ls) ** 2), np.exp(lsd) ** 2)
        elif model == 'M3':
            ls, c, ltau, delta = th
            ce = c + delta * P['rush']; vk = voc_k(P['n'], P['s'], np.full(len(P['y']), np.exp(ls) ** 2))
        else:
            ls0, lkap, c, ltau, delta = th
            kap = np.exp(lkap); sig2 = (kap * np.exp(ls0) ** 2 + P['ss']) / (kap + P['nt'])
            ce = c + delta * P['rush']; vk = voc_k(P['n'], P['s'], np.maximum(sig2, 0.05))
        D = np.max(vk - ce[:, None] * K[None, :], axis=1)
        return nll_from_D(D, np.exp(ltau), P['y'])
    return nll


STARTS = {'M0': [[0, np.log(1), 1], [1, np.log(0.5), 0], [-1, np.log(2), 3]],
          'M1': [[-1, 0, np.log(5), np.log(1), 1], [-2, 1, np.log(20), np.log(1), 1], [0, 0.5, np.log(10), np.log(2), 0]],
          'M4': [[np.log(2), 0, np.log(1), 1], [np.log(5), 0, np.log(1), 1], [np.log(10), 0.5, np.log(2), 0]],
          'M5': [[np.log(2.4), np.log(2), 0, np.log(1), 1], [np.log(5), np.log(5), 0, np.log(1), 1], [np.log(3), np.log(10), 0.5, np.log(2), 0]],
          'M3': [[np.log(2.4), 0, np.log(1), 1], [np.log(6), 0, np.log(1), 1], [np.log(15), 0.5, np.log(2), 0]],
          'M2': [[np.log(4), np.log(10), 0, np.log(1), 1], [np.log(8), np.log(30), 0.5, np.log(1), 1], [np.log(3), np.log(3), 0, np.log(2), 0]]}
BOUNDS = {'M0': [(-5, 30), (np.log(0.02), np.log(30)), (-10, 30)],
          'M1': [(-5, 30), (-5, 30), (np.log(0.5), np.log(200)), (np.log(0.02), np.log(30)), (-10, 30)],
          'M4': [(np.log(0.5), np.log(30)), (-5, 30), (np.log(0.02), np.log(30)), (-10, 30)],
          'M5': [(np.log(0.5), np.log(30)), (np.log(0.5), np.log(30)), (-5, 30), (np.log(0.02), np.log(30)), (-10, 30)],
          'M3': [(np.log(0.5), np.log(30)), (-5, 30), (np.log(0.02), np.log(30)), (-10, 30)],
          'M2': [(np.log(0.5), np.log(30)), (np.log(0.3), np.log(1000)), (-5, 30), (np.log(0.02), np.log(30)), (-10, 30)]}


def fit(P, model):
    f = make_nll(P, model); best = None
    for x0 in STARTS[model]:
        r = minimize(f, x0, method='L-BFGS-B', bounds=BOUNDS[model])
        if best is None or r.fun < best.fun: best = r
    return best.x, best.fun


if __name__ == '__main__':
    stem = sys.argv[1] if len(sys.argv) > 1 else 'gold_mine_2026-12-08'
    games = pd.read_csv(RESULTS / f'{stem}_v4' / 'shift_rounds_clean.csv').game.unique()
    d = pd.read_csv(ROOT / 'data' / f'{stem}.csv', low_memory=False)
    d['game'] = d.player + '#' + d.device_session.astype('Int64').astype(str)
    d = d[d.game.isin(games) & d.block.astype(str).str.startswith('shift')].copy()
    d['shift_index'] = d.shift_index.astype(int); d['round'] = d['round'].astype(int)
    rows = []
    for g, df in d.groupby('game'):
        P = player_decisions(df)
        if P['y'].mean() < 0.05: continue                           # never drilled: nothing to fit
        res = dict(game=g, decisions=len(P['y']))
        for m in ('M0', 'M1', 'M2'):
            th, nll = fit(P, m); res[m + '_nll'] = nll; res[m + '_aic'] = 2 * nll + 2 * len(th)
            names = {'M0': ['c', 'ltau', 'delta'], 'M1': ['c0', 'c_inf', 'llam', 'ltau', 'delta'],
                     'M2': ['ls0', 'lkappa', 'c', 'ltau', 'delta']}[m]
            for k_, v in zip(names, th): res[f'{m}_{k_}'] = v
        rows.append(res); print(g, {m: round(res[m + '_aic'], 1) for m in ('M0', 'M1', 'M2')})
    f = pd.DataFrame(rows)
    f['M1_lam'] = np.exp(f.M1_llam); f['M2_s0'] = np.exp(f.M2_ls0); f['M2_kappa'] = np.exp(f.M2_lkappa)
    f.to_csv(OUT / 'fits.csv', index=False)
    aic = f[['M0_aic', 'M1_aic', 'M2_aic']].sum(); win = f[['M0_aic', 'M1_aic', 'M2_aic']].idxmin(axis=1).value_counts()
    lines = [f'{len(f)} players. Total AIC: ' + ', '.join(f'{k[:2]} {v:.0f}' for k, v in aic.items()),
             'Best model per player: ' + ', '.join(f'{k[:2]} {v}' for k, v in win.items()),
             f"M0 no learning: median c {f.M0_c.median():.2f}, delta (rush) {f.M0_delta.median():.2f}",
             f"M1 cost learning: median c0 {f.M1_c0.median():.2f} -> c_inf {f.M1_c_inf.median():.2f}, lambda {f.M1_lam.median():.1f} rounds, delta {f.M1_delta.median():.2f}",
             f"M2 belief learning: median starting prior SD {f.M2_s0.median():.2f} (true {TRUE_SIG:.2f}), kappa {f.M2_kappa.median():.1f} tunnels, c {f.M2_c.median():.2f}, delta {f.M2_delta.median():.2f}"]
    (OUT / 'summary.txt').write_text('\n'.join(lines) + '\n'); print('\n'.join(lines))
