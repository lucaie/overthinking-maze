// ============================================================
// DATA: player code, one CSV row per round, sending to the Google Sheet, local backup,
// end summary, saved-data panel.
// To log a new measure, store it on the round state T in game.js and add a column in makeRow().
// ============================================================
const $ = id => document.getElementById(id);   // DOM helper, also used by game.js

// Student number -> short code. The same number always gives the same code; the number itself
// is never stored or sent. (Pseudonymous, not anonymous: short numbers could be guessed.)
function playerCode(id) {
  const str = 'overthinking-maze|' + id.trim().toLowerCase();
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}

// Build the CSV row for the round that just finished. `o` holds the outcome computed in finish().
function makeRow(o) {
  const ic = T.clicks.map((c, i) => i ? c.t - T.clicks[i - 1].t : c.t), awayMs = T.away.reduce((s, a) => s + a.to - a.from, 0);
  const row = {
    // design
    player: pid, session: sessionId, version: CFG.version, round: roundNo, block: T.block, part: T.part, deadline: T.deadline,
    deadline_ms: T.deadline ? dlMs : '', natural_decision_ms: naturalMs, gap_cond: T.prob.gapCond, gap: T.prob.gap, sd: CFG.sd,
    reveal_ms: CFG.revealMs
  };
  // paths
  PATHS.forEach(n => { const p = T.paths[n]; row['mean_' + n] = p.mean; row['reward_' + n] = o.totals[n]; row['len_' + n] = p.cells.length; row['revealed_' + n] = p.shown.filter(Boolean).length; });
  Object.assign(row, {
    best_path: o.best, best_mean_path: o.bestMean,
    node_values: JSON.stringify(Object.fromEntries(PATHS.map(n => [n, T.paths[n].vals]))),
    path_cells: JSON.stringify(Object.fromEntries(PATHS.map(n => [n, T.paths[n].cells]))),
    // computation
    n_clicks: T.clicks.length, clicks: JSON.stringify(T.clicks), leader_after_each_click: JSON.stringify(T.leaders),
    time_first_click_ms: T.clicks.length ? T.clicks[0].t : '', inter_click_ms: JSON.stringify(ic),
    start_wait_ms: T.tReady != null && T.tShown != null ? Math.round(T.tReady - T.tShown) : '',
    decision_ms: T.tChoice != null ? Math.round(T.tChoice - T.t0) : '', timed_out: T.timedOut,
    // choice
    chosen_path: T.chosen || '', chosen_mean: T.chosen ? T.paths[T.chosen].mean : '',
    chose_best: T.chosen === o.best, chose_best_mean: T.chosen === o.bestMean,
    leader_at_choice: o.leader, chose_leader: T.chosen ? T.chosen === o.leader : '',
    confidence: T.confidence ?? '', confidence_ms: T.confidence != null ? Math.round(T.tConf - T.tChoice) : '',
    // attention
    away_ms: awayMs, away_events: JSON.stringify(T.away),
    // outcome
    points: o.points, total_points: total, block_ms_left: T.blockLeft ?? ''
  });
  return row;
}

// --- Sending to the Google Sheet (fire and forget; the local copy is the backup) ---
let sentCount = 0, sendFails = 0;
function sendRow(row) {
  if (!CFG.submitUrl) return;
  fetch(CFG.submitUrl, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(row) })
    .then(() => { sentCount++; }).catch(() => { sendFails++; });
}

// --- CSV and localStorage ---
const STORE = 'overthinking_maze_v3';
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { return null; } }
function saveRow(row) { const s = loadStore(); if (!s) return false; (s[row.player] = s[row.player] || []).push(row); try { localStorage.setItem(STORE, JSON.stringify(s)); return true; } catch (e) { return false; } }
function toCSV(rows) {
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))], esc = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
}

// --- End-of-game summary table + CSV ---
function showSummary() {
  const real = log.filter(r => r.block !== 'practice'), mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
  const f = (v, d = 1) => isNaN(v) ? '–' : v.toFixed(d);
  const conds = []; [false, true].forEach(dl => Object.keys(CFG.gaps).forEach(g => conds.push({ dl, g })));
  $('sumBody').innerHTML = conds.map(({ dl, g }) => {
    const r = real.filter(x => x.gap_cond === g && x.deadline === dl);
    return `<tr><td>${dl ? 'Time limit' : 'No limit'}, ${g} paths</td><td>${r.length}</td><td>${f(mean(r.map(x => x.n_clicks)))}</td><td>${f(mean(r.filter(x => x.decision_ms !== '').map(x => x.decision_ms)) / 1000)}</td><td>${r.length ? Math.round(100 * mean(r.map(x => +x.chose_best))) + '%' : '–'}</td><td>${f(mean(r.filter(x => x.confidence !== '').map(x => x.confidence)))}</td><td>${f(mean(r.map(x => x.points)))}</td></tr>`;
  }).join('');
  $('csv').value = toCSV(log);
  $('sendNote').textContent = !CFG.submitUrl ? 'Online saving is off, so please copy your data below and send it to Luca.'
    : sendFails ? `Some rounds may not have been sent (${sendFails}). Please copy your data below and send it to Luca.`
      : 'Your data has been sent automatically. Thank you! A copy is below, just in case.';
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
