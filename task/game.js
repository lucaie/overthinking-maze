// ============================================================
// GAME: session plan, round flow, drawing, animations and input.
// Session: intro + check -> practice (day, then night) -> 4 shifts, day/night/day/night (CFG.shiftPlan) -> end.
// Night-shift lantern = CFG.dlFrac x median drilling time of the previous day shift (calibrateShift).
// Round phases: ready -> drill -> pick -> conf -> dig -> feedback
//   drill: test-drill spots (1 s each). DONE button in the panel (or Space) to stop. Night: also ends when the lantern dies.
//   The board is for drilling only; DONE and the pick happen in the panel (no accidental clicks).
//   pick:  CFG.pickMs to choose a tunnel (same in all shifts); no pick = 0 gold.
// Loaded last (after config.js, maze.js, data.js).
// ============================================================
const S = 40, MARGIN = 44, svg = $('svg'), msg = $('msg');
const DONE_DELAY_MS = 1000;   // DONE becomes available after the first drill or this long
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COL = { gold: '#ffc83d' };

// ?demo = presenter mode: looks like the real task (intro, quiz, one day + one night shift, leaderboard), with
// PREV / NEXT to jump between steps (also PageUp / PageDown, e.g. a presentation clicker). Nothing is saved or sent.
const QS = new URLSearchParams(location.search), PRESENT = QS.has('demo');

// --- Session state ---
let pid = '', sessionId = '', deviceSession = '', demo = false, plan = [], seg = 0, segRound = 0, roundNo = 0, compAttempts = 0;
let dlMs = CFG.dlDefault, naturalMs = '', T = null, total = 0, log = [], phase = 'intro', timers = [], raf = null, gapQueue = [];
let shiftEnd = null, clock = null, shownGold = 0, bestRound = null, myName = '', mineOrder = [], mineXf = {}, warned = [];
let freshMine = 0, mineSeen = {}, dayMines = [], replay = [];          // matched mines: night shift replays the previous day shift's mines
let lanternBasis = '', lanternBasisN = '', lanternBasisMs = '';      // what the current lantern was computed from (logged)
const nShifts = CFG.shiftPlan.length;

const pickMs = () => T && T.block === 'practice' ? CFG.pickPracticeMs : CFG.pickMs;   // pick window for this round
const nextGap = () => { if (!gapQueue.length) gapQueue = shuffle(Object.keys(CFG.gaps)); return gapQueue.pop(); };  // balanced in pairs
const now = () => performance.now();
const later = (f, ms) => timers.push(setTimeout(f, ms));
function clearTimers() { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); $('timer').classList.remove('on'); $('pickbar').classList.remove('on'); }
function show(ids) { ['intro', 'brk', 'game', 'end'].forEach(s => $(s).classList.toggle('hide', !ids.includes(s))); }

// ---------- Session plan ----------
function buildPlan() {
  // fixed mines: one shuffled order per player (pairs of similar/different, so gaps stay balanced).
  // Day shifts take fresh bank mines in that order; each night shift replays the previous day shift's mines
  // (reshuffled), then gets random unmatched mines (id 'X', so the bank is saved for day shifts).
  // Each bank mine has two looks (rotation/mirroring + letter shuffle): copy 1 (day) and copy 2 (night).
  const pairs = shuffle(Array.from({ length: CFG.bankSize / 2 }, (_, k) => shuffle([2 * k, 2 * k + 1])));
  mineOrder = pairs.flat(); mineXf = {};
  MINE_BANK.forEach(m => { const xf = shuffle(Array.from({ length: 8 }, (_, k) => [k % 4, k >= 4])).slice(0, 2); mineXf[m.id] = [1, 2].map((_, c) => ({ rot: xf[c][0], mir: xf[c][1], order: shuffle([0, 1, 2]) })); });
  freshMine = 0; mineSeen = {}; dayMines = []; replay = [];
  return [
    { kind: 'break', id: 'practiceDay' }, { kind: 'practice', nights: Array(CFG.practiceDay).fill(false) },
    { kind: 'break', id: 'practiceNight' }, { kind: 'practice', nights: Array(CFG.practiceNight).fill(true) },
    ...CFG.shiftPlan.flatMap((night, i) => [{ kind: 'break', id: 'shift', part: i + 1, night }, { kind: 'shift', part: i + 1, night }]),
    { kind: 'end' }];
}

function runSegment() {
  const s = plan[seg]; segRound = 0; gapQueue = []; bestRound = null;
  if (s.kind === 'practice') { show(['game']); newRound(); }
  else if (s.kind === 'break') { if (s.id === 'shift' && s.night && !demo) calibrateShift(s.part); showBreak(s); }
  else if (s.kind === 'shift') {
    if (s.night) replay = shuffle(dayMines); else dayMines = [];
    shiftEnd = now() + CFG.shiftMs; startClock(); show(['game']); newRound();
  }
  else end();
  if (PRESENT) presLabel();
}

