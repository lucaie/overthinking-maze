// ============================================================
// GAME: session plan, round flow, drawing, animations and input.
// Session: intro + check -> practice (day, then night) -> shift 1 -> shift 2 (day/night, random order) -> end.
// Round phases: ready -> drill -> pick -> conf -> dig -> feedback
//   drill: test-drill spots (1 s each). Click camp again ("done") to stop. Night: also ends when the lantern dies.
//   pick:  CFG.pickMs to choose a tunnel (same in both shifts); no pick = 0 gold.
// Loaded last (after config.js, maze.js, data.js).
// ============================================================
const S = 40, MARGIN = 44, svg = $('svg'), msg = $('msg');
const DONE_DELAY_MS = 1000;   // camp turns into "done" after the first drill or this long (no double-click skips)
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COL = { rock: '#6f5b49', rockEdge: '#9a8268', gold: '#f2c14e', zero: '#8d8478', hard: '#7d4a3a', tunnel: '#22170f', tunnelEdge: '#5a4330', ink: '#1b130d' };

// --- Session state ---
let pid = '', sessionId = '', deviceSession = '', demo = false, plan = [], seg = 0, segRound = 0, roundNo = 0, compAttempts = 0;
let dlMs = CFG.dlDefault, naturalMs = '', T = null, total = 0, log = [], phase = 'intro', timers = [], raf = null, gapQueue = [];
let shiftEnd = null, clock = null, shownGold = 0, bestRound = null, myName = '';

const nextGap = () => { if (!gapQueue.length) gapQueue = shuffle(Object.keys(CFG.gaps)); return gapQueue.pop(); };  // balanced in pairs
const now = () => performance.now();
const later = (f, ms) => timers.push(setTimeout(f, ms));
function clearTimers() { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); $('timer').classList.remove('on'); $('pickbar').classList.remove('on'); }
function show(ids) { ['intro', 'brk', 'game', 'end'].forEach(s => $(s).classList.toggle('hide', !ids.includes(s))); }

// ---------- Session plan ----------
function buildPlan() {
  const order = shuffle([false, true]);
  return [
    { kind: 'break', id: 'practiceDay' }, { kind: 'practice', nights: Array(CFG.practiceDay).fill(false) },
    { kind: 'break', id: 'practiceNight' }, { kind: 'practice', nights: Array(CFG.practiceNight).fill(true) },
    { kind: 'break', id: 'shift', part: 1, night: order[0] }, { kind: 'shift', part: 1, night: order[0] },
    { kind: 'break', id: 'shift', part: 2, night: order[1] }, { kind: 'shift', part: 2, night: order[1] },
    { kind: 'end' }];
}

function runSegment() {
  const s = plan[seg]; segRound = 0; gapQueue = []; bestRound = null;
  if (s.kind === 'practice') { show(['game']); newRound(); }
  else if (s.kind === 'break') showBreak(s);
  else if (s.kind === 'shift') { shiftEnd = now() + CFG.shiftMs; startClock(); show(['game']); newRound(); }
  else end();
}

function showBreak(s) {
  clearTimers(); stopClock(); phase = 'break'; show(['brk']);
  const mins = CFG.shiftMs % 60000 ? `${Math.round(CFG.shiftMs / 1000)} seconds` : `${CFG.shiftMs / 60000} minutes`, lamp = `${dlMs / 1000} seconds`;
  const day = 'The mine\'s <b>electric lights are on</b>. Drill as many spots as you like, then press <b>Done drilling</b>.';
  const night = `The <b>power is out</b>. Your lantern has oil for about <b>${lamp}</b> of drilling per round. As it burns down the mine gets darker, and when it runs out you can't drill anymore.`;
  const pick = ` Then you have <b>${CFG.pickMs / 1000} seconds</b> to pick a tunnel.`;
  const T_ = { practiceDay: ['Practice: day shift', `${CFG.practiceDay} practice rounds. ${day}${pick}`, '☀︎'],
    practiceNight: ['Practice: night shift', `${CFG.practiceNight} practice rounds. ${night}${pick}`, '🏮'],
    shift: [`Shift ${s.part} of 2: ${s.night ? 'night' : 'day'} shift`, `You have <b>${mins}</b>. Mine as many rounds as you like and collect as much gold as you can. ${s.night ? night : day}${pick}`, s.night ? '🏮' : '💡'] }[s.id];
  $('brkIcon').textContent = T_[2]; $('brkTitle').textContent = T_[0]; $('brkText').innerHTML = T_[1];
  $('brk').classList.toggle('night', !!(s.night || s.id === 'practiceNight'));
}

