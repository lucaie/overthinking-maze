"""Gold Mine (v3) pilot analysis — follows the project analysis plan.

Usage:  python analysis/v3_analysis.py [data/gold_mine_pilot_2026-12-01.csv]
Writes: analysis/results/v3_pilot/*.png, *.csv, summary.txt
"""
import json, sys
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from scipy import stats

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data/gold_mine_pilot_2026-12-01.csv"
OUT = ROOT / "analysis/results/v3_pilot"
OUT.mkdir(parents=True, exist_ok=True)

# palette: validated default categorical slots 1-2, neutral greys for context
C1, C2, GREY, INK, INK2 = "#257de0", "#f47230", "#bdbdbd", "#1f1f1f", "#6b6b6b"
plt.rcParams.update({
    "font.size": 10, "axes.spines.top": False, "axes.spines.right": False,
    "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2,
    "axes.grid": True, "grid.color": "#ececec", "grid.linewidth": 0.8, "axes.axisbelow": True,
    "axes.titlesize": 11, "axes.titleweight": "bold", "legend.frameon": False,
    "lines.linewidth": 2, "lines.markersize": 7, "savefig.dpi": 200, "savefig.bbox": "tight",
})

log = []
def say(*a):
    s = " ".join(str(x) for x in a); print(s); log.append(s)

# ---------------------------------------------------------------- load
d = pd.read_csv(SRC)
for c in ["night", "lantern_out", "pick_timed_out", "chose_best", "chose_best_mean", "chose_leader"]:
    d[c] = d[c].astype(str).str.lower().eq("true")
d["game"] = d.player + "#" + d.device_session.astype(str)
d["received_at"] = pd.to_datetime(d.received_at)
d = d.sort_values(["game", "received_at"])
bad_round = pd.to_numeric(d["round"], errors="coerce").isna()
d["round"] = d.groupby("game").cumcount() + 1          # rebuild: 2 rows had the version string in `round`
d["is_shift"] = d.block.isin(["shift1", "shift2"])
d["trial_in_shift"] = d.groupby(["game", "block"]).cumcount() + 1


def realized(nv):
    v = json.loads(nv)
    means = sorted(np.mean(x) for x in v.values())
    return means[-1] - means[-2], np.mean([np.var(x, ddof=1) for x in v.values()])

d[["real_gap", "real_var"]] = pd.DataFrame(d.node_values.map(realized).tolist(), index=d.index)
d["bank_choice"] = [json.loads(m).get(c) if isinstance(m, str) else np.nan
                    for m, c in zip(d.letter_map, d.chosen_path)]
d["bank_best"] = [json.loads(m).get(c) if isinstance(m, str) else np.nan
                  for m, c in zip(d.letter_map, d.best_path)]

# ---------------------------------------------------------------- 1. data checks
say("=== 1. DATA CHECKS ===")
say(f"rows {len(d)}, players {d.player.nunique()}, games {d.game.nunique()}; "
    f"versions {d.version.value_counts().to_dict()}")
say(f"`round` held a non-number in {bad_round.sum()} rows (rebuilt from row order)")
games = d.groupby("game").agg(player=("player", "first"), version=("version", "first"),
                              rounds=("round", "size"),
                              shift1=("block", lambda b: (b == "shift1").sum()),
                              shift2=("block", lambda b: (b == "shift2").sum()),
                              shift1_type=("shift", lambda s: ""),
                              min_ms_left=("shift_ms_left", "min"))
games["shift1_type"] = d[d.block == "shift1"].groupby("game")["shift"].first()
games["complete"] = (games.shift1 > 0) & (games.shift2 > 0) & (games.min_ms_left < 5000)
say("No leaderboard tab in the upload -> 'complete' = both shifts played and clock ran to <5 s.")
say(games.to_string())
main_games = games[games.complete].index.tolist()
say(f"complete games: {len(main_games)} {main_games}")
say(f"repeat games (device_session>1): {sorted(d[d.device_session > 1].game.unique())}")
say(f"day-first vs night-first (complete): {games.loc[main_games].shift1_type.value_counts().to_dict()}")

