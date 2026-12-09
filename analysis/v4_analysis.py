"""Gold Mine v4 analysis (D-N-D-N shifts, lantern from the previous day shift).

Usage:  python analysis/v4_analysis.py [data/<file>.csv]
Writes: analysis/results/<csv name>_v4/  (figures, summary.txt, per-player tables)

Sections: 0 setup | 1 data checks | 2 prediction 1 (similar vs different mines) |
          3 prediction 2 (lantern) | 4 matched mines | 5 robustness | outputs
"""
import json, sys
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from scipy import stats

# ---------------------------------------------------------------- 0. setup
try:
    ROOT = Path(__file__).resolve().parents[1]
except NameError:                                   # running inside the notebook (analysis/)
    ROOT = Path.cwd().parent if Path.cwd().name == "analysis" else Path.cwd()
DATA_FILE = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith(".csv") else "data/gold_mine_2026-12-03.csv"
SRC = ROOT / DATA_FILE
VERSIONS = ["v4.1-mine", "v4.2-mine", "v4.2b-mine", "v4.3-mine"]  # same rules; v4-mine had 3-min shifts
PICK_MIN_MS = 300                                    # faster picks = possible accidental (v4.1/v4.2 button position)
SIM_CSV = ROOT / "analysis/results/v4_sim.csv"       # from v4_sim.py, for the model-vs-people plot
OUT = ROOT / "analysis/results" / (SRC.stem + "_v4")
OUT.mkdir(parents=True, exist_ok=True)

SIM_C, DIF_C, GREY, INK, INK2 = "#f47230", "#257de0", "#c4c4c4", "#1f1f1f", "#6b6b6b"   # similar = orange, different = blue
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

def save(fig, name):
    fig.savefig(OUT / name)
    if "ipykernel" in sys.modules: plt.show()
    else: plt.close(fig)

def wilcox(x, y, label, unit=""):
    """Paired per-player comparison: means, difference, players up, Wilcoxon p."""
    ok = ~(np.isnan(x) | np.isnan(y)); x, y = np.asarray(x)[ok], np.asarray(y)[ok]
    diff = y - x
    p = stats.wilcoxon(x, y).pvalue if len(x) > 5 and np.any(diff != 0) else np.nan
    say(f"  {label}: {x.mean():.2f} -> {y.mean():.2f}{unit} (diff {diff.mean():+.2f}; "
        f"{(diff > 0).sum()}/{len(x)} players up; Wilcoxon p = {p:.3f})")
    return diff

say(f"data: {SRC.name}  ->  results: {OUT.relative_to(ROOT)}")

# ---------------------------------------------------------------- load
raw = pd.read_csv(SRC)
for c in ["night", "lantern_out", "pick_timed_out", "chose_best", "chose_best_mean"]:
    raw[c] = raw[c].astype(str).str.lower().eq("true")
d = raw[raw.version.isin(VERSIONS)].copy()
d["game"] = d.player + "#" + d.device_session.astype(int).astype(str)
d["received_at"] = pd.to_datetime(d.received_at)
d = d.sort_values(["game", "received_at"])
d["fast_pick"] = (d.pick_ms < PICK_MIN_MS) & d.version.isin(["v4.1-mine", "v4.2-mine"])
d["drill_s"] = d.drill_ms / 1000
s_all = d[d.block.str.startswith("shift")].copy()

# ---------------------------------------------------------------- 1. data checks
say("\n=== 1. DATA CHECKS ===")
say(f"versions kept: {d.version.value_counts().to_dict()}  (excluded: "
    f"{raw[~raw.version.isin(VERSIONS)].version.value_counts().to_dict()})")
games = s_all.groupby("game").agg(player=("player", "first"), device_session=("device_session", "first"),
                                  shifts=("shift_index", "nunique"), rounds=("round", "size"))
games["complete"] = games.shifts == 4
say(f"{d.player.nunique()} players, {d.game.nunique()} games; complete (4 shifts): {games.complete.sum()}, "
    f"incomplete: {(~games.complete).sum()}")
repeat = games[games.complete & (games.device_session > 1)].index.tolist()
say(f"repeat games on the same device (kept, dropped in robustness): {repeat}")
s = s_all[s_all.game.isin(games[games.complete].index)].copy()
say(f"main sample: {s.game.nunique()} complete games, {len(s)} shift rounds, "
    f"{s.groupby(['game', 'shift_index']).size().median():.0f} rounds per shift (median)")