function calibrate() {  // natural drilling time = median of day-practice drilling times
  const d = log.filter(r => r.block === 'practice' && !r.night).map(r => r.drill_ms).sort((a, b) => a - b);
  if (!d.length) return; const m = d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2; naturalMs = Math.round(m);
  dlMs = Math.round(Math.min(CFG.dlMax, Math.max(CFG.dlMin, CFG.dlFrac * m)) / 500) * 500;
}

function startClock() { stopClock(); const tick = () => { const s = Math.ceil(Math.max(0, shiftEnd - now()) / 1000); $('sClock').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }; tick(); clock = setInterval(tick, 250); }
function stopClock() { clearInterval(clock); clock = null; $('sClock').textContent = '–'; }

// ---------- Round flow ----------
function newRound() {
  clearTimers();
  const s = plan[seg], night = s.kind === 'practice' ? s.nights[segRound] : s.night;
  const prob = makeProblem(nextGap()), paths = {};
  PATHS.forEach(n => { const q = prob.paths[n]; paths[n] = { ...q, shown: q.cells.map(() => false) }; });
  // T = everything recorded about the current round (turned into a CSV row by makeRow in data.js)
  T = { block: s.kind === 'shift' ? 'shift' + s.part : 'practice', night, prob, paths, clicks: [], leaders: [], t0: null, tDrillEnd: null, drillEnd: '',
    tChoice: null, chosen: null, confidence: null, pickTimedOut: false, revealing: null, away: [], awayStart: null, tShown: now(), dug: -1 };
  phase = 'ready'; buildBoard(); render(); setDark(1); status();
  setChoices(false); $('nextBtn').classList.add('hide'); $('conf').classList.remove('on'); $('result').className = 'result';
  $('game').classList.toggle('night', night);
  const prac = s.kind === 'practice' ? `Practice ${segRound + 1} of ${s.nights.length}. ` : '';
  msg.innerHTML = prac + (night ? '🏮 Night shift: your lantern is full. ' : '💡 Day shift: the lights are on. ') + 'Click your <b>camp</b> to start.';
}

