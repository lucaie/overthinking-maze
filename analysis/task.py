"""The maze task as the model sees it. Shared by agents.py (simulation) and fit.py (fitting).

CFG = the game's current settings, read from task/config.js.
The v1 model (search + memory, v2.8 task) keeps its own constants below.
"""
import json, re
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / 'analysis' / 'results'
LEVELS = ['low', 'mid', 'high']


def load_config(path=ROOT / 'task' / 'config.js'):
    """Read `const CFG = {...};` from config.js into a dict."""
    s = Path(path).read_text()
    s = re.sub(r'(^|\s)//[^\n]*', r'\1', s, flags=re.M)         # drop comments (not the // in URLs)
    s = s[s.index('{'):s.rindex('}') + 1]
    s = re.sub(r'([{,]\s*)([A-Za-z_]\w*)\s*:', r'\1"\2":', s)   # quote keys
    s = s.replace("'", '"')
    s = re.sub(r',(\s*[}\]])', r'\1', s)                        # trailing commas
    return json.loads(s)


CFG = load_config()   # current game settings (v3: reward gap x deadline, see v3_sim.py)

# --- v1 model (agents.py, simulate.py, fit.py) uses the v2.8 task: fixed here so it keeps working ---
SMALL = np.array([-8, -4, 4, 8])
BIG = np.array([-48, -24, 24, 48])
STEPS = 6
COSTS = [2, 4]

# --- Model assumptions (not game settings) ---
# Representative nats values per band, used to generate simulated mazes.
NATS = {'low': [0.451], 'mid': [0.637, 0.868], 'high': [1.011, 1.099]}


def p_correct(I, a=5.0, b=3.0):
    """Walk accuracy vs complexity (a, b set so ~97% at 0.45 nats, ~86% at 1.05; pilots: 100% vs 84-92%)."""
    return 1 / (1 + np.exp(-(a - b * I)))


def make_maze(rng):
    """One simulated round: values (3 x STEPS), nats per path, position of each path's big value."""
    nats = np.array([rng.choice(NATS[k]) for k in LEVELS])
    vals = rng.choice(SMALL, size=(3, STEPS))
    big_at = rng.integers(0, STEPS, size=3)
    vals[np.arange(3), big_at] = rng.choice(BIG, size=3)
    return vals, nats, big_at


def path_values(known_sum, p):
    """Expected value of each path: p(I) x revealed sum (unrevealed stops have expected value 0)."""
    return p * known_sum


def vocs(revealed, vals, big_found, p, small=SMALL, big=BIG):
    """Myopic value of computation of revealing each unrevealed stop (3 x STEPS; -inf if revealed).

    VOC = expected value of the best path after one more reveal - value of the best path now.
    Every unrevealed stop on a path gets the same VOC (the big value is equally likely at each).
    """
    known_sum = (vals * revealed).sum(1)
    U = path_values(known_sum, p); base = U.max()
    out = np.full(revealed.shape, -np.inf)
    for k in range(3):
        unrev = np.where(~revealed[k])[0]
        if len(unrev) == 0: continue
        pbig = 0.0 if big_found[k] else 1.0 / len(unrev)
        others = np.delete(U, k).max()
        ev = 0.0
        for v_set, pw in ((big, pbig), (small, 1 - pbig)):
            if pw == 0: continue
            newU = p[k] * (known_sum[k] + v_set)
            ev += pw * np.maximum(newU, others).mean()
        out[k, unrev] = ev - base
    return out


def round_from_row(r):
    """Rebuild a played round from one game CSV row: values, p(I), big positions, click list."""
    vals = np.array([json.loads(r.node_values)[k] for k in LEVELS], float)
    p = p_correct(np.array([r[f'nats_{k}'] for k in LEVELS]))
    bigpos = np.array([int(r[f'bigpos_{k}']) - 1 for k in LEVELS])
    clicks = [(LEVELS.index(''.join(ch for ch in c['node'] if ch.isalpha())), int(c['node'][-1]) - 1)
              for c in json.loads(r.clicks)]
    return vals, p, bigpos, clicks
