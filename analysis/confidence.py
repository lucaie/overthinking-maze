"""Can confidence ratings separate "drilling feels free" from "the game feels more uncertain"?

Joint model per player = M5 stop rule (beliefs: tunnel spread s, spot noise sd; cost c, noise tau, rush delta)
+ a confidence model. After each pick the player rates 1-5. The model's subjective confidence is
  p = P(chosen tunnel is truly the best | drilled spots, beliefs s and sd)      (Monte Carlo, fixed draws)
and ratings follow an ordered logit on logit(p): P(rating <= j) = sigmoid(cut_j - a * logit(p)).
A player who believes spots are very noisy should feel less sure for the same evidence, so the
ratings carry information about sd that the stop decisions alone do not.

Run: python analysis/confidence.py recover [n]   -> results/learning/recovery_conf.csv/.txt
     python analysis/confidence.py players       -> results/learning/fits_conf.csv
"""
import json, sys
import numpy as np, pandas as pd
from scipy.optimize import minimize
from scipy.special import expit
from scipy.stats import spearmanr
import learning as Lm
import recover_m5 as R5
from task import RESULTS, ROOT
V, S = Lm.V, Lm.S
NP, ST, M = Lm.NP, Lm.ST, Lm.M
Z = np.random.default_rng(99).standard_normal((300, NP, 2))      # common random numbers for P(best)
L = {'A': 0, 'B': 1, 'C': 2}
TRUE_CUTS, TRUE_A = np.array([-0.5, 0.5, 1.5, 2.5]), 1.0


def p_best(n, s, ch, sig2, sd2):
    """Subjective probability that tunnel ch is the best. n, s: (R, 3) per rated round; ch: (R,)."""
    prec = 1 / sig2 + n / sd2; mu = (M / sig2 + s / sd2) / prec; var = 1 / prec; u = ST - n
    # total = drilled sum + u * mu_true + noise of u spots, with mu_true ~ N(mu, var)
    mean = s + u * mu
    sd_mu = u * np.sqrt(var); sd_sp = np.sqrt(u * sd2)
    T = mean[None] + sd_mu[None] * Z[:, None, :, 0] + sd_sp[None] * Z[:, None, :, 1]   # (draws, R, 3)
    best = T.argmax(axis=2)
    p = (best == ch[None]).mean(axis=0)
    return np.clip(p, 0.01, 0.99)


def conf_nll(p, rating, a, cuts):
    x = a * np.log(p / (1 - p))
    cdf = np.column_stack([np.zeros(len(p)), expit(cuts[None] - x[:, None]), np.ones(len(p))])
    pr = cdf[np.arange(len(p)), rating] - cdf[np.arange(len(p)), rating - 1]
    return -np.log(np.clip(pr, 1e-9, 1)).sum()


def unpack(th):
    ls, lsd, c, ltau, delta, a, c1, d2, d3, d4 = th
    cuts = np.cumsum([c1, np.exp(d2), np.exp(d3), np.exp(d4)])
    return np.exp(ls), np.exp(lsd), c, np.exp(ltau), delta, a, cuts


def joint_nll(th, P, C, use_conf=True):
    s, sd, c, tau, delta, a, cuts = unpack(th)
    ce = c + delta * P['rush']
    vk = Lm.voc_k(P['n'], P['s'], np.full(len(P['y']), s ** 2), np.full(len(P['y']), sd ** 2))
    D = np.max(vk - ce[:, None] * Lm.K[None, :], axis=1)
    out = Lm.nll_from_D(D, tau, P['y'])
    if use_conf and len(C['r']):
        out += conf_nll(p_best(C['n'], C['s'], C['ch'], s ** 2, sd ** 2), C['r'], a, cuts)
    return out