s = d[d.is_shift & d.game.isin(main_games)].copy()
say(f"pick timeouts in shifts: {s.pick_timed_out.mean():.1%} -> 7 s window is fine")
night = s[s.night]
say(f"night rounds ended by lantern: {(night.drill_ended_by == 'lantern').mean():.0%}")

lan = (s.groupby("game").apply(lambda g: pd.Series({
    "lantern_ms": g.lantern_ms.dropna().iloc[0],
    "natural_ms_practice": g.natural_drill_ms.iloc[0],
    "day_drill_ms_median": g[~g.night].drill_ms.median(),
    "night_lantern_share": (g[g.night].drill_ended_by == "lantern").mean(),
    "day_clicks": g[~g.night].n_clicks.mean(),
    "night_clicks": g[g.night].n_clicks.mean(),
    "away_s": g.away_ms.sum() / 1000,
    "zero_click_share": (g.n_clicks == 0).mean()}), include_groups=False))
lan["lantern_vs_day"] = lan.lantern_ms / lan.day_drill_ms_median
say("Lantern vs actual day drilling (60% of PRACTICE drilling was the target):")
say(lan.round(2).to_string())

# v3.2 accidental-pick check: very fast pick right after the lantern ran out
acc = s[(s.version == "v3.2-mine") & s.lantern_out & (s.pick_ms < 300)]
say(f"v3.2 possible accidental picks (lantern_out & pick_ms<300): {len(acc)} rounds")

flags = {}
for g, r in lan.iterrows():
    f = []
    if r.away_s > 20: f.append(f"away {r.away_s:.0f}s")
    if r.zero_click_share > 0.3: f.append("many 0-click rounds")
    if r.lantern_vs_day > 1.2: f.append("lantern above day drilling")
    if r.lantern_ms in (3000, 20000): f.append(f"lantern at clamp ({r.lantern_ms/1000:.0f}s)")
    if g.endswith("#2") or g.endswith("#3"): f.append("repeat game")
    if f: flags[g] = f
say(f"flags (kept, reported with/without): {flags}")
flagged = [g for g, f in flags.items() if any(k.startswith(("away", "many", "repeat")) for k in f)]
say(f"robustness set drops: {flagged}")

# ---------------------------------------------------------------- helpers
def mse(x):
    x = np.asarray(x, float); x = x[~np.isnan(x)]
    return (x.mean(), x.std(ddof=1) / np.sqrt(len(x))) if len(x) > 1 else (np.nan, np.nan)

def per_player(df, col, by):
    return df.groupby(["game", by])[col].mean().unstack(by)

def paired(tab, a, b, label):
    t = tab[[a, b]].dropna()
    w = stats.wilcoxon(t[a], t[b]) if len(t) > 5 and (t[a] != t[b]).any() else None
    diff = (t[b] - t[a])
    say(f"  {label}: {a} {t[a].mean():.2f} vs {b} {t[b].mean():.2f}; diff {diff.mean():+.2f}, "
        f"{(diff > 0).sum()}/{len(t)} players up" + (f", Wilcoxon p={w.pvalue:.3f}" if w else ""))
    return t

def save(fig, name):
    fig.savefig(OUT / name); plt.close(fig)

def player_lines(ax, tab, cols, xs):
    for _, r in tab[cols].iterrows():
        ax.plot(xs, r.values, color=GREY, lw=1, marker="o", ms=4, zorder=1)

