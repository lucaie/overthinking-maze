"""Soft-stop VOC model: fitting and parameter recovery (v4 game).

Model (same agent as v3_sim / v4_sim, plus noise in the stop rule):
  Beliefs:  each tunnel's average ~ N(M, SIG_MU^2) prior, updated by drilled spots (noise SD).
  Value:    V_k = drilled sum + undrilled spots x posterior mean.
  VOC:      myopic value of one more drill on the best tunnel to drill (closed form).
  Stop:     P(drill) = sigmoid((maxVOC - c) / tau)      <- c = cost per drill (gold), tau = noise
            (tau -> 0 gives the hard rule "drill while VOC > c" used in v4_sim.py)
  Choice:   P(tunnel k) = softmax(beta * V_k)

The stop part depends only on (c, tau) and the choice part only on beta, so they are fitted
separately by maximum likelihood. Forced stops (the lantern ran out, or nothing left to drill)
give no stop decision.

Run:  python analysis/v4_fit.py recover   -> results/v4_fit/recovery.csv, recovery.png, summary.txt
      python analysis/v4_fit.py players   -> results/v4_fit/players.csv  (after recovery looks good)
"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
from scipy.optimize import minimize, minimize_scalar
from scipy.special import expit, log_softmax
from scipy.stats import norm, spearmanr
import v4_sim as S                          # game settings from config.js + measured timings
V = S.V

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "analysis/results/v4_fit"; OUT.mkdir(parents=True, exist_ok=True)
NP, ST, M, SD, SIG = V.N_PATHS, V.STOPS, V.M, V.SD, V.SIG_MU


# ---------------------------------------------------------------- model pieces
def values(n, s):
    """Posterior mean/var of each tunnel's average and each tunnel's expected total."""
    prec = 1 / SIG ** 2 + n / SD ** 2
    mu = (M / SIG ** 2 + s / SD ** 2) / prec
    return mu, 1 / prec, s + (ST - n) * mu


def max_voc(n, s):
    """Myopic VOC of the best next drill (-inf if every spot is drilled)."""
    mu, var, Vk = values(n, s)
    best = -np.inf
    for k in range(NP):
        u = ST - n[k]
        if u == 0: continue
        b = 1 + (u - 1) * (1 / SD ** 2) / (1 / var[k] + 1 / SD ** 2)
        sd_v = abs(b) * np.sqrt(var[k] + SD ** 2)
        other = np.delete(Vk, k).max(); d = (Vk[k] - other) / sd_v
        voc = other + (Vk[k] - other) * norm.cdf(d) + sd_v * norm.pdf(d) - max(Vk[k], other)
        if voc > best: best, kb = voc, k
    return best, (kb if best > -np.inf else None)


# ---------------------------------------------------------------- fitting
def fit_stop(x, y):
    """MLE of (c, tau) from decision points: x = maxVOC, y = 1 drilled / 0 stopped."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    def nll(p):
        c, tau = p[0], np.exp(p[1])
        z = (x - c) / tau
        return -(y * np.log(expit(z) + 1e-12) + (1 - y) * np.log(expit(-z) + 1e-12)).sum()
    best = None
    for c0 in [0.1, 0.5, 2, 6]:
        for lt0 in [np.log(0.3), np.log(1.5)]:
            r = minimize(nll, [c0, lt0], method="L-BFGS-B", bounds=[(-5, 60), (np.log(0.02), np.log(30))])
            if best is None or r.fun < best.fun: best = r
    return best.x[0], np.exp(best.x[1]), best.fun


def fit_beta(Vrows, choice):
    """MLE of beta from final tunnel values (rows of 3) and the chosen tunnel index."""
    Vr, ch = np.asarray(Vrows, float), np.asarray(choice, int)
    nll = lambda b: -log_softmax(b * Vr, axis=1)[np.arange(len(ch)), ch].sum()
    return minimize_scalar(nll, bounds=(0, 10), method="bounded").x


# ---------------------------------------------------------------- simulated player (v4 session)
def sim_round(rng, g, c, tau, beta, lantern=np.inf):
    vals, means = V.make_round(rng, g)
    n, s = np.zeros(NP), np.zeros(NP); X, Y = [], []; clicks = 0
    while True:
        voc, k = max_voc(n, s)
        if k is None: break                                                  # forced: nothing left
        if S.T_FIRST + (clicks + 1) * (S.TAU + S.T_THINK) > lantern: break   # forced: lantern out
        drill = rng.random() < expit((voc - c) / tau)
        X.append(voc); Y.append(int(drill))
        if not drill: break
        s[k] += vals[k, int(n[k])]; n[k] += 1; clicks += 1
    Vk = values(n, s)[2]
    p = np.exp(log_softmax(beta * Vk)); ch = rng.choice(NP, p=p)
    drill_s = S.T_FIRST + clicks * (S.TAU + S.T_THINK)
    return X, Y, Vk, ch, drill_s, drill_s + S.T_PICK + S.T_POST, vals.sum(1)[ch]