def fit_joint(P, C):
    bounds = [(np.log(0.5), np.log(30)), (np.log(0.5), np.log(30)), (-5, 30), (np.log(0.02), np.log(30)), (-10, 30),
              (0, 5), (-6, 6), (-3, 2), (-3, 2), (-3, 2)]
    best = None
    for x0 in ([np.log(2.4), np.log(2), 0, 0, 1, 1, -0.5, 0, 0, 0], [np.log(6), np.log(6), 1, 0, 1, 1, -0.5, 0, 0, 0],
               [np.log(10), np.log(10), 3, 0.5, 1, 0.5, 0, 0, 0, 0]):
        r = minimize(joint_nll, x0, args=(P, C), method='L-BFGS-B', bounds=bounds)
        if best is None or r.fun < best.fun: best = r
    return best.x, best.fun


# ---------------------------------------------------------------- simulation with confidence
def sim_player(rng, s, sdb, c, tau, delta):
    """recover_m5.sim_player plus one confidence rating per round."""
    rows = dict(n=[], s=[], y=[], rush=[]); conf = dict(n=[], s=[], ch=[], r=[]); day = []
    for night in S.PLAN:
        lantern = np.inf
        if night:
            prev = day[-1] if len(day[-1]) >= S.DL_MIN_ROUNDS else sum(day, [])
            lantern = float(np.clip(S.DL_FRAC * np.median(prev), S.DL_MIN, S.DL_MAX))
        t, r, dd = 0.0, 0, []
        while t < S.SHIFT_S:
            if r % 2 == 0: order = rng.permutation(list(V.GAPS))
            vals, _ = V.make_round(rng, V.GAPS[order[r % 2]])
            n, sm = np.zeros(NP), np.zeros(NP); k = 0
            while n.min() < ST:
                if S.T_FIRST + (k + 1) * (S.TAU + S.T_THINK) > lantern: break
                el = S.T_FIRST + k * (S.TAU + S.T_THINK)
                rush = np.clip(1 - (S.SHIFT_S - t - el) / 30, 0, 1); ce = c + delta * rush
                vk = Lm.voc_k(n[None], sm[None], np.array([s ** 2]), np.array([sdb ** 2]))[0]
                D = np.max(vk - ce * Lm.K)
                tun = [R5.per_tunnel_best(n, sm, s, x, ce, sdb) if n[x] < ST else -np.inf for x in range(NP)]
                drill = rng.random() < expit(D / tau)
                rows['n'].append(n.copy()); rows['s'].append(sm.copy()); rows['y'].append(int(drill)); rows['rush'].append(rush)
                if not drill: break
                x = int(np.argmax(tun)); sm[x] += vals[x, int(n[x])]; n[x] += 1; k += 1
            prec = 1 / s ** 2 + n / sdb ** 2; mu = (M / s ** 2 + sm / sdb ** 2) / prec; Vt = sm + (ST - n) * mu
            p_ = np.exp(0.3 * (Vt - Vt.max())); ch = rng.choice(NP, p=p_ / p_.sum())
            pb = p_best(n[None], sm[None], np.array([ch]), s ** 2, sdb ** 2)[0]
            x_ = TRUE_A * np.log(pb / (1 - pb)); cdf = np.concatenate([[0], expit(TRUE_CUTS - x_), [1]])
            rating = int(np.searchsorted(cdf, rng.random()))                       # 1..5
            conf['n'].append(n.copy()); conf['s'].append(sm.copy()); conf['ch'].append(ch); conf['r'].append(min(max(rating, 1), 5))
            ds = S.T_FIRST + k * (S.TAU + S.T_THINK); dd.append(ds); t += ds + S.T_PICK + S.T_POST; r += 1
        if not night: day.append(dd)
    P = {k_: np.array(v, float) for k_, v in rows.items()}
    C = dict(n=np.array(conf['n']), s=np.array(conf['s']), ch=np.array(conf['ch'], int), r=np.array(conf['r'], int))
    return P, C