# ---------------------------------------------------------------- 2. Lucy's plots
say("\n=== 2. LUCY'S PLOTS ===")
for name, df in [("all", s), ("robust", s[~s.game.isin(flagged)])]:
    say(f"[{name}: {df.game.nunique()} players, {len(df)} shift rounds]")
    paired(per_player(df, "n_clicks", "gap_cond"), "different", "similar", "clicks by gap")
    paired(per_player(df, "drill_ms", "gap_cond") / 1000, "different", "similar", "drill s by gap")
    paired(per_player(df, "chose_best", "gap_cond"), "different", "similar", "P(best) by gap")
    paired(per_player(df, "n_clicks", "shift"), "day", "night", "clicks day->night")
    paired(per_player(df, "chose_best", "shift"), "day", "night", "P(best) day->night")
    paired(per_player(df, "points", "shift"), "day", "night", "gold/round day->night")
    # interaction: night cut in clicks, similar vs different
    t = df.groupby(["game", "shift", "gap_cond"]).n_clicks.mean().unstack(["shift", "gap_cond"])
    cut = pd.DataFrame({g: t[("day", g)] - t[("night", g)] for g in ["similar", "different"]})
    paired(cut, "different", "similar", "night cut in clicks (day-night)")

# 2.1 learning curve
fig, ax = plt.subplots(figsize=(6.4, 3.8))
for cb, col, lab in [(True, C1, "chose best"), (False, C2, "did not")]:
    g = s[s.chose_best == cb].groupby("trial_in_shift").n_clicks
    m = g.mean(); n = g.size(); m = m[n >= 3]
    ax.plot(m.index, m.values, color=col, marker="o", label=lab)
lc = stats.spearmanr(s.trial_in_shift, s.n_clicks)
ax.set(xlabel="Round within shift", ylabel="Clicks per round (mean)",
       title="Drilling drops over a shift, whether or not the choice was best")
ax.legend(); save(fig, "1_learning_curve.png")
say(f"learning curve: Spearman(trial, clicks) rho={lc.statistic:.2f}")
per_slope = s.groupby("game").apply(lambda g: stats.spearmanr(g.trial_in_shift, g.n_clicks).statistic,
                                    include_groups=False)
say(f"  per player rho: {per_slope.round(2).to_dict()}")

# 2.2 / 2.3 gap x shift, per player
fig, axes = plt.subplots(1, 3, figsize=(11, 3.6))
for ax, col, lab in zip(axes, ["n_clicks", "drill_ms", "chose_best"],
                        ["Clicks per round", "Drilling time (s)", "P(chose best mine)"]):
    df = s.assign(drill_ms=s.drill_ms / 1000)
    tab = df.groupby(["game", "shift", "gap_cond"])[col].mean().unstack(["shift", "gap_cond"])
    for sh, c, dx in [("day", C1, -0.05), ("night", C2, 0.05)]:
        cols = [(sh, "similar"), (sh, "different")]
        ms = [mse(tab[k]) for k in cols]
        ax.errorbar(np.array([0, 1]) + dx, [m for m, _ in ms], yerr=[e for _, e in ms],
                    color=c, marker="o", capsize=3, label=sh)
    ax.set_xticks([0, 1], ["similar\n(gap 1)", "different\n(gap 4)"]); ax.set_ylabel(lab)
axes[0].legend()
axes[0].set_title("Clicks"); axes[1].set_title("Drilling time"); axes[2].set_title("Choice accuracy")
fig.suptitle("Similar mines get slightly more drilling but far worse choices (64% vs 89% best)",
             fontweight="bold", y=1.03)
save(fig, "2_gap_by_shift.png")

# per-player clicks by gap (individual differences, prediction 1)
tab = per_player(s, "n_clicks", "gap_cond")
fig, ax = plt.subplots(figsize=(4.6, 3.8))
player_lines(ax, tab, ["similar", "different"], [0, 1])
m = tab[["similar", "different"]].mean()
ax.plot([0, 1], m.values, color=C1, marker="o", lw=2.5, label="mean", zorder=2)
ax.set_xticks([0, 1], ["similar", "different"]); ax.set_xlim(-0.3, 1.3)
ax.set(ylabel="Clicks per round", title="6 of 8 players drill a bit more on similar mines")
ax.legend(); save(fig, "2b_clicks_by_gap_per_player.png")