say(f"shift order: {s.groupby('shift_index')['shift'].agg(lambda x: x.mode()[0]).to_dict()}")
say(f"pick timeouts: {s.pick_timed_out.mean():.1%}")
say(f"possible accidental picks (pick < {PICK_MIN_MS} ms): {s.fast_pick.sum()} rounds ({s.fast_pick.mean():.1%})")
nt = s[s.night]
say(f"night rounds ended by the lantern: {(nt.drill_ended_by == 'lantern').mean():.0%}")
day_med = s[~s.night].groupby(["game", "shift_index"]).drill_ms.median()
lan = nt.groupby(["game", "shift_index"]).lantern_ms.first().reset_index()
lan["prev_day_med"] = [day_med.get((g, i - 1), np.nan) for g, i in zip(lan.game, lan.shift_index)]
lan["ratio"] = lan.lantern_ms / lan.prev_day_med
say(f"lantern / previous day-shift median drilling: median {lan.ratio.median():.2f} "
    f"(range {lan.ratio.min():.2f}-{lan.ratio.max():.2f}; 0.60 = as designed); "
    f"lantern {lan.lantern_ms.median() / 1000:.1f} s median")
away = s.groupby("game").away_ms.sum() / 1000
say(f"time away from the tab: median {away.median():.0f} s per game; games > 60 s: {(away > 60).sum()}")
zero = s.groupby("game").n_clicks.mean()
say(f"games that almost never drilled (< 0.5 drills/round): {zero[zero < 0.5].index.tolist()}")


def per_player(df, val, by):
    return df.groupby(["game"] + by)[val].mean().unstack(by)


def shift_gold(df):
    """Gold and rounds per shift, per game and shift index."""
    return df.groupby(["game", "shift_index"]).agg(gold=("points", "sum"), rounds=("points", "size"),
                                                   night=("night", "first"))


# ---------------------------------------------------------------- 2. prediction 1: similar vs different
say("\n=== 2. PREDICTION 1: drilling and accuracy on similar vs different mines (day shifts) ===")
day = s[~s.night]
dr = per_player(day, "n_clicks", ["gap_cond"]); acc = per_player(day, "chose_best", ["gap_cond"])
dsec = per_player(day, "drill_s", ["gap_cond"])
wilcox(dr.different, dr.similar, "drills per round, different -> similar")
wilcox(dsec.different, dsec.similar, "drilling time (s), different -> similar")
wilcox(acc.different, acc.similar, "P(best tunnel), different -> similar")

fig, axs = plt.subplots(1, 2, figsize=(9, 3.8))
for ax, tab, yl in [(axs[0], dr, "Drills per round"), (axs[1], acc * 100, "Picked the best tunnel (%)")]:
    for _, r in tab[["different", "similar"]].iterrows():
        ax.plot([0, 1], r.values, color=GREY, lw=1, marker="o", ms=4, zorder=1)
    ax.plot([0, 1], tab[["different", "similar"]].mean().values, color=INK, lw=3, marker="o", ms=9, zorder=2)
    ax.set_xticks([0, 1], ["Different\n(gap 4)", "Similar\n(gap 1)"]); ax.set_xlim(-0.3, 1.3); ax.set_ylabel(yl)
axs[0].set_title("Players drill more on similar mines"); axs[1].set_title("Similar mines: far worse picks")
fig.suptitle(f"Day shifts, each grey line = one player (n = {len(dr)}), black = mean", fontsize=9, color=INK2, y=0.99)
save(fig, "1_similar_vs_different.png")

# P(best) vs drills: people and model
bins, labels = [-0.5, 0.5, 1.5, 2.5, 3.5, 4.5, 6.5, 99], ["0", "1", "2", "3", "4", "5-6", "7+"]
def pbest_curve(df, clicks="n_clicks", best="chose_best"):
    df = df.assign(bin=pd.cut(df[clicks], bins, labels=labels))
    t = df.groupby(["gap_cond", "bin"], observed=False)[best].agg(["mean", "size"]).reset_index()
    t["se"] = np.sqrt(t["mean"] * (1 - t["mean"]) / t["size"].clip(lower=1))
    return t

people = pbest_curve(day)
panels = [("Players (day shifts)", people)]
if SIM_CSV.exists():
    sim = pd.read_csv(SIM_CSV); sim = sim[(sim["shift"] == "day") & (sim.agent != "Under-thinker")]
    panels.insert(0, ("Model agents (v4 sim, day)", pbest_curve(sim.rename(columns={"gap": "gap_cond"}), "clicks")))