function showBreak(s) {
  clearTimers(); stopClock(); phase = 'break'; show(['brk']);
  const mins = CFG.shiftMs % 30000 ? `${Math.round(CFG.shiftMs / 1000)} seconds` : `${CFG.shiftMs / 60000} minutes`, lamp = `${dlMs / 1000} seconds`;
  const day = 'The mine\'s <b>electric lights are on</b>. Drill as many spots as you like, then press <b>DONE</b>.';
  const night = `The <b>power is out</b>. Your lantern has oil for about <b>${lamp}</b> of drilling per round. As it burns down the mine gets darker, and when it runs out you can't drill anymore.`;
  const pick = ` Then you have <b>${(s.kind === 'break' && s.id === 'shift' ? CFG.pickMs : CFG.pickPracticeMs) / 1000} seconds</b> to pick a tunnel.`;
  const T_ = { practiceDay: ['PRACTICE · DAY', `${CFG.practiceDay} practice rounds. ${day}${pick}`, 'bulb'],
    practiceNight: ['PRACTICE · NIGHT', `${CFG.practiceNight} practice round${CFG.practiceNight === 1 ? '' : 's'}. ${night}${pick}`, 'lantern'],
    shift: [`SHIFT ${s.part} OF ${nShifts} · ${s.night ? 'NIGHT' : 'DAY'}`, `You have <b>${mins}</b>. Mine as many rounds as you like and collect as much gold as you can. ${s.night ? night : day}${pick}`, s.night ? 'lantern' : 'bulb'] }[s.id];
  $('brkIcon').innerHTML = ART.icon(T_[2], 5); $('brkTitle').textContent = T_[0]; $('brkText').innerHTML = T_[1];
  $('brk').classList.toggle('night', !!(s.night || s.id === 'practiceNight'));
}

function calibrate() {  // natural drilling time = median of day-practice drilling times
  const d = log.filter(r => r.block === 'practice' && !r.night).map(r => r.drill_ms).sort((a, b) => a - b);
  if (!d.length) return; const m = d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2; naturalMs = Math.round(m);
  setLantern(m, 'practice', d.length);
}
const median = a => { a = a.slice().sort((x, y) => x - y); const k = a.length; return k % 2 ? a[(k - 1) / 2] : (a[k / 2 - 1] + a[k / 2]) / 2; };
function setLantern(m, basis, n) {
  dlMs = Math.round(Math.min(CFG.dlMax, Math.max(CFG.dlMin, CFG.dlFrac * m)) / 500) * 500;
  lanternBasis = basis; lanternBasisN = n; lanternBasisMs = Math.round(m);
}
function calibrateShift(part) {   // before a night shift: median drilling of the previous day shift (or all day shifts so far)
  let rows = log.filter(r => r.block === 'shift' + (part - 1) && !r.night), basis = 'prev_day_shift';
  if (rows.length < CFG.dlMinRounds) { rows = log.filter(r => r.block !== 'practice' && !r.night); basis = 'all_day_shifts'; }
  if (rows.length) setLantern(median(rows.map(r => r.drill_ms)), basis, rows.length);   // else keep the practice lantern
}

function startClock() {
  stopClock(); warned = []; $('shiftclock').classList.add('on');
  const tick = () => {
    const left = Math.max(0, shiftEnd - now()), s = Math.ceil(left / 1000);
    $('sClock').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    $('cbar').style.width = (left / CFG.shiftMs * 100) + '%';
    $('shiftclock').classList.toggle('warn', left <= CFG.shiftWarnMs[0]); $('shiftclock').classList.toggle('urgent', left <= CFG.shiftWarnMs[1]);
    CFG.shiftWarnMs.forEach(w => { if (left <= w && left > 0 && !warned.includes(w)) { warned.push(w); toast(w >= 60000 ? `${w / 60000} MINUTE LEFT!` : `${w / 1000} SECONDS LEFT!`); } });
    if (left === 0) $('sClock').textContent = '0:00';
  };
  tick(); clock = setInterval(tick, 250);
}
function stopClock() { clearInterval(clock); clock = null; $('sClock').textContent = '–'; $('shiftclock').classList.remove('on', 'warn', 'urgent'); }

// ---------- Round flow ----------
function newRound() {
  clearTimers();
  const s = plan[seg], night = s.kind === 'practice' ? s.nights[segRound] : s.night;
  let prob;
  if (s.kind === 'shift' && s.night && !replay.length) prob = makeProblem(nextGap(), 'X');   // night, replay used up: unmatched mine
  else if (s.kind === 'shift') {   // bank mine: night replays the previous day shift's mines; wraps with fresh looks after bankSize
    const mi = s.night ? replay.shift() : mineOrder[freshMine++ % CFG.bankSize];
    if (!s.night) dayMines.push(mi);
    const m = MINE_BANK[mi], c = mineSeen[m.id] || 0; mineSeen[m.id] = c + 1;
    const x = c < 2 ? mineXf[m.id][c] : { rot: Math.floor(Math.random() * 4), mir: Math.random() < .5, order: shuffle([0, 1, 2]) };
    prob = copyOf(m, x.rot, x.mir, x.order); prob.copy = c + 1;
  } else prob = makeProblem(nextGap(), s.kind === 'practice' ? 'practice' : 'demo');
  const paths = {};
  PATHS.forEach(n => { const q = prob.paths[n]; paths[n] = { ...q, shown: q.cells.map(() => false) }; });
  // T = everything recorded about the current round (turned into a CSV row by makeRow in data.js)
  T = { block: s.kind === 'shift' ? 'shift' + s.part : 'practice', night, prob, paths, clicks: [], leaders: [], t0: null, tDrillEnd: null, drillEnd: '',
    tChoice: null, chosen: null, confidence: null, pickTimedOut: false, revealing: null, away: [], awayStart: null, tShown: now(), dug: -1 };
  phase = 'ready'; buildBoard(); render(); setDark(1); status();
  setChoices(false); $('nextBtn').classList.add('hide'); $('doneBtn').classList.add('hide'); $('conf').classList.remove('on'); $('result').className = 'result';
  $('game').classList.toggle('night', night);
  const prac = s.kind === 'practice' ? `Practice ${segRound + 1} of ${s.nights.length}. ` : '';
  msg.innerHTML = prac + (night ? 'Night shift: your lantern is full. ' : 'Day shift: the lights are on. ') + 'Click your <b>camp</b> (START) to begin.';
}