def sim_player(rng, c, tau, beta):
    X, Y, VR, CH = [], [], [], []; day_drills = []; rounds = gold = 0
    for night in S.PLAN:
        lantern = np.inf
        if night:
            prev = day_drills[-1] if len(day_drills[-1]) >= S.DL_MIN_ROUNDS else sum(day_drills, [])
            lantern = float(np.clip(S.DL_FRAC * np.median(prev), S.DL_MIN, S.DL_MAX))
        t, r, dd = 0.0, 0, []
        while t < S.SHIFT_S:
            if r % 2 == 0: order = rng.permutation(list(V.GAPS))
            x, y, vk, ch, ds, rs, pts = sim_round(rng, V.GAPS[order[r % 2]], c, tau, beta, lantern)
            X += x; Y += y; VR.append(vk); CH.append(ch); dd.append(ds); t += rs; r += 1; gold += pts
        rounds += r
        if not night: day_drills.append(dd)
    return X, Y, VR, CH, rounds, gold


def recover(n_players=150, seed=7):
    rng = np.random.default_rng(seed); rows = []
    for i in range(n_players):
        c = float(rng.uniform(-3, 8))                      # real players fit to about -3 .. 1; optimum ~6
        tau = float(np.exp(rng.uniform(np.log(0.3), np.log(3.5))))
        beta = float(np.exp(rng.uniform(np.log(0.05), np.log(1))))
        X, Y, VR, CH, nr, gold = sim_player(rng, c, tau, beta)
        fc, ft, _ = fit_stop(X, Y); fb = fit_beta(VR, CH)
        rows.append(dict(c=c, tau=tau, beta=beta, c_fit=fc, tau_fit=ft, beta_fit=fb,
                         rounds=nr, decisions=len(X), drills_per_round=sum(Y) / nr, gold=gold))
        if (i + 1) % 20 == 0: print(f"  {i + 1}/{n_players} simulated players fitted")
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- real players
def player_data(df):
    """Decision points and choices from logged rounds (shift rounds of one player)."""
    X, Y, VR, CH = [], [], [], []
    L = {"A": 0, "B": 1, "C": 2}
    for _, r in df.iterrows():
        n, s = np.zeros(NP), np.zeros(NP)
        clicks = json.loads(r.clicks) if isinstance(r.clicks, str) else []
        for ck in clicks:
            voc, k = max_voc(n, s)
            if k is None: break
            X.append(voc); Y.append(1)
            j = L[ck["node"][0]]; s[j] += ck["value"]; n[j] += 1
        voc, k = max_voc(n, s)
        if k is not None and r.drill_ended_by != "lantern":                 # a real stop decision
            X.append(voc); Y.append(0)
        if isinstance(r.chosen_path, str) and r.chosen_path in L:
            VR.append(values(n, s)[2]); CH.append(L[r.chosen_path])
    return X, Y, VR, CH


def fit_players(csv=ROOT / "analysis/results/gold_mine_2026-12-03_v4/shift_rounds_clean.csv"):
    games = pd.read_csv(csv).game.unique(); rows = []
    d = pd.read_csv(ROOT / "data/gold_mine_2026-12-03.csv")
    d["game"] = d.player + "#" + d.device_session.astype("Int64").astype(str)
    d = d[d.game.isin(games) & d.block.astype(str).str.startswith("shift")]
    d["night"] = d.night.astype(str).str.lower().eq("true")
    for g, df in d.groupby("game"):
        X, Y, VR, CH = player_data(df)
        c, tau, _ = fit_stop(X, Y); b = fit_beta(VR, CH)
        day = df[~df.night]
        rows.append(dict(game=g, c_fit=c, tau_fit=tau, beta_fit=b, decisions=len(X),
                         day_drills=day.n_clicks.mean(), night_drills=df[df.night].n_clicks.mean(),
                         stop_share=1 - np.mean(Y)))
    return pd.DataFrame(rows)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "recover"
    if mode == "recover":
        df = recover(); df.to_csv(OUT / "recovery.csv", index=False)
        lines = [f"Parameter recovery: {len(df)} simulated players, v4 session (D-N-D-N, 150 s shifts), "
                 f"median {df.rounds.median():.0f} rounds and {df.decisions.median():.0f} stop/drill decisions each"]
        r = np.corrcoef(df.c, df.c_fit)[0, 1]; mae = np.median(np.abs(df.c_fit - df.c))
        lines.append(f"  c: r = {r:.2f}, median absolute error = {mae:.2f} gold")
        for p in ["tau", "beta"]:
            r = np.corrcoef(np.log(df[p]), np.log(df[p + "_fit"].clip(lower=1e-3)))[0, 1]
            med = np.median(np.abs(df[p + "_fit"] - df[p]) / df[p])
            lines.append(f"  {p}: r(log true, log fitted) = {r:.2f}, median relative error = {med:.0%}")
        e = spearmanr(df.c_fit - df.c, np.log(df.tau_fit / df.tau))[0]
        lines.append(f"  trade-off: Spearman(c error, tau error) = {e:.2f}  (near 0 = c and tau are told apart)")
        (OUT / "summary.txt").write_text("\n".join(lines)); print("\n".join(lines))
    elif mode == "players":
        df = fit_players(); df.to_csv(OUT / "players.csv", index=False)
        print(df.round(2).to_string()); print(df[["c_fit", "tau_fit", "beta_fit", "day_drills"]].describe().round(2))