fig, axs = plt.subplots(1, len(panels), figsize=(4.8 * len(panels), 3.8), sharey=True, squeeze=False)
for ax, (title, t) in zip(axs[0], panels):
    for g, col in [("different", DIF_C), ("similar", SIM_C)]:
        tt = t[(t.gap_cond == g) & (t["size"] >= 5)]
        x = [labels.index(b) for b in tt.bin]
        ax.errorbar(x, tt["mean"] * 100, yerr=tt.se * 100, color=col, marker="o", capsize=3, label=g)
    ax.axhline(100 / 3, color=GREY, ls="--", lw=1); ax.text(0, 35, "chance", color=INK2, fontsize=8, ha="left")
    ax.set_xticks(range(len(labels)), labels); ax.set_xlabel("Drills in the round"); ax.set_title(title)
axs[0][0].set_ylabel("Picked the best tunnel (%)"); axs[0][0].legend(title="mines", loc="lower right")
fig.suptitle("On similar mines, more drilling barely raises accuracy", fontweight="bold", y=1.02)
save(fig, "2_pbest_vs_drills.png")
people.to_csv(OUT / "pbest_vs_drills_people.csv", index=False)
for g in ["different", "similar"]:
    tt = people[(people.gap_cond == g) & (people["size"] >= 5)]
    say(f"  P(best) by drills, {g}: " + ", ".join(f"{b}: {m:.0%} (n={n})" for b, m, n in zip(tt.bin, tt["mean"], tt["size"])))

# ---------------------------------------------------------------- 3. prediction 2: lantern
say("\n=== 3. PREDICTION 2: the lantern (night shifts) ===")
sg = shift_gold(s)
gold = sg.gold.unstack("shift_index"); rounds = sg.rounds.unstack("shift_index")
say("gold per shift by shift (D1 N1 D2 N2), mean over players: " + " ".join(f"{gold[i].mean():.0f}" for i in range(1, 5)))
say("rounds per shift (D1 N1 D2 N2): " + " ".join(f"{rounds[i].mean():.1f}" for i in range(1, 5)))
# main contrast: N1 vs the mean of the day shifts around it (controls for linear learning)
say("Main contrast: night 1 vs the mean of day 1 and day 2 (brackets it in time):")
brk = (gold[1] + gold[3]) / 2
wilcox(brk.values, gold[2].values, "gold per shift, days -> night 1")
pct = (gold[2] - brk) / brk * 100
say(f"  gold change night 1 vs surrounding days: median {pct.median():+.0f}% per player")
wilcox(((rounds[1] + rounds[3]) / 2).values, rounds[2].values, "rounds per shift, days -> night 1")
say("Secondary: night 2 vs day 2 (night 2 has no later day shift, so learning may favour it):")
wilcox(gold[3].values, gold[4].values, "gold per shift, day 2 -> night 2")

fig, axs = plt.subplots(1, 2, figsize=(10, 3.8))
for ax, tab, yl, ttl in [(axs[0], rounds, "Rounds per 2.5-min shift", "Rounds zig-zag: the lantern speeds people up"),
                         (axs[1], gold, "Gold per 2.5-min shift", "Gold rises every shift (learning + lantern)")]:
    for _, r in tab.iterrows(): ax.plot(range(1, 5), r.values, color=GREY, lw=1, marker="o", ms=3, zorder=1)
    ax.plot(range(1, 5), tab.mean().values, color=INK, lw=3, marker="o", ms=9, zorder=2)
    for i in [2, 4]: ax.axvspan(i - 0.35, i + 0.35, color="#1c1c2a", alpha=0.07, lw=0)
    ax.set_xticks(range(1, 5), ["Day 1", "Night 1", "Day 2", "Night 2"]); ax.set_ylabel(yl); ax.set_title(ttl)
fig.suptitle("Shaded = lantern shifts. Grey = one player, black = mean", fontsize=9, color=INK2, y=0.99)
save(fig, "3_gold_by_shift.png")

say("Drills and accuracy, day vs night, by mine type (per-player means):")
dn = s.groupby(["game", "gap_cond", "night"]).agg(drills=("n_clicks", "mean"), best=("chose_best", "mean"),
                                                   gold=("points", "mean")).reset_index()
for g in ["similar", "different"]:
    t = dn[dn.gap_cond == g].pivot(index="game", columns="night")
    wilcox(t.drills[False].values, t.drills[True].values, f"{g}: drills, day -> night")
    wilcox(t.best[False].values, t.best[True].values, f"{g}: P(best), day -> night")
    wilcox(t.gold[False].values, t.gold[True].values, f"{g}: gold per round, day -> night")
cut = dn.pivot_table(index="game", columns=["gap_cond", "night"], values="drills")
cut_sim = cut[("similar", False)] - cut[("similar", True)]; cut_dif = cut[("different", False)] - cut[("different", True)]
wilcox(cut_dif.values, cut_sim.values, "drills cut by the lantern, different -> similar")