function startDrill() {
  T.tReady = now(); T.t0 = T.tReady; T.doneReady = false; phase = 'drill'; $('doneBtn').classList.remove('hide'); render();
  later(() => { if (phase === 'drill' && !T.doneReady) { T.doneReady = true; render(); } }, DONE_DELAY_MS);
  msg.innerHTML = 'Click spots to <b>test-drill</b> them (each takes 1 second). Press <b>DONE</b> (or Space) when you\'re ready to pick.';
  if (T.night) {
    $('timer').classList.add('on'); const end = T.t0 + dlMs;
    const tick = () => {
      const f = Math.max(0, (end - now()) / dlMs); $('bar').style.width = (f * 100) + '%'; $('bar').style.background = f > .6 ? '#3fdc5a' : f > .4 ? '#d6e23a' : f > .2 ? '#ff9a2e' : '#ff4d4d'; setDark(f);
      if (phase === 'drill') { if (f > 0) raf = requestAnimationFrame(tick); else endDrill('lantern'); }
    }; tick();
  }
}

function drill(n, i) {
  const p = T.paths[n]; T.revealing = [n, i];
  T.clicks.push({ node: n + (i + 1), value: p.vals[i], t: Math.round(now() - T.t0) }); render(); drillFx(p.cells[i]);
  later(() => {
    if (phase !== 'drill' || !T.revealing) return;
    p.shown[i] = true; T.revealing = null; T.doneReady = true; T.leaders.push(leader()); render(); revealFx(p.cells[i], p.vals[i]);
  }, CFG.revealMs);
}

function endDrill(by) {
  if (phase !== 'drill') return;
  if (T.revealing) { T.clicks.pop(); T.revealing = null; }       // the lantern died mid-drill: that spot stays hidden
  T.tDrillEnd = now(); T.drillEnd = by; cancelAnimationFrame(raf); timers.forEach(clearTimeout); timers = [];
  $('timer').classList.remove('on'); $('doneBtn').classList.add('hide'); $('fx').innerHTML = '';
  if (T.night) setDark(by === 'lantern' ? 0 : Math.max(0.15, darkF));
  phase = 'pick'; render(); setChoices(true);
  const pm = pickMs();
  msg.innerHTML = (by === 'lantern' ? '<b>Your lantern ran out.</b> ' : '') + `Pick a tunnel with the <b>A</b> / <b>B</b> / <b>C</b> buttons (or keys) within <b>${pm / 1000}s</b>.`;
  $('pickbar').classList.add('on'); const end = T.tDrillEnd + pm;
  const tick = () => { const left = Math.max(0, end - now()); $('pbar').style.width = (left / pm * 100) + '%'; $('pickbar').classList.toggle('warn', left <= CFG.pickWarnMs); if (phase === 'pick' && left > 0) raf = requestAnimationFrame(tick); }; tick();
  later(() => { if (phase === 'pick') { T.pickTimedOut = true; finish(); } }, pm);
}

function choose(n) {
  if (phase !== 'pick') return;
  T.chosen = n; T.tChoice = now(); clearTimers(); setChoices(false); phase = 'conf'; render();
  $('conf').classList.add('on'); msg.textContent = '';
}

function rate(k) { if (phase !== 'conf') return; T.confidence = k; T.tConf = now(); $('conf').classList.remove('on'); finish(); }