function startDrill() {
  T.tReady = now(); T.t0 = T.tReady; T.doneReady = false; phase = 'drill'; render();
  later(() => { if (phase === 'drill' && !T.doneReady) { T.doneReady = true; render(); } }, DONE_DELAY_MS);
  msg.innerHTML = 'Click spots to <b>test-drill</b> them (each takes a moment). Click your camp (<b>done</b>) when you\'re ready to pick.';
  if (T.night) {
    $('timer').classList.add('on'); const end = T.t0 + dlMs;
    const tick = () => {
      const f = Math.max(0, (end - now()) / dlMs); $('bar').style.width = (f * 100) + '%'; $('bar').style.background = `hsl(${Math.round(120 * f)} 75% 48%)`; setDark(f);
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
  $('timer').classList.remove('on'); $('fx').innerHTML = '';
  if (T.night) setDark(by === 'lantern' ? 0 : Math.max(0.15, darkF));
  phase = 'pick'; render(); setChoices(true);
  msg.innerHTML = (by === 'lantern' ? '<b>Your lantern ran out.</b> ' : '') + `Pick a tunnel: <b>A</b>, <b>B</b> or <b>C</b> (${CFG.pickMs / 1000} s).`;
  $('pickbar').classList.add('on'); const end = T.tDrillEnd + CFG.pickMs;
  const tick = () => { const left = Math.max(0, end - now()); $('pbar').style.width = (left / CFG.pickMs * 100) + '%'; $('pickbar').classList.toggle('warn', left <= CFG.pickWarnMs); if (phase === 'pick' && left > 0) raf = requestAnimationFrame(tick); }; tick();
  later(() => { if (phase === 'pick') { T.pickTimedOut = true; finish(); } }, CFG.pickMs);
}

function choose(n) {
  if (phase !== 'pick') return;
  T.chosen = n; T.tChoice = now(); clearTimers(); setChoices(false); phase = 'conf'; render();
  $('conf').classList.add('on'); msg.textContent = 'How sure are you that you picked the best tunnel?';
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
    $('result').textContent = T.pickTimedOut ? '⏳ Too slow: 0 gold' : win ? '✓ Richest tunnel!' : '✗ Not the richest';
    msg.innerHTML = T.pickTimedOut ? `Your crew went home. The richest tunnel was <b>${best}</b> (${fmt(totals[best])}).`
      : `Tunnel <b>${T.chosen}</b>: <b>${fmt(points)} gold</b>.` + (win ? '' : ` The richest was <b>${best}</b> (${fmt(totals[best])}).`);
    if (newBest) toast('⛏ New best round this shift!');
    $('nextBtn').classList.remove('hide'); $('nextBtn').focus();
  });
}