# 2.4 confidence
fig, ax = plt.subplots(figsize=(6.4, 3.8))
bins = [-0.5, 1.5, 3.5, 5.5, 9.5, 30]; labs = ["0-1", "2-3", "4-5", "6-9", "10+"]
s["click_bin"] = pd.cut(s.n_clicks, bins, labels=labs)
for cb, col, lab in [(True, C1, "chose best"), (False, C2, "did not")]:
    g = s[s.chose_best == cb].groupby("click_bin", observed=False).confidence
    m, n = g.mean(), g.size()
    ax.plot(range(len(labs)), m.where(n >= 3).values, color=col, marker="o", label=lab)
ax.set_xticks(range(len(labs)), labs)
ax.set(xlabel="Clicks this round", ylabel="Confidence (1-5)",
       title="Confidence tracks being right more than drilling more")
ax.legend(); save(fig, "4_confidence.png")
cc = s.groupby("game").apply(lambda g: pd.Series({
    "r_conf_clicks": stats.spearmanr(g.n_clicks, g.confidence).statistic,
    "conf_best": g[g.chose_best].confidence.mean(), "conf_wrong": g[~g.chose_best].confidence.mean()}),
    include_groups=False)
say(f"confidence: per-player rho(clicks, conf) mean {cc.r_conf_clicks.mean():.2f}; "
    f"conf when best {cc.conf_best.mean():.2f} vs wrong {cc.conf_wrong.mean():.2f}")
paired(cc.rename(columns={"conf_wrong": "wrong", "conf_best": "best"}), "wrong", "best", "confidence")

# 2.5 matched pairs: same mine, day vs night, same player
pairs = []
for g, gd in s.groupby("game"):
    for pid, p in gd.groupby("problem_id"):
        dd, nn = p[~p.night], p[p.night]
        if len(dd) and len(nn):
            a, b = dd.iloc[0], nn.iloc[0]
            pairs.append(dict(game=g, problem_id=pid, gap_cond=a.gap_cond,
                              day_choice=a.bank_choice, night_choice=b.bank_choice, best=a.bank_best,
                              day_clicks=a.n_clicks, night_clicks=b.n_clicks,
                              day_points=a.points, night_points=b.points,
                              day_best=a.chose_best, night_best=b.chose_best,
                              day_first=a.received_at < b.received_at))
pairs = pd.DataFrame(pairs)
pairs["changed"] = pairs.day_choice != pairs.night_choice
pairs.to_csv(OUT / "matched_pairs.csv", index=False)
say(f"\nmatched pairs: {len(pairs)} (from {pairs.game.nunique()} players)")
for gc, p in [("all", pairs)] + list(pairs.groupby("gap_cond")):
    say(f"  {gc}: n={len(p)}, changed choice {p.changed.mean():.0%}, "
        f"clicks {p.day_clicks.mean():.1f}->{p.night_clicks.mean():.1f}, "
        f"gold {p.day_points.mean():.1f}->{p.night_points.mean():.1f}, "
        f"P(best) {p.day_best.mean():.0%}->{p.night_best.mean():.0%}")
sw = pd.crosstab(pairs.day_best, pairs.night_best)
say(f"  best day x best night:\n{sw.to_string()}")
w = stats.wilcoxon(pairs.night_points - pairs.day_points)
say(f"  gold diff night-day Wilcoxon (pairs) p={w.pvalue:.3f}")

fig, axes = plt.subplots(1, 2, figsize=(9.5, 3.8))
for ax, (a, b, lab) in zip(axes, [("day_clicks", "night_clicks", "Clicks"),
                                  ("day_points", "night_points", "Gold earned")]):
    for gc, c in [("similar", C1), ("different", C2)]:
        p = pairs[pairs.gap_cond == gc]
        jit = np.random.default_rng(1).normal(0, 0.15, len(p))
        ax.scatter(p[a] + jit, p[b] + jit, s=28, color=c, alpha=0.75, label=gc,
                   edgecolor="white", linewidth=0.8)
    lo, hi = min(pairs[a].min(), pairs[b].min()) - 1, max(pairs[a].max(), pairs[b].max()) + 1
    ax.plot([lo, hi], [lo, hi], color=INK2, lw=1, ls="--")
    ax.set(xlabel=f"{lab}: day", ylabel=f"{lab}: night", title=lab)
