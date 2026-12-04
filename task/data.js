// ============================================================
// DATA: device code, one CSV row per round, sending to the Google Sheet, local backup,
// leaderboard, end summary.
// To log a new measure, store it on the round state T in game.js and add a column in makeRow().
// ============================================================
const $ = id => document.getElementById(id);   // DOM helper, also used by game.js

// --- Device code: random, made once per browser, no personal data ---
const DEVICE_KEY = 'goldmine_device';
// ?src=friends|student|traveller|reddit|...  -> saved as `source` on every row (how the player found the game)
// ?newplayer -> fresh device code, for a new person playing on the same computer (e.g. your laptop)
const URLQ = new URLSearchParams(location.search);
const SOURCE = (URLQ.get('src') || 'direct').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30) || 'direct';
let NEW_PLAYER = URLQ.has('newplayer');
function deviceInfo() {
  let d = null; try { d = JSON.parse(localStorage.getItem(DEVICE_KEY)); } catch (e) { }
  if (NEW_PLAYER) {                                   // once per page load; drop the flag so a reload keeps this code
    d = null; NEW_PLAYER = false;
    URLQ.delete('newplayer'); const q = URLQ.toString();
    try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { }
  }
  if (!d || !d.code) {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(8); crypto.getRandomValues(r);
    const s = [...r].map(x => A[x % A.length]).join('');
    d = { code: s.slice(0, 4) + '-' + s.slice(4), sessions: 0 };
  }
  return d;
}
function saveDevice(d) { try { localStorage.setItem(DEVICE_KEY, JSON.stringify(d)); } catch (e) { } }

// Build the CSV row for the round that just finished. `o` holds the outcome computed in finish().
function makeRow(o) {
  const ic = T.clicks.map((c, i) => i ? c.t - T.clicks[i - 1].t : c.t), awayMs = T.away.reduce((s, a) => s + a.to - a.from, 0);
  const row = {
    // design
    player: pid, session: sessionId, device_session: deviceSession, version: CFG.version, source: SOURCE, round: roundNo, block: T.block, shift: T.night ? 'night' : 'day',
    night: T.night, lantern_ms: T.night ? dlMs : '', natural_drill_ms: naturalMs,
    shift_index: T.block === 'practice' ? 0 : +T.block.slice(5),
    lantern_basis: T.night ? lanternBasis : '', lantern_basis_n: T.night ? lanternBasisN : '', lantern_basis_median_ms: T.night ? lanternBasisMs : '', gap_cond: T.prob.gapCond, gap: T.prob.gap, sd: CFG.sd,
    problem_id: T.prob.id, mine_copy: T.prob.copy || '', rotation: T.prob.rot ?? '', mirrored: T.prob.mir ?? '', letter_map: T.prob.letterMap ? JSON.stringify(T.prob.letterMap) : '',
    reveal_ms: CFG.revealMs, pick_window_ms: T.block === 'practice' ? CFG.pickPracticeMs : CFG.pickMs, comp_attempts: compAttempts
  };
  // tunnels
  PATHS.forEach(n => { const p = T.paths[n]; row['mean_' + n] = p.mean; row['reward_' + n] = o.totals[n]; row['len_' + n] = p.cells.length; row['drilled_' + n] = p.shown.filter(Boolean).length; });
  Object.assign(row, {
    best_path: o.best, best_mean_path: o.bestMean,
    node_values: JSON.stringify(Object.fromEntries(PATHS.map(n => [n, T.paths[n].vals]))),
    path_cells: JSON.stringify(Object.fromEntries(PATHS.map(n => [n, T.paths[n].cells]))),
    // computation (drilling)
    n_clicks: T.clicks.length, clicks: JSON.stringify(T.clicks), leader_after_each_click: JSON.stringify(T.leaders),
    time_first_click_ms: T.clicks.length ? T.clicks[0].t : '', inter_click_ms: JSON.stringify(ic),
    start_wait_ms: T.tReady != null ? Math.round(T.tReady - T.tShown) : '',
    drill_ms: Math.round(T.tDrillEnd - T.t0), drill_ended_by: T.drillEnd, lantern_out: T.drillEnd === 'lantern',
    // choice
    pick_ms: T.tChoice != null ? Math.round(T.tChoice - T.tDrillEnd) : '', pick_timed_out: T.pickTimedOut,
    decision_ms: T.tChoice != null ? Math.round(T.tChoice - T.t0) : '',
    chosen_path: T.chosen || '', chosen_mean: T.chosen ? T.paths[T.chosen].mean : '',
    chose_best: T.chosen === o.best, chose_best_mean: T.chosen === o.bestMean,
    leader_at_choice: o.leader, chose_leader: T.chosen ? T.chosen === o.leader : '',
    confidence: T.confidence ?? '', confidence_ms: T.confidence != null ? Math.round(T.tConf - T.tChoice) : '',
    // attention
    away_ms: awayMs, away_events: JSON.stringify(T.away),
    // outcome
    points: o.points, total_points: total, shift_ms_left: T.shiftLeft ?? ''
  });
  return row;
}

