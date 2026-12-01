// ============================================================
// DATA: one CSV row per round, auto-save in the browser, end summary, saved-data panel.
// To log a new measure, add it to the round state T in game.js and add a column in makeRow().
// ============================================================
const $ = id => document.getElementById(id);   // DOM helper, also used by game.js

// Build the CSV row for the round that just finished. `o` holds the outcome computed in finish().
function makeRow(o) {
  const ic = T.clicks.map((c, i) => i ? c.t - T.clicks[i - 1].t : c.t), awayMs = T.away.reduce((s, a) => s + a.to - a.from, 0);
  const row = {
    // design
    player: pid, session: sessionId, version: CFG.version, round: ti + 1, block: T.block, problem_id: T.prob.id, copy: T.copy || '',
    rotation: T.xf[0], mirrored: T.xf[1], click_cost: T.cost, deadline: T.deadline, deadline_ms: T.deadline ? dlMs : '', natural_plan_ms: naturalMs,
    timed_out: T.timedOut, froze: T.froze
  };
  // mazes
  LEVELS.forEach((n, i) => { const q = T.paths[n]; row['reward_' + n] = o.sums[i]; row['nats_' + n] = +q.nats.toFixed(3); row['acts_' + n] = q.acts; row['bigpos_' + n] = q.bigAt + 1; });
  Object.assign(row, {
    node_values: JSON.stringify(Object.fromEntries(LEVELS.map(n => [n, T.paths[n].vals]))),
    path_cells: JSON.stringify(Object.fromEntries(LEVELS.map(n => [n, T.paths[n].cells]))),
    // computation
    n_clicks: T.clicks.length, clicks: JSON.stringify(T.clicks), leader_after_each_click: JSON.stringify(T.leaders),
    time_first_click_ms: T.clicks.length ? T.clicks[0].t : '', inter_click_ms: JSON.stringify(ic),
    start_wait_ms: T.tReady && T.tCardEnd ? Math.round(T.tReady - T.tCardEnd) : '',
    planning_time_ms: Math.round(T.tDone - T.t0), choice_time_ms: Math.round(T.tChoice - T.tDone),
    // choice and memory
    chosen_path: T.chosen || '', chosen_nats: o.p ? +o.p.nats.toFixed(3) : '', best_path: o.best, chose_best: T.chosen === o.best,
    walk_keys: JSON.stringify(T.walk), walk_correct: o.p ? !o.err : '', first_error_step: o.err || '',
    // attention
    away_ms: awayMs, away_events: JSON.stringify(T.away),
    // outcome
    path_reward: o.reward, paid_for_clicks: o.paid, score: o.score
  });
  return row;
}

// --- CSV and localStorage ---
const STORE = 'overthinking_maze_log';
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { return null; } }
function saveRow(row) { const s = loadStore(); if (!s) return false; (s[row.player] = s[row.player] || []).push(row); try { localStorage.setItem(STORE, JSON.stringify(s)); return true; } catch (e) { return false; } }
function toCSV(rows) {
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))], esc = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
}

// --- End-of-game summary table + CSV ---
function showSummary() {
  const real = log.filter(r => r.block !== 'practice'), mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const conds = []; [false, true].forEach(dl => CFG.costs.forEach(c => conds.push({ dl, c })));
  $('sumBody').innerHTML = conds.map(({ dl, c }) => {
    const r = real.filter(x => x.click_cost === c && x.deadline === dl);
    return `<tr><td>${c} pt, ${dl ? 'time limit' : 'no limit'}</td><td>${mean(r.map(x => x.n_clicks)).toFixed(1)}</td><td>${(mean(r.map(x => x.planning_time_ms)) / 1000).toFixed(1)}</td><td>${Math.round(100 * mean(r.map(x => +x.chose_best)))}%</td><td>${Math.round(100 * mean(r.filter(x => x.walk_correct !== '').map(x => +x.walk_correct)))}%</td><td>${mean(r.map(x => x.score)).toFixed(1)}</td></tr>`;
  }).join('');
  $('csv').value = toCSV(log);
}
$('copyBtn').onclick = async () => { try { await navigator.clipboard.writeText($('csv').value); $('copied').textContent = 'Copied.'; } catch (e) { $('csv').select(); $('copied').textContent = 'Press Ctrl/Cmd+C to copy the selected text.'; } };

// --- "Saved data on this device" panel ---
let delArmed = false;
function refreshPanel() {
  const s = loadStore(), sel = $('savedSel'); $('savedCsv').classList.add('hide'); delArmed = false; $('delBtn').textContent = 'Delete this ID';
  if (!s) { $('savedInfo').textContent = 'This browser blocks saving, so use the Copy button at the end of each game.'; sel.innerHTML = ''; return; }
  const ids = Object.keys(s); const keep = sel.value;
  sel.innerHTML = ids.length ? ids.map(id => { const r = s[id], ses = new Set(r.map(x => x.session)).size; return `<option value="${id.replace(/"/g, '&quot;')}">${id.replace(/</g, '&lt;')} (${r.length} rounds, ${ses} session${ses > 1 ? 's' : ''})</option>`; }).join('') : '<option value="">No saved data yet</option>';
  if (ids.includes(keep)) sel.value = keep;
  $('savedInfo').textContent = ids.length ? '' : 'Nothing saved yet. Data appears here after your first round.';
}
const selRows = () => { const s = loadStore(); return s && s[$('savedSel').value] || []; };
$('showBtn').onclick = () => { const r = selRows(); if (!r.length) return; $('savedCsv').value = toCSV(r); $('savedCsv').classList.remove('hide'); };
$('copySavedBtn').onclick = async () => {
  const r = selRows(); if (!r.length) return; const t = toCSV(r); $('savedCsv').value = t; $('savedCsv').classList.remove('hide');
  try { await navigator.clipboard.writeText(t); $('savedInfo').textContent = 'Copied ' + r.length + ' rounds.'; } catch (e) { $('savedCsv').select(); $('savedInfo').textContent = 'Press Ctrl/Cmd+C to copy the selected text.'; }
};
$('delBtn').onclick = () => {
  const id = $('savedSel').value; if (!id) return;
  if (!delArmed) { delArmed = true; $('delBtn').textContent = 'Click again to delete ' + id; return; }
  const s = loadStore(); if (s) { delete s[id]; try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { } } refreshPanel(); $('savedInfo').textContent = 'Deleted ' + id + '.';
};