def player_conf(df):
    """Rated rounds of one game: drilled counts/sums at the pick, chosen tunnel, rating."""
    n_, s_, ch_, r_ = [], [], [], []
    for _, r in df.sort_values(['shift_index', 'round']).iterrows():
        if not (isinstance(r.chosen_path, str) and r.chosen_path in L) or pd.isna(r.confidence) or str(r.confidence) == '': continue
        n, s = np.zeros(NP), np.zeros(NP)
        for ck in (json.loads(r.clicks) if isinstance(r.clicks, str) else []):
            j = L[ck['node'][0]]; s[j] += ck['value']; n[j] += 1
        n_.append(n); s_.append(s); ch_.append(L[r.chosen_path]); r_.append(int(float(r.confidence)))
    return dict(n=np.array(n_), s=np.array(s_), ch=np.array(ch_, int), r=np.array(r_, int))


if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else 'recover'
    if mode == 'recover':
        N = int(sys.argv[2]) if len(sys.argv) > 2 else 30
        rng = np.random.default_rng(21); rows = []
        for i in range(N):
            s = float(np.exp(rng.uniform(np.log(1.5), np.log(15)))); sdb = float(np.exp(rng.uniform(np.log(1), np.log(15))))
            c = float(rng.uniform(-1, 4)); tau = float(np.exp(rng.uniform(np.log(0.3), np.log(3)))); delta = float(rng.uniform(0, 3))
            P, C = sim_player(rng, s, sdb, c, tau, delta)
            if P['y'].sum() < 5 or (1 - P['y']).sum() < 5: continue
            th, _ = fit_joint(P, C); fs, fsd, fc, ft, fd, fa, _ = unpack(th)
            rows.append(dict(s=s, sd=sdb, c=c, tau=tau, delta=delta, s_fit=fs, sd_fit=fsd, c_fit=fc, tau_fit=ft, delta_fit=fd, a_fit=fa))
            if (i + 1) % 5 == 0: print(f'  {i + 1}/{N}', flush=True)
        df = pd.DataFrame(rows); df.to_csv(Lm.OUT / 'recovery_conf.csv', index=False)
        lines = [f'Stop + confidence recovery: {len(df)} simulated players']
        for p in ['s', 'sd', 'c', 'tau', 'delta']:
            lines.append(f'  {p}: Spearman {spearmanr(df[p], df[p + "_fit"])[0]:.2f}, median abs error {(df[p + "_fit"] - df[p]).abs().median():.2f}')
        lines.append(f"  trade-off sd error vs c error: Spearman {spearmanr(np.log(df.sd_fit / df.sd), df.c_fit - df.c)[0]:.2f}  (stop-only M5: 0.82)")
        (Lm.OUT / 'recovery_conf.txt').write_text('\n'.join(lines) + '\n'); print('\n'.join(lines))
    else:
        games = pd.read_csv(RESULTS / 'learning' / 'fits.csv').game
        d = pd.read_csv(ROOT / 'data' / 'gold_mine_2026-12-08.csv', low_memory=False)
        d['game'] = d.player + '#' + d.device_session.astype('Int64').astype(str)
        d = d[d.game.isin(games) & d.block.astype(str).str.startswith('shift')].copy()
        d['shift_index'] = d.shift_index.astype(int); d['round'] = d['round'].astype(int)
        rows = []
        for g, df in d.groupby('game'):
            P = Lm.player_decisions(df); C = player_conf(df)
            th, nll = fit_joint(P, C); s, sd, c, tau, delta, a, cuts = unpack(th)
            rows.append(dict(game=g, s=s, sd=sd, c=c, tau=tau, delta=delta, a=a, ratings=len(C['r']))); print(g, round(c, 2), round(sd, 1), flush=True)
        f = pd.DataFrame(rows); f.to_csv(RESULTS / 'learning' / 'fits_conf.csv', index=False)
        print(f'median: spread {f.s.median():.2f} (true 2.38), spot noise {f.sd.median():.2f} (true 2), cost {f.c.median():.2f}, a {f.a.median():.2f}')
        print(f'players with cost > 0.5: {(f.c > 0.5).sum()} of {len(f)}; spot noise > 3: {(f.sd > 3).sum()}')