axes[0].legend(title="mine type")
fig.suptitle(f"Same mine, same player: the lantern cut clicks; choice changed in "
             f"{pairs.changed.mean():.0%} of {len(pairs)} pairs", fontweight="bold", y=1.03)
save(fig, "5_matched_pairs.png")

# ---------------------------------------------------------------- 2b. Lucy's sketch (whiteboard) plots
say("\n=== 2b. SKETCH PLOTS (exploratory: gap only 1 vs 4, sigma fixed at 2) ===")
s["clicks_c"] = s.n_clicks - s.groupby(["game", "shift"]).n_clicks.transform("mean") + s.n_clicks.mean()
day = s[~s.night]

def binned(ax, df, x, edges, ycol, color, label):
    b = pd.cut(df[x], edges)
    g = df.groupby(b, observed=False)[ycol]
    m, se, n = g.mean(), g.sem(), g.size()
    mid = [iv.mid for iv in m.index]
    keep = (n >= 5).values
    ax.errorbar(np.array(mid)[keep], m.values[keep], yerr=se.values[keep],
                color=color, marker="o", capsize=3, label=label)
    return pd.DataFrame({"bin_mid": mid, "mean": m.values, "se": se.values, "n": n.values})

def per_player_rho(df, x, y):
    r = df.groupby("game").apply(lambda g: stats.spearmanr(g[x], g[y]).statistic, include_groups=False)
    t = stats.wilcoxon(r.dropna()) if r.notna().sum() > 5 else None
    return r, t

# (a) clicks vs reward gap
fig, axes = plt.subplots(1, 2, figsize=(10, 3.8), gridspec_kw={"width_ratios": [1, 1.6]})
for sh, c in [("day", C1), ("night", C2)]:
    tab = s[s["shift"] == sh].groupby(["game", "gap"]).n_clicks.mean().unstack()
    ms = [mse(tab[k]) for k in [1, 4]]
    axes[0].errorbar([1, 4], [m for m, _ in ms], yerr=[e for _, e in ms], color=c, marker="o",
                     capsize=3, label=sh)
    binned(axes[1], s[s["shift"] == sh], "real_gap", [0, 1, 2, 3, 4, 5.5], "clicks_c", c, sh)
axes[0].set(xticks=[1, 4], xlabel="Designed gap, best - middle mine (gold/stop)",
            ylabel="Clicks per round", title="Designed gap (2 levels)")
axes[1].set(xlabel="Realized gap, best - middle mine (gold/stop)",
            ylabel="Clicks per round\n(relative to own average)", title="Realized gap (by chance)")
axes[0].legend()
r_gap, t_gap = per_player_rho(day, "real_gap", "n_clicks")
fig.suptitle("Bigger reward gap, slightly fewer clicks (not significant)", fontweight="bold", y=1.03)
save(fig, "6_clicks_vs_reward_gap.png")
say(f"clicks~realized gap (day), per-player rho mean {r_gap.mean():.2f}"
    + (f", Wilcoxon p={t_gap.pvalue:.3f}" if t_gap else ""))

# (b) clicks vs variance
fig, ax = plt.subplots(figsize=(6.4, 3.8))
for sh, c in [("day", C1), ("night", C2)]:
    binned(ax, s[s["shift"] == sh], "real_var", [1.5, 3, 4, 5, 6, 8], "clicks_c", c, sh)
r_var, t_var = per_player_rho(day, "real_var", "n_clicks")
ax.set(xlabel="Realized within-mine variance σ² (designed σ² = 4 for every mine)",
       ylabel="Clicks per round\n(relative to own average)",
       title="Exploratory: maybe more day clicks on noisier mines (n.s.; σ² not manipulated)")
