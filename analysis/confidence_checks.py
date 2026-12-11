"""Model-free checks on the confidence ratings (Dec 8 data).

1. Does the fitted spot noise (M5, drilling decisions only) line up with reported confidence?
   (average confidence; confidence at the same number of drills; how fast confidence rises per drill)
2. Same mine, day vs night (night replays the day's mines): drills, confidence, accuracy.
3. Calibration: rating mapped to a probability (1 = guess = 1/3, 5 = certain = 1) vs how often the pick was the best.
Run: python analysis/confidence_checks.py -> results/learning/confidence_checks.txt
"""
import numpy as np, pandas as pd, statsmodels.formula.api as smf
from scipy.stats import spearmanr, wilcoxon
from task import RESULTS

OUT = RESULTS / 'learning' / 'confidence_checks.txt'
lines = []
def say(x=''): print(x); lines.append(str(x))

s = pd.read_csv(RESULTS / 'gold_mine_2026-12-08_v4' / 'shift_rounds_clean.csv', low_memory=False)
f = pd.read_csv(RESULTS / 'learning' / 'fits.csv').set_index('game')
s['conf'] = pd.to_numeric(s.confidence, errors='coerce'); s['n'] = pd.to_numeric(s.n_clicks, errors='coerce')
s['nb'] = s.night.astype(str).str.lower() == 'true'
s['best'] = s.chose_best.astype(str).str.lower().isin(['true', '1', '1.0'])
s = s.dropna(subset=['conf', 'n'])

say('=== 1. Fitted spot noise (M5, drilling only) vs reported confidence, per player ===')
d = s[s.game.isin(f.index)].copy()
d['res'] = smf.ols('conf ~ n', d).fit().resid
pp = d.groupby('game').agg(conf=('conf', 'mean'), res=('res', 'mean'))
pp['slope'] = d.groupby('game').apply(lambda g: np.polyfit(g.n, g.conf, 1)[0] if g.n.nunique() > 2 else np.nan)
pp = pp.join(f[['M5_sd', 'M5_c']])
for y, lab in [('conf', 'average confidence'), ('res', 'confidence at the same number of drills'), ('slope', 'confidence gained per drill')]:
    for x in ['M5_sd', 'M5_c']:
        r = spearmanr(pp[x], pp[y], nan_policy='omit'); say(f'  {x} vs {lab}: rho = {r[0]:.2f}, p = {r[1]:.2f}')

say('\n=== 2. Same mine, day vs night ===')
m = s[s.problem_id.astype(str) != 'X']
mp = m.groupby(['game', 'problem_id', 'nb']).agg(conf=('conf', 'first'), drills=('n', 'first'), best=('best', 'first'),
                                                 gap=('gap_cond', 'first')).unstack('nb').dropna()
mp.columns = [f"{a}_{'night' if b else 'day'}" for a, b in mp.columns]
say(f'{len(mp)} matched pairs, {mp.index.get_level_values(0).nunique()} players')
for g in ['all', 'similar', 'different']:
    t = mp if g == 'all' else mp[mp.gap_day == g]
    say(f'  {g:9s} drills {t.drills_day.mean():.1f} -> {t.drills_night.mean():.1f} | confidence {t.conf_day.mean():.2f} -> '
        f'{t.conf_night.mean():.2f} | best {t.best_day.astype(float).mean():.0%} -> {t.best_night.astype(float).mean():.0%}')
pm = mp.drop(columns=['gap_day', 'gap_night']).astype(float).groupby(level=0).mean(); pm['dc'] = pm.conf_night - pm.conf_day
say(f'  confidence dropped at night for {(pm.dc < 0).sum()} of {len(pm)} players (Wilcoxon p = {wilcoxon(pm.conf_day, pm.conf_night).pvalue:.4f})')
mp['dd'] = mp.drills_night - mp.drills_day; mp['dc'] = mp.conf_night - mp.conf_day
r = spearmanr(mp.dd, mp.dc); say(f'  per mine: fewer drills at night -> bigger confidence drop, rho = {r[0]:.2f}, p = {r[1]:.4f}')
pm = pm.join(f[['M5_sd']], how='inner')
r = spearmanr(pm.M5_sd, pm.dc); say(f'  fitted spot noise vs night confidence drop: rho = {r[0]:.2f}, p = {r[1]:.2f}')

say('\n=== 3. Calibration (rating -> probability: 1 = 1/3 ... 5 = 1) ===')
s['p'] = 1 / 3 + (s.conf - 1) / 4 * (2 / 3)
for k, v in s.groupby('nb'):
    say(f"  {'night' if k else 'day  '}: confidence as probability {v.p.mean():.2f}, actually best {v.best.mean():.2f}")
t = s.groupby(['conf', 'nb']).best.agg(['mean', 'count']).unstack('nb')
for c in t.index:
    say(f'  rating {int(c)}: best {t.loc[c, ("mean", False)]:.0%} day ({int(t.loc[c, ("count", False)])}), '
        f'{t.loc[c, ("mean", True)]:.0%} night ({int(t.loc[c, ("count", True)])})')
oc = s.groupby(['game', 'nb']).apply(lambda g: g.p.mean() - g.best.mean()).unstack().dropna()
say(f'  per player over/underconfidence: day {oc[False].median():+.2f}, night {oc[True].median():+.2f} (Wilcoxon p = {wilcoxon(oc[False], oc[True]).pvalue:.2f})')
r = s.groupby('game').apply(lambda g: spearmanr(g.conf, g.best)[0] if g.best.nunique() > 1 else np.nan)
say(f'  confidence tracks correctness within player: median rho = {r.median():.2f}, positive for {(r > 0).sum()} of {r.notna().sum()}')
OUT.write_text('\n'.join(lines) + '\n')