// --- Sending to the Google Sheet (fire and forget; the local copy is the backup) ---
let sendFails = 0;
function post(obj) {
  if (!CFG.submitUrl) return;
  fetch(CFG.submitUrl, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(obj) })
    .catch(() => { sendFails++; });
}
const sendRow = row => post({ type: 'round', ...row });
const sendSummary = s => post({ type: 'summary', ...s });

// --- Leaderboard (top N by total gold, first session per device only) ---
async function fetchTop() {
  if (!CFG.submitUrl) return null;
  try { const r = await fetch(CFG.submitUrl + '?top=' + CFG.leaderboardSize); const j = await r.json(); return Array.isArray(j.top) ? j.top : null; }
  catch (e) { return null; }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function renderBoard(top, me) {
  const same = x => x.player === me.player && x.session === me.session;
  let rows = (top || []).map(x => ({ ...x }));
  const mine = rows.find(same); if (mine) mine.name = me.name || mine.name;
  if (me.counts && !mine) rows.push(me);                      // our score may not have arrived yet
  rows.sort((a, b) => b.gold - a.gold);
  const rank = me.counts ? rows.findIndex(same) + 1 : 0;
  $('boardBody').innerHTML = rows.slice(0, CFG.leaderboardSize).map((x, i) =>
    `<tr class="${same(x) ? 'mine' : ''}"><td class="rk r${i + 1}">#${i + 1}</td><td class="nm"><span>${esc(x.name || x.player)}${same(x) && (x.name || x.player) !== 'YOU' ? ' (you)' : ''}</span></td><td>${x.gold}</td></tr>`).join('')
    + (rank > CFG.leaderboardSize ? `<tr class="mine"><td class="rk">#${rank}</td><td class="nm"><span>${esc(me.name || me.player)}${(me.name || me.player) !== 'YOU' ? ' (you)' : ''}</span></td><td>${me.gold}</td></tr>` : '');
  $('boardNote').textContent = !me.counts ? 'Only your first finished game on this device goes on the board, so this one isn\'t ranked.'
    : top ? (rank === 1 ? 'You\'re the top miner!' : `You're #${rank} of ${rows.length} miners.`)
      : 'The online leaderboard isn\'t available right now, so only your score is shown.';
}

// --- CSV and localStorage backup ---
const STORE = 'goldmine_log';
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { return null; } }
function saveRow(row) { const s = loadStore(); if (!s) return false; (s[row.player] = s[row.player] || []).push(row); try { localStorage.setItem(STORE, JSON.stringify(s)); return true; } catch (e) { return false; } }
function toCSV(rows) {
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))], e = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.join(','), ...rows.map(r => cols.map(c => e(r[c])).join(','))].join('\n');
}

// --- End-of-game summary table + CSV ---
function showSummary() {
  const real = log.filter(r => r.block !== 'practice'), mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
  const f = (v, d = 1) => isNaN(v) ? '–' : v.toFixed(d);
  const conds = []; [false, true].forEach(nt => Object.keys(CFG.gaps).forEach(g => conds.push({ nt, g })));
  $('sumBody').innerHTML = conds.map(({ nt, g }) => {
    const r = real.filter(x => x.gap_cond === g && x.night === nt);
    return `<tr><td>${nt ? 'Night' : 'Day'}, ${g} tunnels</td><td>${r.length}</td><td>${f(mean(r.map(x => x.n_clicks)))}</td><td>${f(mean(r.map(x => x.drill_ms)) / 1000)}</td><td>${r.length ? Math.round(100 * mean(r.map(x => +x.chose_best))) + '%' : '–'}</td><td>${f(mean(r.map(x => x.points)))}</td></tr>`;
  }).join('');
  $('csv').value = toCSV(log);
  $('sendNote').textContent = !CFG.submitUrl ? 'Online saving is off, so please copy your data below and send it to Luca.'
    : sendFails ? `Some rounds may not have been sent (${sendFails}). Please copy your data below and send it to Luca.`
      : 'Your data was saved automatically. Thank you!';
}
$('copyBtn').onclick = async () => { try { await navigator.clipboard.writeText($('csv').value); $('copied').textContent = 'Copied.'; } catch (e) { $('csv').select(); $('copied').textContent = 'Press Ctrl/Cmd+C to copy the selected text.'; } };