fig, axs = plt.subplots(1, 2, figsize=(9, 3.8))
for ax, col, yl, mul in [(axs[0], "drills", "Drills per round", 1), (axs[1], "best", "Picked the best tunnel (%)", 100)]:
    for g, c in [("different", DIF_C), ("similar", SIM_C)]:
        t = dn[dn.gap_cond == g].groupby("night")[col]
        m, se = t.mean() * mul, t.sem() * mul
        ax.errorbar([0, 1], m.values, yerr=se.values, color=c, marker="o", capsize=3, label=g)
    ax.set_xticks([0, 1], ["Day", "Night (lantern)"]); ax.set_xlim(-0.3, 1.3); ax.set_ylabel(yl)
axs[0].set_title("The lantern cuts drilling"); axs[1].set_title("…and accuracy")
axs[1].legend(title="mines"); fig.suptitle("Mean ± SE across players", fontsize=9, color=INK2, y=0.99)
save(fig, "4_day_vs_night.png")

say("Individual differences: does the lantern help heavy drillers more?")
heavy = day.groupby("game").n_clicks.mean()
rho, p = stats.spearmanr(heavy.loc[pct.index], pct)
say(f"  day drills per round vs gold change night 1 (%): Spearman rho = {rho:.2f}, p = {p:.3f}, n = {len(pct)}")
fig, ax = plt.subplots(figsize=(5.5, 3.8))
ax.scatter(heavy.loc[pct.index], pct, color=INK, s=40, zorder=2)
ax.axhline(0, color=GREY, lw=1)
ax.set_xlabel("Day-shift drills per round (player's own level)")
ax.set_ylabel("Gold, night 1 vs surrounding days (%)")
ax.set_title(f"Heavier drillers vs lantern effect (rho = {rho:.2f}, p = {p:.2f})")
save(fig, "5_lantern_vs_drilling_level.png")

# ---------------------------------------------------------------- 4. matched mines
say("\n=== 4. MATCHED MINES: same mine, same player, day vs night ===")
s["bank_choice"] = [json.loads(m).get(c) if isinstance(m, str) and isinstance(c, str) else np.nan
                    for m, c in zip(s.letter_map, s.chosen_path)]
mp = s.groupby(["game", "problem_id", "night"]).agg(choice=("bank_choice", "first"), drills=("n_clicks", "first"),
                                                     gold=("points", "first"), gap=("gap_cond", "first"),
                                                     best=("chose_best", "first")).unstack("night").dropna()
mp.columns = [f"{a}_{'night' if b else 'day'}" for a, b in mp.columns]
mp["changed"] = mp.choice_day != mp.choice_night
mp["gap"] = mp.gap_day
say(f"{len(mp)} matched pairs from {mp.index.get_level_values(0).nunique()} games")
for g in ["similar", "different"]:
    t = mp[mp.gap == g]
    say(f"  {g}: choice changed in {t.changed.mean():.0%}; drills {t.drills_day.mean():.1f} -> {t.drills_night.mean():.1f}; "
        f"best {t.best_day.mean():.0%} -> {t.best_night.mean():.0%}; gold/round {t.gold_day.mean():.1f} -> {t.gold_night.mean():.1f}")
pp = mp.groupby(level=0).agg(gd=("gold_day", "mean"), gn=("gold_night", "mean"))
wilcox(pp.gd.values, pp.gn.values, "gold per round on matched mines, day -> night (per player)")
mp.to_csv(OUT / "matched_pairs.csv")

# ---------------------------------------------------------------- 5. robustness
say("\n=== 5. ROBUSTNESS ===")
for label, keep in [(f"without possible accidental picks (< {PICK_MIN_MS} ms)", ~s.fast_pick),
                    ("without repeat games", ~s.game.isin(repeat))]:
    r = s[keep]; rd = r[~r.night]
    a = per_player(rd, "chose_best", ["gap_cond"]); dr2 = per_player(rd, "n_clicks", ["gap_cond"])
    say(f"{label}: {r.game.nunique()} games, {len(r)} rounds")
    wilcox(dr2.different.values, dr2.similar.values, "drills, different -> similar")
    wilcox(a.different.values, a.similar.values, "P(best), different -> similar")
    g2 = shift_gold(r).gold.unstack("shift_index")
    wilcox(((g2[1] + g2[3]) / 2).values, g2[2].values, "gold per shift, days -> night 1")

# ---------------------------------------------------------------- outputs
s.drop(columns=["clicks", "leader_after_each_click", "inter_click_ms", "node_values", "path_cells",
                "away_events"]).to_csv(OUT / "shift_rounds_clean.csv", index=False)
games.to_csv(OUT / "games.csv")
(OUT / "summary.txt").write_text("\n".join(log))
print(f"\nwrote {OUT}")