ax.legend(); save(fig, "7_clicks_vs_variance.png")
say(f"clicks~realized variance (day), per-player rho mean {r_var.mean():.2f}"
    + (f", Wilcoxon p={t_var.pvalue:.3f}" if t_var else ""))

# (c) P(best) vs clicks
fig, ax = plt.subplots(figsize=(6.4, 3.8))
edges = [-0.5, 0.5, 1.5, 2.5, 3.5, 4.5, 6.5, 9.5, 30]
tabs = {}
for gc, c in [("similar", C1), ("different", C2)]:
    tabs[gc] = binned(ax, s[s.gap_cond == gc], "n_clicks", edges, "chose_best", c, gc)
ax.set_xticks([0, 1, 2, 3, 4, 5.5, 8, 19.75], ["0", "1", "2", "3", "4", "5-6", "7-9", "10+"])
ax.set(xlabel="Clicks this round", ylabel="P(chose best mine)", ylim=(0, 1.05),
       title="Different mines: accuracy tops out by 2-3 clicks; similar mines stay ~65%")
ax.legend(title="mine type"); save(fig, "8_pbest_vs_clicks.png")
pd.concat(tabs, names=["gap_cond"]).to_csv(OUT / "pbest_vs_clicks.csv")
say("P(best) by clicks bin:\n" + pd.concat(tabs, names=["gap_cond"]).round(2).to_string())

# ---------------------------------------------------------------- 3. model link
say("\n=== 3. MODEL LINK ===")
t = per_player(day, "n_clicks", "gap_cond")
t["similar_minus_different"] = t.similar - t.different
say("Prediction 1 (overthinkers drill more on similar mines) — day shift, per player:")
say(t.round(2).sort_values("similar_minus_different").to_string())
gold = s.groupby(["game", "shift"]).points.sum().unstack()
gold["night_minus_day"] = gold.night - gold.day
gold["day_clicks"] = day.groupby("game").n_clicks.mean()
gold["rounds_day"] = s[~s.night].groupby("game").size()
gold["rounds_night"] = s[s.night].groupby("game").size()
rho = stats.spearmanr(gold.day_clicks, gold.night_minus_day)
say("Prediction 2 (deadline helps over-drillers more): gold per 5-min shift")
say(gold.round(1).to_string())
say(f"  rho(day clicks, night-day gold) = {rho.statistic:.2f}, p={rho.pvalue:.3f} (n={len(gold)})")

gold["order"] = games.loc[gold.index, "shift1_type"].map({"day": "day first", "night": "night first"})
for o, sub in gold.groupby("order"):
    say(f"  {o}: night-day gold {sub.night_minus_day.mean():+.0f} per shift "
        f"({(sub.night_minus_day > 0).sum()}/{len(sub)} positive)")
fig, ax = plt.subplots(figsize=(5.6, 3.8))
ax.axhline(0, color=INK2, lw=1)
for o, c in [("day first", C1), ("night first", C2)]:
    sub = gold[gold.order == o]
    ax.scatter(sub.day_clicks, sub.night_minus_day, s=50, color=c, edgecolor="white", zorder=3, label=o)
for g, r in gold.iterrows():
    ax.annotate(g.split("-")[0], (r.day_clicks, r.night_minus_day), xytext=(5, 3),
                textcoords="offset points", fontsize=8, color=INK2)
ax.set(xlabel="Day-shift clicks per round", ylabel="Gold per 5-min shift: night - day",
       title="Night 'gain' follows shift order, not drilling level")
ax.legend(); save(fig, "9_deadline_gain_vs_drilling.png")

# ---------------------------------------------------------------- outputs
s.drop(columns=["clicks", "leader_after_each_click", "inter_click_ms", "node_values", "path_cells",
                "away_events"]).to_csv(OUT / "shift_rounds_clean.csv", index=False)
lan.to_csv(OUT / "player_checks.csv")
(OUT / "summary.txt").write_text("\n".join(log))
print(f"\nwrote {OUT}")