// The crew digs the chosen tunnel: spots light up one by one and the gold counter ticks.
function dig(done) {
  phase = 'dig'; if (T.chosen) msg.innerHTML = `⛏ Your crew is digging tunnel <b>${T.chosen}</b>…`;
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

// Static layers, built once per round: rock, specks, darkness, tunnels+spots (#tun), effects (#fx).
function buildBoard() {
  const W = (2 * CFG.R + 1) * S, M = MARGIN, c = px([0, 0]);
  svg.setAttribute('viewBox', `${-M} ${-M} ${W + 2 * M} ${W + 2 * M}`);
  let specks = '';
  for (let k = 0; k < 160; k++) specks += `<circle cx="${(Math.random() * (W + 2 * M) - M).toFixed(0)}" cy="${(Math.random() * (W + 2 * M) - M).toFixed(0)}" r="${(1 + Math.random() * 3).toFixed(1)}" fill="${Math.random() < .5 ? '#3d2c1f' : '#57412f'}" opacity=".7"/>`;
  svg.innerHTML = `<defs><radialGradient id="lamp" gradientUnits="userSpaceOnUse" cx="${c[0]}" cy="${c[1]}" r="${W}"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop id="lampEdge" offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>`
    + `<rect x="${-M}" y="${-M}" width="${W + 2 * M}" height="${W + 2 * M}" rx="14" class="rockbg"/><g>${specks}</g>`
    + `<rect id="dark" x="${-M}" y="${-M}" width="${W + 2 * M}" height="${W + 2 * M}" rx="14" fill="url(#lamp)"/><g id="tun"></g><g id="fx"></g>`;
}

let darkF = 1;
function setDark(f) {   // f = lantern oil left (1 full, 0 empty). Only the rock darkens; tunnels and spots sit above it.
  darkF = f; const g = svg.querySelector('#lamp'), e = svg.querySelector('#lampEdge'); if (!g) return;
  const W = (2 * CFG.R + 1) * S;
  g.setAttribute('r', (W * (0.35 + 0.75 * f)).toFixed(0)); e.setAttribute('stop-opacity', T && T.night ? (0.88 * (1 - f) + 0.1).toFixed(2) : '0');
}

function spotSVG(x, y, v, state) {
  if (state === 'hidden') return `<circle cx="${x}" cy="${y}" r="14" fill="${COL.rock}" stroke="${COL.rockEdge}" stroke-width="2"/><text x="${x}" y="${y + 5}" text-anchor="middle" class="q">?</text>`;
  if (state === 'drilling') return `<circle cx="${x}" cy="${y}" r="14" fill="${COL.rock}" stroke="${COL.gold}" stroke-width="2.5" stroke-dasharray="6 5" class="${RM ? '' : 'spin'}"/>`;
  const lab = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  if (v > 0) return `<path d="M${x - 14} ${y + 3} L${x - 8} ${y - 11} L${x + 4} ${y - 14} L${x + 14} ${y - 4} L${x + 11} ${y + 10} L${x - 4} ${y + 13} Z" fill="${COL.gold}" stroke="#fff3c4" stroke-width="1.5"/><text x="${x}" y="${y + 5}" text-anchor="middle" class="val">${lab}</text>`;
  if (v < 0) return `<circle cx="${x}" cy="${y}" r="14.5" fill="${COL.hard}" stroke="#c07a5e" stroke-width="1.5"/><text x="${x}" y="${y + 5}" text-anchor="middle" class="val light">${lab}</text><rect x="${x + 8}" y="${y - 17}" width="5" height="9" rx="1.5" fill="#e0603a"/><path d="M${x + 10.5} ${y - 17} q2 -4 4 -3" stroke="#f2c14e" stroke-width="1.3" fill="none"/>`;
  return `<circle cx="${x}" cy="${y}" r="14" fill="${COL.zero}" stroke="#b3aa9e" stroke-width="1.5"/><text x="${x}" y="${y + 5}" text-anchor="middle" class="val">0</text>`;
}

function render(hover) {
  const tun = svg.querySelector('#tun'); if (!tun || !T) return;
  const st = px([0, 0]), fb = phase === 'feedback', digging = phase === 'dig', dark = T.night && phase === 'pick' && T.drillEnd === 'lantern';
  let h = '';
  PATHS.forEach(n => {
    const p = T.paths[n], pts = [st, ...p.cells.map(px)].map(q => q.join(',')).join(' ');
    const hi = hover === n || ((phase === 'conf' || digging || fb) && T.chosen === n);
    const hiCol = fb && T.chosen === n ? (n === T.best ? '#3fbf6a' : '#e0603a') : COL.gold;
    h += `<polyline points="${pts}" fill="none" stroke="${hi ? hiCol : COL.tunnelEdge}" stroke-width="${hi ? 32 : 30}" stroke-linecap="round" stroke-linejoin="round" opacity="${hi ? .9 : 1}"/>`
      + `<polyline points="${pts}" fill="none" stroke="${COL.tunnel}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>`;
  });
  PATHS.forEach(n => {
    const p = T.paths[n], mineDig = T.chosen === n && (digging || fb);
    p.cells.forEach((c, i) => {
      const [x, y] = px(c), drilling = T.revealing && T.revealing[0] === n && T.revealing[1] === i;
      const shown = p.shown[i] || fb || (mineDig && i <= T.dug);
      const state = drilling ? 'drilling' : shown ? 'shown' : 'hidden';
      const op = dark && !p.shown[i] ? .55 : fb && T.chosen && n !== T.chosen && !p.shown[i] ? .75 : 1;
      h += `<g data-p="${n}" data-i="${i}" opacity="${op}" style="cursor:${phase === 'drill' && !shown && !T.revealing ? 'pointer' : 'default'}" class="${(p.shown[i] && phase === 'drill' && !RM) || (mineDig && i === T.dug) ? 'flip' : ''}">${spotSVG(x, y, p.vals[i], state)}</g>`;
    });
    // tunnel label just past the last spot (with the total after the dig)
    const a = p.cells[p.cells.length - 1], b = p.cells[p.cells.length - 2] || [0, 0], dx = a[0] - b[0], dy = a[1] - b[1];
    const lab = n, w = 28, off = 35, [ax, ay] = px(a), lx = ax + dx * off, ly = ay + dy * off;    // totals go on the A/B/C buttons
    const best = fb && n === T.best;
    h += `<rect x="${lx - w / 2}" y="${ly - 14}" width="${w}" height="28" rx="14" fill="${best ? '#3fbf6a' : '#2a1d14'}" stroke="${best ? '#8ff0ad' : '#cdb89c'}" stroke-width="1.5"/><text x="${lx}" y="${ly + 5}" text-anchor="middle" class="lab${best ? ' dark' : ''}">${lab}</text>`;
  });
  // camp
  const start = phase === 'ready', done = phase === 'drill' && T.doneReady && !T.revealing, live = start || done;
  const fill = start ? COL.gold : done ? '#3fbf6a' : '#3b2a1d', edge = start ? '#fff3c4' : done ? '#8ff0ad' : COL.tunnelEdge;
  h += `<g data-start="1" class="${live && !RM ? 'pulse' : ''}" style="cursor:${live ? 'pointer' : 'default'}"><circle cx="${st[0]}" cy="${st[1]}" r="21" fill="${fill}" stroke="${edge}" stroke-width="2"/>`
    + `<path d="M${st[0] - 11} ${st[1] + 8} L${st[0]} ${st[1] - 11} L${st[0] + 11} ${st[1] + 8} Z" fill="${live ? COL.ink : '#cdb89c'}"/><path d="M${st[0] - 3} ${st[1] + 8} L${st[0]} ${st[1] + 1} L${st[0] + 3} ${st[1] + 8} Z" fill="${fill}"/></g>`
    + (live ? `<rect x="${st[0] - 26}" y="${st[1] + 25}" width="52" height="20" rx="10" fill="#1b130dcc"/><text x="${st[0]}" y="${st[1] + 39}" text-anchor="middle" class="lab">${start ? 'start' : 'done'}</text>` : '');
  tun.innerHTML = h;
}

// --- Effects (in #fx, above everything) ---
function drillFx(c) {
  if (RM) return; const [x, y] = px(c), fx = svg.querySelector('#fx');
  let dust = ''; for (let k = 0; k < 7; k++) { const a = Math.random() * 6.28, d = 14 + Math.random() * 14; dust += `<circle cx="${x}" cy="${y + 6}" r="${(1.5 + Math.random() * 2).toFixed(1)}" fill="#c9b08f" class="dust" style="--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d - 6).toFixed(0)}px;animation-delay:${(k * 90)}ms"/>`; }
  fx.innerHTML = `<g class="axe" style="transform-origin:${x + 4}px ${y - 2}px"><line x1="${x + 4}" y1="${y - 2}" x2="${x + 22}" y2="${y - 24}" stroke="#a7774a" stroke-width="4" stroke-linecap="round"/><path d="M${x + 13} ${y - 33} Q${x + 24} ${y - 30} ${x + 31} ${y - 17}" stroke="#d9d4cc" stroke-width="5" fill="none" stroke-linecap="round"/></g>${dust}`;
}
function revealFx(c, v) {
  const fx = svg.querySelector('#fx'); fx.innerHTML = ''; if (RM || v <= 0) return; const [x, y] = px(c);
  let s = ''; for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28 + Math.random(), d = 20 + Math.random() * 6; s += `<path d="M0 -5 L1.4 -1.4 L5 0 L1.4 1.4 L0 5 L-1.4 1.4 L-5 0 L-1.4 -1.4 Z" fill="#fff3c4" class="spark" style="--x:${(x + Math.cos(a) * d).toFixed(0)}px;--y:${(y + Math.sin(a) * d).toFixed(0)}px;animation-delay:${k * 40}ms"/>`; }
  fx.innerHTML = s; later(() => { if (phase === 'drill') fx.innerHTML = ''; }, 700);
}
function cartFx(c) {
  const [x, y] = px(c);
  svg.querySelector('#fx').innerHTML = `<g transform="translate(${x} ${y - 22})"><rect x="-11" y="-7" width="22" height="11" rx="2" fill="#8a5a33" stroke="#f2c14e" stroke-width="1.5"/><circle cx="-6" cy="6" r="3" fill="#2a1d14" stroke="#cdb89c"/><circle cx="6" cy="6" r="3" fill="#2a1d14" stroke="#cdb89c"/></g>`;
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
  $('sShift').textContent = demo ? 'Demo' : s.kind === 'practice' ? (T.night ? '🏮 Practice (night)' : '☀︎ Practice (day)') : (s.night ? `🏮 Night shift (${s.part}/2)` : `💡 Day shift (${s.part}/2)`);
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
  if (e.target.closest('[data-start]')) {
    if (phase === 'ready') return startDrill();
    if (phase === 'drill' && T.doneReady && !T.revealing) return endDrill('done');
    return;
  }
  const g = e.target.closest('g[data-p]'); if (!g || phase !== 'drill' || T.revealing) return;
  const n = g.dataset.p, i = +g.dataset.i; if (!T.paths[n].shown[i]) drill(n, i);
});
PATHS.forEach(n => {
  const b = $('ch' + n); b.onclick = () => choose(n);
  b.onmouseenter = () => { if (phase === 'pick') render(n); }; b.onmouseleave = () => { if (phase === 'pick') render(); };
});
$('confBtns').innerHTML = CFG.confScale.map(k => `<button data-k="${k}">${k}</button>`).join('');
$('confLo').textContent = CFG.confLabels[0]; $('confHi').textContent = CFG.confLabels[1];
$('confBtns').addEventListener('click', e => { const b = e.target.closest('button'); if (b) rate(+b.dataset.k); });
document.addEventListener('keydown', e => {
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
  const q1 = document.querySelector('input[name=q1]:checked'), q2 = document.querySelector('input[name=q2]:checked');
  if (!q1 || !q2) { $('introNote').textContent = 'Please answer both questions first.'; return; }
  compAttempts++;
  if (q1.value !== 'sum' || q2.value !== 'time') { $('introNote').textContent = 'Not quite. Read the rules above again and try once more.'; return; }
  const d = deviceInfo(); d.sessions++; saveDevice(d);
  demo = false; pid = d.code; deviceSession = d.sessions; sessionId = new Date().toISOString(); dlMs = CFG.dlDefault; naturalMs = ''; total = 0; log = []; roundNo = 0; shiftEnd = null;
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
async function end() {
  clearTimers(); stopClock(); phase = 'end'; show(['end']);
  $('endGold').textContent = total; $('endCode').textContent = pid; showSummary();
  const me = { player: pid, session: sessionId, gold: total, name: '', counts: deviceSession === 1 };
  sendSummary({ player: pid, session: sessionId, device_session: deviceSession, first_session: me.counts, gold: total, rounds: log.filter(r => r.block !== 'practice').length, version: CFG.version, name: '' });
  $('boardBody').innerHTML = '<tr><td colspan="3">Loading the leaderboard…</td></tr>';
  let top = await fetchTop(); renderBoard(top, me);
  $('nameRow').classList.toggle('hide', !me.counts);
  $('nameBtn').onclick = async () => {
    const nm = $('nameIn').value.trim().slice(0, 20); if (!nm) return;
    me.name = nm; sendSummary({ player: pid, session: sessionId, device_session: deviceSession, first_session: true, gold: total, name: nm, version: CFG.version });
    renderBoard(top, me); $('nameNote').textContent = 'You\'re on the board as "' + nm + '".';
  };
}

$('startBtn').onclick = start; $('demoBtn').onclick = startDemo; $('exitBtn').onclick = () => exitDemo('Demo exited. Nothing was saved.');
$('verNote').textContent = 'Game version ' + CFG.version;
