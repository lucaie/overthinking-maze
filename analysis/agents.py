"""Simulated players (model v1, search side).

The agent reveals stops one at a time. Before each reveal it computes the myopic VOC of
every unrevealed stop (task.vocs). It clicks while
    kappa * max VOC > w * price      and time is left,
then chooses with softmax(beta * U), U_k = p(I_k) * estimated reward_k.
  balanced      w=1,   kappa=1
  cost-blind    w<1    (feels only part of the cost of thinking)
  belief error  kappa>1 (over-values thinking);  kappa<1 = under-thinker
Only r = w / kappa matters for behaviour (see README).
Time: each click takes tau seconds; a deadline is a time budget, never a click cap.
"""
import numpy as np
from task import STEPS, p_correct, make_maze, path_values, vocs


def play(rng, w=1.0, kappa=1.0, beta=0.3, price=2, budget=np.inf, tau=1.0, maze=None, r_bal=0.5):
    """Play one round. Returns clicks, time, choice, gut choice (where a balanced agent would stop) and payoff."""
    vals, nats, big_at = maze if maze is not None else make_maze(rng)
    p = p_correct(nats)
    revealed = np.zeros((3, STEPS), bool); big_found = np.zeros(3, bool)
    clicks = 0; t = 0.0; gut = None
    while t + tau <= budget:
        V = vocs(revealed, vals, big_found, p)
        best = V.max()
        if best == -np.inf: break
        if gut is None and not (best > r_bal * price):  # where the balanced agent would stop
            gut = int(np.argmax(path_values((vals * revealed).sum(1), p)))
        if not (kappa * best > w * price): break
        k, i = np.unravel_index(np.argmax(V + rng.random(V.shape) * 1e-6), V.shape)
        revealed[k, i] = True; big_found[k] |= (i == big_at[k]); clicks += 1; t += tau
    U = path_values((vals * revealed).sum(1), p)
    if gut is None: gut = int(np.argmax(U))
    pr = np.exp(beta * (U - U.max())); pr /= pr.sum()
    choice = rng.choice(3, p=pr)
    true_U = p * vals.sum(1)
    return dict(clicks=clicks, time=t, choice=choice, gut=gut, same_as_gut=choice == gut,
                chose_best=choice == int(np.argmax(true_U)), chosen_nats=nats[choice],
                exp_payoff=true_U[choice] - price * clicks)