function finish() {
  cameBack(); clearTimers(); setChoices(false); $('conf').classList.remove('on');
  const totals = Object.fromEntries(PATHS.map(n => [n, T.paths[n].vals.reduce((a, b) => a + b, 0)]));
  const best = PATHS.reduce((a, b) => totals[b] > totals[a] ? b : a), bestMean = PATHS.reduce((a, b) => T.paths[b].mean > T.paths[a].mean ? b : a);
  const lead = leader(), points = T.chosen ? totals[T.chosen] : 0, real = T.block !== 'practice';
  if (real) total += points;
  T.shiftLeft = shiftEnd && real ? Math.max(0, Math.round(shiftEnd - now())) : ''; roundNo++;
  const row = makeRow({ totals, best, bestMean, leader: lead, points });          // logged before any animation
  log.push(row); if (!demo) { saveRow(row); sendRow(row); }
  T.totals = totals; T.best = best; T.points = points;
  const newBest = bestRound !== null && points > bestRound && T.chosen; bestRound = bestRound === null ? points : Math.max(bestRound, points);
  dig(() => {
    phase = 'feedback'; render(); status(); showTotals();
    const fmt = v => (v > 0 ? '+' : '') + v;
    const win = T.chosen === best;
    $('result').className = 'result ' + (win ? 'ok' : 'bad');
    $('result').textContent = T.pickTimedOut ? 'TOO SLOW! 0 GOLD' : win ? 'RICHEST TUNNEL!' : 'NOT THE RICHEST';
    msg.innerHTML = T.pickTimedOut ? `Your crew went home. The richest tunnel was <b>${best} (${fmt(totals[best])})</b>.`
      : `Tunnel <b>${T.chosen}</b>: <b>${fmt(points)} gold</b>.` + (win ? '' : ` The richest was <b>${best} (${fmt(totals[best])})</b>.`);
    if (newBest) toast('★ NEW BEST ROUND ★');
    const over = T.block !== 'practice' && shiftEnd && now() >= shiftEnd;
    $('nextBtn').textContent = over ? 'SHIFT OVER ▶' : 'NEXT ROUND ▶';
    $('nextBtn').classList.remove('hide'); $('nextBtn').focus();
  });
}

// The crew digs the chosen tunnel: spots light up one by one and the gold counter ticks.
function dig(done) {
  phase = 'dig'; if (T.chosen) msg.innerHTML = `Your crew is digging tunnel <b>${T.chosen}</b>…`;
  const p = T.chosen && T.paths[T.chosen];
  if (!p || RM) { if (p) countGold(T.points); T.dug = 99; return done(); }
  let i = 0; T.dug = -1;
  const step = () => {
    T.dug = i; render(); cartFx(p.cells[i]);
    if (T.block !== 'practice') countGold(p.vals.slice(0, i + 1).reduce((a, b) => a + b, 0), true);
    if (++i < p.cells.length) later(step, CFG.digStepMs); else later(() => { $('fx').innerHTML = ''; T.dug = 99; done(); }, 350);
  };
  later(step, 120);
}

$('nextBtn').onclick = () => {
  const s = plan[seg]; segRound++;
  if (s.kind === 'practice') { if (!demo && s.nights[0] === false && segRound === s.nights.length) calibrate(); if (segRound < s.nights.length) return newRound(); if (demo) return exitDemo('Demo finished. Nothing was saved.'); }
  else if (s.kind === 'shift' && now() < shiftEnd) return newRound();
  seg++; runSegment();
};
$('brkBtn').onclick = () => { seg++; runSegment(); };

// ---------- Drawing ----------
const px = ([x, y]) => [(x + CFG.R) * S + S / 2, (y + CFG.R) * S + S / 2];
const revealedMean = p => { const v = p.vals.filter((_, i) => p.shown[i]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const leader = () => {  // tunnel with the highest average of the spots drilled so far
  const m = PATHS.map(n => revealedMean(T.paths[n])), ok = m.filter(v => v !== null); if (!ok.length) return 'none';
  const top = Math.max(...ok); return m.filter(v => v === top).length > 1 ? 'tie' : PATHS[m.indexOf(top)];
};

// Static layers, built once per round: dirt, darkness, tunnels+spots (#tun), effects (#fx).
// smooth fall-off from the lantern: 24 stops on a smoothstep curve (first stop = warm glow)
const DARK_STEPS = Array.from({ length: 24 }, (_, i) => { const t = i / 23, u = Math.min(1, Math.max(0, (t - .18) / .82)); return [+t.toFixed(3), u * u * (3 - 2 * u)]; });
let boardHalf = 300;   // half the visible board, in svg units (set per round)
function buildBoard() {
  const W = (2 * CFG.R + 1) * S, M = MARGIN, c = px([0, 0]);
  // zoom to fit this round's tunnels, camp always in the centre (bigger spots and numbers)
  const ext = Math.max(...PATHS.flatMap(n => T.paths[n].cells.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))));
  boardHalf = Math.max(5.3, ext + 1.4) * S;
  svg.setAttribute('viewBox', `${c[0] - boardHalf} ${c[1] - boardHalf} ${2 * boardHalf} ${2 * boardHalf}`);
  svg.innerHTML = `<defs><radialGradient id="lamp" gradientUnits="userSpaceOnUse" cx="${c[0]}" cy="${c[1]}" r="${W}">`
    + DARK_STEPS.map(([o], k) => `<stop id="ls${k}" offset="${o}" stop-color="${k < 1 ? '#ff9a2e' : '#000'}" stop-opacity="0"/>`).join('') + `</radialGradient></defs>`
    + `<rect x="${-M}" y="${-M}" width="${W + 2 * M}" height="${W + 2 * M}" fill="url(#dirt)" shape-rendering="crispEdges"/>`
    + `<rect id="dark" x="${-M}" y="${-M}" width="${W + 2 * M}" height="${W + 2 * M}" fill="url(#lamp)"/><g id="tun"></g><g id="fx"></g>`;
}

