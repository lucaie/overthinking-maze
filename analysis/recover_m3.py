"""Parameter recovery for M3 (fixed wrong belief, see learning.py): can the fit tell apart
s (assumed spread of tunnel averages), c (cost per drill), tau (noise) and delta (end-of-shift rush)?

Simulated players play the v4 session (D-N-D-N, 150 s shifts, lantern from the previous day shift)
with the blinkered stop rule, a wrong prior spread s, and the same soft stop and rush term as the fit.
Run: python analysis/recover_m3.py [n_players]  -> results/learning/recovery_m3.csv, .png, summary
"""
import sys
import numpy as np, pandas as pd
import matplotlib.pyplot as plt
from scipy.special import expit, log_softmax
from scipy.stats import spearmanr
import learning as Lm
S, V = Lm.S, Lm.V
NP, ST = Lm.NP, Lm.ST
BETA = 0.3


def sim_player(rng, s, c, tau, delta):
    rows = dict(n=[], s=[], y=[], rush=[]); day = []; drills = 0; rounds = 0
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
                el = S.T_FIRST + k * (S.TAU + S.T_THINK)
                if S.T_FIRST + (k + 1) * (S.TAU + S.T_THINK) > lantern: break          # forced stop
                rush = np.clip(1 - (S.SHIFT_S - t - el) / 30, 0, 1)
                ce = c + delta * rush
                vk = Lm.voc_k(n[None], sm[None], np.array([s ** 2]))[0]               # best over tunnels, k = 1..8
                D = np.max(vk - ce * Lm.K)
                tun = [per_tunnel_best(n, sm, s, x, ce) if n[x] < ST else -np.inf for x in range(NP)]
                drill = rng.random() < expit(D / tau)
                rows['n'].append(n.copy()); rows['s'].append(sm.copy()); rows['y'].append(int(drill)); rows['rush'].append(rush)
                if not drill: break
                x = int(np.argmax(tun)); sm[x] += vals[x, int(n[x])]; n[x] += 1; k += 1
            prec = 1 / s ** 2 + n / V.SD ** 2; mu = (V.M / s ** 2 + sm / V.SD ** 2) / prec; Vt = sm + (ST - n) * mu
            rng.choice(NP, p=np.exp(log_softmax(BETA * Vt)))
            ds = S.T_FIRST + k * (S.TAU + S.T_THINK); dd.append(ds); t += ds + S.T_PICK + S.T_POST; r += 1; drills += k
        rounds += r
        if not night: day.append(dd)
    P = {k_: np.array(v, float) for k_, v in rows.items()}
    return P, drills / rounds


def per_tunnel_best(n, sm, s, x, ce):
    """Best net value of planning k more drills in tunnel x."""
    from scipy.stats import norm
    SD, M = V.SD, V.M
    prec = 1 / s ** 2 + n / SD ** 2; mu = (M / s ** 2 + sm / SD ** 2) / prec; var = 1 / prec; Vt = sm + (ST - n) * mu
    u = int(ST - n[x]); other = np.delete(Vt, x).max(); best = -np.inf
    for k in range(1, u + 1):
        b = 1 + (u - k) * (1 / SD ** 2) / (1 / var[x] + k / SD ** 2)
        sd = b * np.sqrt(k * SD ** 2 + k ** 2 * var[x]); d = (Vt[x] - other) / sd
        v = other + (Vt[x] - other) * norm.cdf(d) + sd * norm.pdf(d) - max(Vt[x], other)
        best = max(best, v - k * ce)
    return best


if __name__ == '__main__':
    N = int(sys.argv[1]) if len(sys.argv) > 1 else 100
    rng = np.random.default_rng(11); rows = []
    for i in range(N):
        s = float(np.exp(rng.uniform(np.log(1.5), np.log(10)))); c = float(rng.uniform(-1, 1))   # players fit to about -0.7 .. 0.8
        tau = float(np.exp(rng.uniform(np.log(0.3), np.log(3)))); delta = float(rng.uniform(0, 3))
        P, dpr = sim_player(rng, s, c, tau, delta)
        if P['y'].sum() < 5 or (1 - P['y']).sum() < 5: continue
        th, _ = Lm.fit(P, 'M3')
        rows.append(dict(s=s, c=c, tau=tau, delta=delta, s_fit=np.exp(th[0]), c_fit=th[1], tau_fit=np.exp(th[2]),
                         delta_fit=th[3], decisions=len(P['y']), drills_per_round=dpr))
        if (i + 1) % 10 == 0: print(f'  {i + 1}/{N}', flush=True)
    df = pd.DataFrame(rows); df.to_csv(Lm.OUT / 'recovery_m3.csv', index=False)
    lines = [f'M3 recovery: {len(df)} simulated players, median {df.decisions.median():.0f} decisions, '
             f'{df.drills_per_round.median():.1f} drills/round']
    for p, lg in (('s', True), ('c', False), ('tau', True), ('delta', False)):
        a, b = (np.log(df[p]), np.log(df[p + '_fit'].clip(lower=1e-3))) if lg else (df[p], df[p + '_fit'])
        lines.append(f'  {p}: r = {np.corrcoef(a, b)[0, 1]:.2f}' + ('  (log scale)' if lg else ''))
    lines.append(f"  trade-off: Spearman(s error, c error) = {spearmanr(np.log(df.s_fit / df.s), df.c_fit - df.c)[0]:.2f}")
    (Lm.OUT / 'recovery_m3.txt').write_text('\n'.join(lines) + '\n'); print('\n'.join(lines))
    fig, ax = plt.subplots(1, 4, figsize=(13, 3.2))
    for a_, p in zip(ax, ['s', 'c', 'tau', 'delta']):
        a_.scatter(df[p], df[p + '_fit'], s=12, color='#B7811A'); lo, hi = df[p].min(), df[p].max()
        a_.plot([lo, hi], [lo, hi], color='#2B1D14', lw=1); a_.set_title(p); a_.set_xlabel('true'); a_.set_ylabel('fitted')
        if p in ('s', 'tau'): a_.set_xscale('log'); a_.set_yscale('log')
    fig.tight_layout(); fig.savefig(Lm.OUT / 'recovery_m3.png', dpi=160)