let darkF = 1;
function setDark(f) {   // f = lantern oil left (1 full, 0 empty). Only the rock darkens; tunnels and spots sit above it.
  darkF = f; const g = svg.querySelector('#lamp'); if (!g) return;
  // darkens early (not just at the very end) and the lit circle shrinks to a small pool around the camp
  const night = T && T.night, used = 1 - f, a = night ? .12 + .88 * Math.pow(used, .55) : 0;
  g.setAttribute('r', (boardHalf * (0.5 + 2.05 * Math.pow(f, .85))).toFixed(0));
  DARK_STEPS.forEach(([, lv], k) => {
    const st = svg.querySelector('#ls' + k); if (!st) return;
    const c = .45 * used, op = !night ? 0 : k === 0 ? .08 : a * (c + (1 - c) * lv);   // centre dims too; darkness only increases outwards (no rings)
    st.setAttribute('stop-opacity', op.toFixed(2));
  });
}

const SPRITE = 35;   // spot sprite size inside a 40-unit cell
// Board tiles (v4.2): images in task/img (undrilled mound, gold, rock, dynamite), same icons as the instructions.
const TILE = { hidden: 'task/img/tile_hidden.png', gold: 'task/img/tile_gold.png', rock: 'task/img/tile_rock.png', dyn: 'task/img/tile_dynamite.png' };
function spotSVG(x, y, v, state) {
  const img = (k, sz = SPRITE) => `<image href="${TILE[k]}" x="${x - sz / 2}" y="${y - sz / 2}" width="${sz}" height="${sz}" style="image-rendering:pixelated"/>`;
  if (state === 'hidden') return img('hidden') + `<text x="${x}" y="${y + 6}" text-anchor="middle" class="q">?</text>`;
  if (state === 'drilling') return img('hidden') + `<g class="spin" shape-rendering="crispEdges" fill="${COL.gold}">`
    + [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => `<rect x="${x + a * 17 - (a < 0 ? 0 : 7)}" y="${y + b * 17 - (b < 0 ? 0 : 3)}" width="7" height="3"/><rect x="${x + a * 17 - (a < 0 ? 0 : 3)}" y="${y + b * 17 - (b < 0 ? 0 : 7)}" width="3" height="7"/>`).join('') + `</g>`;
  const lab = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  if (v > 0) return img('gold', 38) + `<text x="${x}" y="${y + 6}" text-anchor="middle" class="val">${lab}</text>`;
  if (v < 0) return img('dyn', 40) + `<rect x="${x - 14}" y="${y - 7}" width="28" height="16" fill="#1a0f08" opacity=".85" shape-rendering="crispEdges"/><text x="${x}" y="${y + 6}" text-anchor="middle" class="val neg">${lab}</text>`;
  return img('rock', 34) + `<text x="${x}" y="${y + 6}" text-anchor="middle" class="val">0</text>`;
}
// preload the tiles so the first drill doesn't flash
Object.values(TILE).forEach(src => { const i = new Image(); i.src = src; });

const cellXY = ([x, y]) => [(x + CFG.R) * S, (y + CFG.R) * S];
function edgeRects(cell, inSet, col, t = 3) {   // pixel border on the sides of a tunnel cell that face rock
  const [x0, y0] = cellXY(cell); let h = '';
  [[0, -1, x0, y0, S, t], [0, 1, x0, y0 + S - t, S, t], [-1, 0, x0, y0, t, S], [1, 0, x0 + S - t, y0, t, S]].forEach(([dx, dy, x, y, w, hh]) => {
    if (!inSet(key([cell[0] + dx, cell[1] + dy]))) h += `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${col}"/>`;
  });
  return h;
}

function render(hover) {
  const tun = svg.querySelector('#tun'); if (!tun || !T) return;
  const st = px([0, 0]), fb = phase === 'feedback', digging = phase === 'dig', dark = T.night && phase === 'pick' && T.drillEnd === 'lantern';
  const sets = Object.fromEntries(PATHS.map(n => [n, new Set(T.paths[n].cells.map(key))])), any = k => k === '0,0' || PATHS.some(n => sets[n].has(k));
  let floor = '', edges = '', h = '';
  // carved tunnels: dark floor tiles, pixel border where they meet the rock
  floor += `<rect x="${cellXY([0, 0])[0]}" y="${cellXY([0, 0])[1]}" width="${S}" height="${S}" fill="url(#floor)"/>`;
  PATHS.forEach(n => {
    const p = T.paths[n], chosen = T.chosen === n, hi = hover === n || ((phase === 'conf' || digging) && chosen);
    const col = fb && chosen ? (n === T.best ? '#3fdc5a' : '#ff4d4d') : hi ? '#ffc83d' : dark ? '#6b4426' : '#a8693a';
    p.cells.forEach(c => { const [x0, y0] = cellXY(c); floor += `<rect data-p="${n}" x="${x0}" y="${y0}" width="${S}" height="${S}" fill="url(#floor)" style="cursor:default"/>`; edges += edgeRects(c, k => k === '0,0' || sets[n].has(k), col, hi || (fb && chosen) ? 4 : 3); });
  });
  edges += edgeRects([0, 0], any, '#a8693a');
  h += `<g shape-rendering="crispEdges">${floor}${edges}</g>`;
  PATHS.forEach(n => {
    const p = T.paths[n], mineDig = T.chosen === n && (digging || fb);
    p.cells.forEach((c, i) => {
      const [x, y] = px(c), drilling = T.revealing && T.revealing[0] === n && T.revealing[1] === i;
      const shown = p.shown[i] || fb || (mineDig && i <= T.dug);
      const state = drilling ? 'drilling' : shown ? 'shown' : 'hidden';
      const op = dark && !p.shown[i] ? .5 : fb && T.chosen && n !== T.chosen && !p.shown[i] ? .8 : 1;
      h += `<g data-p="${n}" data-i="${i}" opacity="${op}" style="cursor:${phase === 'drill' && !shown && !T.revealing ? 'pointer' : 'default'}" class="${(p.shown[i] && phase === 'drill' && !RM) || (mineDig && i === T.dug) ? 'flip' : ''}">${spotSVG(x, y, p.vals[i], state)}</g>`;
    });
    // tunnel letter in a pixel tag just past the last spot
    const a = p.cells[p.cells.length - 1], b = p.cells[p.cells.length - 2] || [0, 0], dx = a[0] - b[0], dy = a[1] - b[1], [ax, ay] = px(a), lx = ax + dx * 34, ly = ay + dy * 34;
    const best = fb && n === T.best;
    h += `<g data-p="${n}" shape-rendering="crispEdges" style="cursor:default"><rect x="${lx - 13}" y="${ly - 13}" width="26" height="26" fill="${best ? '#3fdc5a' : '#1a0f08'}"/><rect x="${lx - 10}" y="${ly - 10}" width="20" height="20" fill="none" stroke="${best ? '#1a0f08' : '#ffc83d'}" stroke-width="2"/></g>`
      + `<text x="${lx}" y="${ly + 6}" text-anchor="middle" class="lab${best ? ' dark' : ''}">${n}</text>`;
  });
  // camp: tent; START (gold, blinking) before drilling, DONE (green, blinking) once you may stop
  const start = phase === 'ready', live = start, [cx0, cy0] = cellXY([0, 0]);
  const fcol = '#ffc83d';
  h += `<g data-start="1" style="cursor:${live ? 'pointer' : 'default'}"><rect x="${cx0}" y="${cy0}" width="${S}" height="${S}" fill="transparent"/>`
    + `<use href="#tent" x="${st[0] - 16}" y="${st[1] - 9}" width="32" height="18"/>`
    + (live ? `<g class="${RM ? '' : 'pulse'}" shape-rendering="crispEdges"><rect x="${cx0 - 3}" y="${cy0 - 3}" width="${S + 6}" height="${S + 6}" fill="none" stroke="${fcol}" stroke-width="4"/></g>`
      + `<g shape-rendering="crispEdges"><rect x="${st[0] - 26}" y="${cy0 + S + 4}" width="52" height="16" fill="${fcol}"/></g><text x="${st[0]}" y="${cy0 + S + 16}" text-anchor="middle" class="tag" fill="#1a0f08" style="fill:#1a0f08">START</text>` : '')
    + `</g>`;
  tun.innerHTML = h;
  $('doneBtn').disabled = !(phase === 'drill' && T.doneReady && !T.revealing);
}

// --- Effects (in #fx, above everything) ---
function drillFx(c) {
  if (RM) return; const [x, y] = px(c), fx = svg.querySelector('#fx');
  let dust = ''; for (let k = 0; k < 8; k++) { const a = Math.random() * 6.28, d = 14 + Math.random() * 16, z = Math.random() < .5 ? 3 : 4; dust += `<rect x="${x}" y="${y + 6}" width="${z}" height="${z}" fill="${Math.random() < .5 ? '#c9a57a' : '#8a6a48'}" class="dust" style="--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d - 8).toFixed(0)}px;animation-delay:${k * 70}ms"/>`; }
  fx.innerHTML = `<g class="axe" style="transform-origin:${x + 6}px ${y + 2}px"><use href="#pick" x="${x + 1}" y="${y - 33}" width="32" height="32"/></g><g shape-rendering="crispEdges">${dust}</g>`;
}
function revealFx(c, v) {
  const fx = svg.querySelector('#fx'); fx.innerHTML = ''; if (RM || v <= 0) return; const [x, y] = px(c);
  let s = ''; for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28 + Math.random(), d = 19 + Math.random() * 6; s += `<use href="#spark" x="${(x + Math.cos(a) * d - 5).toFixed(0)}" y="${(y + Math.sin(a) * d - 5).toFixed(0)}" width="10" height="10" class="spk" style="animation-delay:${k * 50}ms"/>`; }
  fx.innerHTML = s; later(() => { if (phase === 'drill') fx.innerHTML = ''; }, 700);
}
function cartFx(c) {
  const [x, y] = px(c);
  svg.querySelector('#fx').innerHTML = `<use href="#cart" x="${x - 17}" y="${y - 38}" width="34" height="25.5"/>`;
}
function countGold(target, instant) {     // animated gold counter (real shifts only)
  if (T.block === 'practice') return;
  const from = shownGold, to = instant ? total - T.points + target : total, t0 = now(), dur = instant ? 140 : 500;
  const tick = () => { const f = Math.min(1, (now() - t0) / dur); shownGold = Math.round(from + (to - from) * f); $('sGold').textContent = shownGold; if (f < 1) requestAnimationFrame(tick); };
  tick(); $('sGold').classList.remove('bump'); void $('sGold').offsetWidth; $('sGold').classList.add('bump');
}
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }

function status() {
  const s = plan[seg];
  const ic = T.night ? ART.icon('lantern', 2) : ART.icon('bulb', 2);
  $('sShift').innerHTML = ic + '<span>' + (demo && !PRESENT ? 'DEMO' : s.kind === 'practice' ? (T.night ? 'PRACTICE<br>NIGHT' : 'PRACTICE<br>DAY') : (s.night ? `NIGHT SHIFT<br>${s.part} OF ${nShifts}` : `DAY SHIFT<br>${s.part} OF ${nShifts}`)) + '</span>';
  $('sRound').textContent = segRound + 1; $('sGold').textContent = shownGold = total;
}
function setChoices(on) { PATHS.forEach(n => { const b = $('ch' + n); b.disabled = !on; b.textContent = n; b.className = ''; }); $('choices').classList.toggle('live', on); }
function showTotals() {   // feedback: totals on the buttons. Yours solid green (richest) or red; richest-not-yours light green
  PATHS.forEach(n => {
    const b = $('ch' + n), v = T.totals[n], cls = n === T.chosen ? (n === T.best ? 'win' : 'lose') : n === T.best ? 'best' : 'other';
    b.textContent = `${n}  ${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`; b.className = 'res ' + cls;
  });
}

// ---------- Input ----------
svg.addEventListener('click', e => {
  if (e.target.closest('[data-start]')) { if (phase === 'ready') startDrill(); return; }
  const g = e.target.closest('g[data-i]'); if (!g || phase !== 'drill' || T.revealing) return;   // only spots can be drilled
  const n = g.dataset.p, i = +g.dataset.i; if (!T.paths[n].shown[i]) drill(n, i);
});
$('doneBtn').onclick = () => { if (phase === 'drill' && T.doneReady && !T.revealing) endDrill('done'); };
PATHS.forEach(n => {
  const b = $('ch' + n); b.onclick = () => choose(n);
  b.onmouseenter = () => { if (phase === 'pick') render(n); }; b.onmouseleave = () => { if (phase === 'pick') render(); };
});
$('confBtns').innerHTML = CFG.confScale.map(k => `<button data-k="${k}">${k}</button>`).join('');
$('confLo').textContent = CFG.confLabels[0]; $('confHi').textContent = CFG.confLabels[1];
$('confBtns').addEventListener('click', e => { const b = e.target.closest('button'); if (b) rate(+b.dataset.k); });
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && phase === 'drill') { e.preventDefault(); if (T.doneReady && !T.revealing) endDrill('done'); return; }
  if (phase === 'conf' && CFG.confScale.includes(+e.key)) rate(+e.key);
  else if (phase === 'pick' && PATHS.includes(e.key.toUpperCase())) choose(e.key.toUpperCase());
});

// Focus tracking: time spent away from the page during a decision
const goneAway = () => { if (T && ['drill', 'pick', 'conf'].includes(phase) && T.awayStart === null) T.awayStart = now(); };
const cameBack = () => { if (T && T.awayStart !== null) { T.away.push({ from: Math.round(T.awayStart - T.t0), to: Math.round(now() - T.t0), phase }); T.awayStart = null; } };
window.addEventListener('blur', goneAway); window.addEventListener('focus', cameBack);
document.addEventListener('visibilitychange', () => document.hidden ? goneAway() : cameBack());

// ---------- Start (with comprehension check), demo, end ----------
function start() {
  if (!quizOk()) return;                      // the quiz pop-up (intro.js) must be all correct
  if (PRESENT) return startPresent();
  compAttempts = 1 + quizWrong;
  const d = deviceInfo(); d.sessions++; saveDevice(d);
  demo = false; pid = d.code; deviceSession = d.sessions; sessionId = new Date().toISOString(); dlMs = CFG.dlDefault; naturalMs = ''; lanternBasis = 'default'; lanternBasisN = ''; lanternBasisMs = ''; total = 0; log = []; roundNo = 0; shiftEnd = null;
  $('introNote').textContent = ''; $('exitBtn').classList.add('hide'); plan = buildPlan(); seg = 0; runSegment();
}
function startDemo() {
  demo = true; pid = 'demo'; deviceSession = ''; sessionId = ''; dlMs = CFG.dlDefault; total = 0; log = []; roundNo = 0; shiftEnd = null;
  plan = [{ kind: 'practice', nights: [false, true, false].slice(0, CFG.demoRounds) }]; seg = 0;
  $('exitBtn').classList.remove('hide'); runSegment();
}
function exitDemo(note) {
  clearTimers(); stopClock(); phase = 'intro'; demo = false; T = null; log = [];
  $('exitBtn').classList.add('hide'); $('conf').classList.remove('on'); show(['intro']); $('introNote').textContent = note || '';
}
function startPresent() {   // presenter demo: one day shift, one night shift, then the leaderboard; nothing saved
  demo = true; pid = 'demo'; deviceSession = ''; sessionId = ''; dlMs = CFG.dlDefault; total = 0; log = []; roundNo = 0; shiftEnd = null;
  buildPlan();   // sets up the mine order used by shift rounds
  plan = [{ kind: 'break', id: 'shift', part: 1, night: false }, { kind: 'shift', part: 1, night: false },
    { kind: 'break', id: 'shift', part: 2, night: true }, { kind: 'shift', part: 2, night: true }, { kind: 'end' }];
  seg = 0; $('presBar').classList.remove('hide'); runSegment(); presLabel();
}
const PRES_NAMES = ['Day shift: intro', 'Day shift', 'Night shift: intro', 'Night shift', 'Leaderboard'];
function presLabel() { $('presStep').textContent = `${seg + 1}/${plan.length} · ${PRES_NAMES[seg] || ''}`; $('presPrev').disabled = seg === 0; $('presNext').disabled = seg >= plan.length - 1; }
function presGo(i) {
  if (!PRESENT || !plan.length || i < 0 || i >= plan.length) return;
  clearTimers(); stopClock(); $('conf').classList.remove('on'); $('toast').classList.remove('on');
  seg = i; if (plan[i].kind === 'shift' && plan[i].night) dayMines = dayMines.length ? dayMines : mineOrder.slice(0, 8);
  runSegment(); presLabel();
}
$('presPrev').onclick = () => presGo(seg - 1); $('presNext').onclick = () => presGo(seg + 1);
document.addEventListener('keydown', e => { if (!PRESENT || $('presBar').classList.contains('hide')) return; if (e.key === 'PageDown') { e.preventDefault(); presGo(seg + 1); } else if (e.key === 'PageUp') { e.preventDefault(); presGo(seg - 1); } });

async function end(preview = PRESENT) {
  clearTimers(); stopClock(); phase = 'end'; show(['end']);
  $('endGold').textContent = total; $('endCode').textContent = pid; showSummary();
  $('endCode').parentElement.classList.toggle('hide', PRESENT);
  if (preview) {   // ?endtest: load the real leaderboard, save nothing
    $('sendNote').textContent = PRESENT ? '' : 'TEST VIEW: nothing is saved. This only checks that the high scores load from the sheet.';
    $('boardBody').innerHTML = '<tr><td colspan="3">Loading the leaderboard…</td></tr>';
    const top = await fetchTop(); $('nameRow').classList.add('hide');
    renderBoard(top, { player: 'TEST', session: 'test', gold: total, name: PRESENT ? 'YOU' : 'TEST VIEW', counts: true });
    if (!top) $('boardNote').textContent = CFG.submitUrl ? 'Could not load the leaderboard from the sheet.' : 'No sheet URL set.';
    else $('boardNote').textContent = PRESENT ? '' : `Leaderboard loaded from the sheet ✓ (${top.length} saved game${top.length === 1 ? '' : 's'}). "TEST VIEW" is only shown here, not saved.`;
    return;
  }
  // leaderboard: the first FINISHED game on this device counts (an accidental refresh doesn't lock someone out)
  const d = deviceInfo(), firstFinished = !(d.finished > 0); d.finished = (d.finished || 0) + 1; saveDevice(d);
  const me = { player: pid, session: sessionId, gold: total, name: '', counts: firstFinished };
  sendSummary({ player: pid, session: sessionId, device_session: deviceSession, first_session: me.counts, gold: total, rounds: log.filter(r => r.block !== 'practice').length, version: CFG.version, name: '' });
  $('boardBody').innerHTML = '<tr><td colspan="3">Loading the leaderboard…</td></tr>';
  let top = await fetchTop(); renderBoard(top, me);
  $('nameRow').classList.toggle('hide', !me.counts);
  $('nameBtn').onclick = async () => {
    const nm = $('nameIn').value.trim().slice(0, 12).toUpperCase(); if (!nm) return;
    me.name = nm; sendSummary({ player: pid, session: sessionId, device_session: deviceSession, first_session: true, gold: total, name: nm, version: CFG.version });
    renderBoard(top, me); $('nameNote').textContent = 'You\'re on the board as "' + nm + '".';
  };
}

// Warn before refreshing / closing mid-game (finished rounds are already saved; this prevents accidental exits)
window.addEventListener('beforeunload', e => { if (!demo && !['intro', 'end'].includes(phase)) { e.preventDefault(); e.returnValue = ''; } });

$('startBtn').onclick = start; $('exitBtn').onclick = () => exitDemo('Demo exited. Nothing was saved.');
$('verNote').textContent = 'Game version ' + CFG.version;
if (QS.has('endtest')) { demo = true; pid = 'TEST'; total = 123; log = []; end(true); }
