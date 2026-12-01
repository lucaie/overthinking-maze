// ============================================================
// GAME: session plan, round flow, drawing and input.
// Session: practice -> break -> part 1 (6 min) -> break -> part 2 (6 min) -> end.
//          One part has a decision deadline; the order is random.
// Round phases: ready -> plan (reveal stops, choose A/B/C) -> conf -> feedback
// Loaded last (after config.js, maze.js, data.js).
// ============================================================
const S = 40, svg = $('svg'), msg = $('msg');

// --- Session state ---
let pid = '', sessionId = '', demo = false, plan = [], seg = 0, segRound = 0, roundNo = 0, blockEnd = null, clock = null;
let dlMs = CFG.dlDefault, naturalMs = '', T = null, total = 0, log = [], phase = 'intro', timers = [], raf = null, gapQueue = [];

const nextGap = () => { if (!gapQueue.length) gapQueue = shuffle(Object.keys(CFG.gaps)); return gapQueue.pop(); };  // balanced in pairs
const now = () => performance.now();
function clearTimers() { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); $('timer').style.visibility = 'hidden'; }
function show(id) { ['intro', 'game', 'brk', 'end', 'saved'].forEach(s => $(s).classList.toggle('hide', !id.includes(s))); }

// ---------- Session plan ----------
function buildPlan() {
  const practice = [...Array(CFG.practiceFree).fill(false), ...Array(CFG.practiceTimed).fill(true)];
  const order = shuffle([false, true]);
  return [{ kind: 'practice', rounds: practice },
    { kind: 'break', part: 1, deadline: order[0] }, { kind: 'block', part: 1, deadline: order[0] },
    { kind: 'break', part: 2, deadline: order[1] }, { kind: 'block', part: 2, deadline: order[1] }, { kind: 'end' }];
}

function runSegment() {
  const s = plan[seg]; segRound = 0; gapQueue = [];
  if (s.kind === 'practice' || s.kind === 'demo') { show(['game']); newRound(); }
  else if (s.kind === 'break') showBreak(s);
  else if (s.kind === 'block') { blockEnd = now() + CFG.blockMs; startClock(); show(['game']); newRound(); }
  else end();
}

function showBreak(s) {
  clearTimers(); stopClock(); phase = 'break'; show(['brk']);
  const secs = Math.round(CFG.blockMs / 1000), dur = secs % 60 ? `${secs} seconds` : `${secs / 60} minutes`;
  $('brkTitle').textContent = s.part === 1 ? 'Practice done. Part 1 of 2' : 'Part 2 of 2';
  $('brkText').innerHTML = `You have <b>${dur}</b>. Play as many rounds as you like and collect as many points as you can. `
    + (s.deadline ? `In this part, each decision has a <b>time limit of ${dlMs / 1000} seconds</b>, from clicking start until you pick a path. If time runs out first, the round scores 0.`
      : 'In this part there is <b>no time limit</b> per decision.');
}

function calibrate() {  // natural decision time = median of untimed practice decisions
  const d = log.filter(r => r.block === 'practice' && !r.deadline && r.decision_ms !== '').map(r => r.decision_ms).sort((a, b) => a - b);
  if (!d.length) return; const m = d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2; naturalMs = Math.round(m);
  dlMs = Math.round(Math.min(CFG.dlMax, Math.max(CFG.dlMin, CFG.dlFrac * m)) / 500) * 500;
}

// Block clock (time left in this part)
function startClock() { stopClock(); const tick = () => { const left = Math.max(0, blockEnd - now()), s = Math.ceil(left / 1000); $('sClock').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }; tick(); clock = setInterval(tick, 250); }
function stopClock() { clearInterval(clock); clock = null; $('sClock').textContent = '–'; }

// ---------- Round flow ----------
function newRound() {
  clearTimers();
  const s = plan[seg], deadline = s.kind === 'practice' || s.kind === 'demo' ? s.rounds[segRound] : s.deadline;
  const prob = makeProblem(nextGap()), paths = {};
  PATHS.forEach(n => { const q = prob.paths[n]; paths[n] = { ...q, shown: q.cells.map(() => false) }; });
  // T = everything recorded about the current round (turned into a CSV row by makeRow in data.js)
  T = { block: s.kind === 'block' ? 'part' + s.part : 'practice', part: s.part || '', deadline, prob, paths, clicks: [], leaders: [],
    t0: null, tChoice: null, chosen: null, confidence: null, timedOut: false, revealing: null, away: [], awayStart: null, tShown: now() };
  phase = 'ready'; render(); status(); setChoices(false);
  $('nextBtn').classList.add('hide'); $('conf').classList.remove('on');
  const prac = s.kind === 'practice' ? `Practice ${segRound + 1} of ${s.rounds.length}. ` : '';
  msg.innerHTML = prac + (deadline ? `<b>Time limit: ${dlMs / 1000} s</b> to look and pick. ` : '') + 'Click the start square to begin.';
}

function startRound() {
  T.tReady = now(); T.t0 = T.tReady; phase = 'plan'; render(); setChoices(true);
  msg.innerHTML = 'Click stops to reveal their points (each takes a moment). Pick a path with the <b>A / B / C</b> buttons when you\'re ready.';
  if (T.deadline) {
    $('timer').style.visibility = 'visible'; const end = T.t0 + dlMs;
    const tick = () => { const f = Math.max(0, (end - now()) / dlMs); $('bar').style.width = (f * 100) + '%'; if (f > 0 && phase === 'plan') raf = requestAnimationFrame(tick); }; tick();
    timers.push(setTimeout(() => { if (phase === 'plan') { T.timedOut = true; finish(); } }, dlMs));
  }
}

function reveal(n, i) {
  const p = T.paths[n]; T.revealing = [n, i];
  T.clicks.push({ node: n + (i + 1), value: p.vals[i], t: Math.round(now() - T.t0) }); render();
  timers.push(setTimeout(() => {
    if (phase !== 'plan') return;
    p.shown[i] = true; T.revealing = null; T.leaders.push(leader()); render();
  }, CFG.revealMs));
}

function choose(n) {
  if (phase !== 'plan' || T.revealing) return;
  T.chosen = n; T.tChoice = now(); clearTimers(); setChoices(false); phase = 'conf'; render();
  $('conf').classList.add('on'); msg.textContent = 'How sure are you that you picked the best path?';
}

function rate(k) { if (phase !== 'conf') return; T.confidence = k; T.tConf = now(); $('conf').classList.remove('on'); finish(); }

function finish() {
  cameBack(); clearTimers(); setChoices(false); $('conf').classList.remove('on');
  const totals = Object.fromEntries(PATHS.map(n => [n, T.paths[n].vals.reduce((a, b) => a + b, 0)]));
  const best = PATHS.reduce((a, b) => totals[b] > totals[a] ? b : a), bestMean = PATHS.reduce((a, b) => T.paths[b].mean > T.paths[a].mean ? b : a);
  const lead = leader(), points = T.chosen ? totals[T.chosen] : 0;
  if (T.block !== 'practice') total += points;
  T.blockLeft = blockEnd ? Math.max(0, Math.round(blockEnd - now())) : ''; roundNo++;
  const row = makeRow({ totals, best, bestMean, leader: lead, points });
  log.push(row); if (!demo) { saveRow(row); sendRow(row); }
  phase = 'feedback'; T.totals = totals; T.best = best; render(); status();
  const fmt = v => (v > 0 ? '+' : '') + v;
  msg.innerHTML = T.timedOut ? `<b>Time's up</b>, no path picked, so 0 points. The best path was <b>${best}</b> (${fmt(totals[best])}).`
    : `You picked <b>${T.chosen}</b>: <b>${fmt(points)}</b> points. ` + (T.chosen === best ? 'That was the best path!' : `The best was <b>${best}</b> (${fmt(totals[best])}).`);
  $('nextBtn').classList.remove('hide'); $('nextBtn').focus();
}

$('nextBtn').onclick = () => {
  const s = plan[seg]; segRound++;
  if (s.kind === 'practice') { if (segRound === CFG.practiceFree) calibrate(); if (segRound < s.rounds.length) return newRound(); }
  else if (s.kind === 'demo') { if (segRound < s.rounds.length) return newRound(); return exitDemo('Demo finished. Nothing was saved.'); }
  else if (s.kind === 'block' && now() < blockEnd) return newRound();
  seg++; runSegment();
};
$('brkBtn').onclick = () => { seg++; runSegment(); };

// ---------- Drawing ----------
const px = ([x, y]) => [(x + CFG.R) * S + S / 2, (y + CFG.R) * S + S / 2];
const revealedMean = p => { const v = p.vals.filter((_, i) => p.shown[i]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const leader = () => {  // path with the highest average of the stops revealed so far
  const m = PATHS.map(n => revealedMean(T.paths[n])), ok = m.filter(v => v !== null); if (!ok.length) return 'none';
  const top = Math.max(...ok); return m.filter(v => v === top).length > 1 ? 'tie' : PATHS[m.indexOf(top)];
};

function render(hover) {
  const W = (2 * CFG.R + 1) * S, M = 44; svg.setAttribute('viewBox', `${-M} ${-M} ${W + 2 * M} ${W + 2 * M}`);   // margin for path labels
  let h = '';
  for (let i = 0; i <= 2 * CFG.R + 1; i++) h += `<line x1="${i * S}" y1="0" x2="${i * S}" y2="${W}" stroke="var(--line)" opacity=".35"/><line x1="0" y1="${i * S}" x2="${W}" y2="${i * S}" stroke="var(--line)" opacity=".35"/>`;
  const st = px([0, 0]), fb = phase === 'feedback';
  if (T) {
    PATHS.forEach(n => {
      const p = T.paths[n], pts = [st, ...p.cells.map(px)].map(q => q.join(',')).join(' '), hi = hover === n || ((phase === 'conf' || fb) && T.chosen === n);
      h += `<polyline points="${pts}" fill="none" stroke="${hi ? 'var(--sky)' : 'var(--line)'}" stroke-width="${hi ? 7 : 4}" stroke-linecap="round" stroke-linejoin="round"/>`;
    });
    PATHS.forEach(n => {
      const p = T.paths[n];
      p.cells.forEach((c, i) => {
        const [x, y] = px(c), shown = p.shown[i] || fb, v = p.vals[i], loading = T.revealing && T.revealing[0] === n && T.revealing[1] === i;
        const col = !shown ? 'var(--node)' : (v > 0 ? 'var(--sky)' : v < 0 ? 'var(--pink)' : 'var(--soft)');
        h += `<g data-p="${n}" data-i="${i}" style="cursor:${phase === 'plan' && !shown ? 'pointer' : 'default'}"><circle cx="${x}" cy="${y}" r="15" fill="${col}" stroke="var(--line)" stroke-width="2" class="${p.shown[i] && phase === 'plan' ? 'flip' : ''}"/>`
          + (loading ? `<circle cx="${x}" cy="${y}" r="15" fill="none" stroke="var(--sky)" stroke-width="3" stroke-dasharray="30 70" class="loading"/>` : '')
          + `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="${shown ? '#0a2540' : 'var(--soft)'}" pointer-events="none">${shown ? (v > 0 ? '+' : '') + v : (loading ? '' : '?')}</text></g>`;
      });
      // path label beyond the last stop (with the total in feedback)
      const a = p.cells[p.cells.length - 1], b = p.cells[p.cells.length - 2] || [0, 0], dx = a[0] - b[0], dy = a[1] - b[1];
      const lab = fb ? `${n} ${T.totals[n] > 0 ? '+' : ''}${T.totals[n]}` : n, w = fb ? 58 : 26;
      const off = 15 + 6 + (dx ? w / 2 : 13), [ax, ay] = px(a), lx = ax + dx * off, ly = ay + dy * off;   // just past the last stop
      h += `<rect x="${lx - w / 2}" y="${ly - 13}" width="${w}" height="26" rx="13" fill="${fb && n === T.best ? 'var(--sky)' : 'var(--panel)'}" stroke="var(--soft)"/><text x="${lx}" y="${ly + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="${fb && n === T.best ? '#0a2540' : 'var(--ink)'}">${lab}</text>`;
    });
  }
  const live = phase === 'ready';
  h += `<rect data-start="1" class="${live ? 'pulse' : ''}" style="cursor:${live ? 'pointer' : 'default'}" x="${st[0] - 18}" y="${st[1] - 18}" width="36" height="36" rx="8" fill="${live ? 'var(--pink)' : 'var(--line)'}"/><text x="${st[0]}" y="${st[1] + 4}" text-anchor="middle" font-size="10" font-weight="700" fill="#0a2540" pointer-events="none">${live ? 'start' : ''}</text>`;
  svg.innerHTML = h;
}

function status() {
  const s = plan[seg];
  $('sPart').textContent = demo ? 'demo' : s.kind === 'practice' ? 'practice' : `part ${s.part} of 2`;
  $('sRound').textContent = s.kind === 'block' ? log.filter(r => r.block === 'part' + s.part).length + (phase === 'feedback' ? 0 : 1) : segRound + 1;
  $('sTotal').textContent = total;
}
function setChoices(on) { PATHS.forEach(n => { $('ch' + n).disabled = !on; }); }

// ---------- Input ----------
svg.addEventListener('click', e => {
  if (phase === 'ready' && e.target.closest('[data-start]')) return startRound();
  const g = e.target.closest('g[data-p]'); if (!g || phase !== 'plan' || T.revealing) return;
  const n = g.dataset.p, i = +g.dataset.i; if (!T.paths[n].shown[i]) reveal(n, i);
});
PATHS.forEach(n => {
  const b = $('ch' + n); b.onclick = () => choose(n);
  b.onmouseenter = () => { if (phase === 'plan') render(n); }; b.onmouseleave = () => { if (phase === 'plan') render(); };
});
$('confBtns').innerHTML = CFG.confScale.map(k => `<button data-k="${k}">${k}</button>`).join('');
$('confLo').textContent = CFG.confLabels[0]; $('confHi').textContent = CFG.confLabels[1];
$('confBtns').addEventListener('click', e => { const b = e.target.closest('button'); if (b) rate(+b.dataset.k); });
document.addEventListener('keydown', e => { if (phase === 'conf' && CFG.confScale.includes(+e.key)) rate(+e.key); });

// Focus tracking: time spent away from the page during a decision
const goneAway = () => { if (T && ['plan', 'conf'].includes(phase) && T.awayStart === null) T.awayStart = now(); };
const cameBack = () => { if (T && T.awayStart !== null) { T.away.push({ from: Math.round(T.awayStart - T.t0), to: Math.round(now() - T.t0), phase }); T.awayStart = null; } };
window.addEventListener('blur', goneAway); window.addEventListener('focus', cameBack);
document.addEventListener('visibilitychange', () => document.hidden ? goneAway() : cameBack());

// ---------- Start, demo, end ----------
function start() {
  const id = $('pid').value.trim();
  if (!id) { $('introNote').textContent = 'Please type your student number first.'; $('pid').focus(); return; }
  demo = false; pid = playerCode(id); sessionId = new Date().toISOString(); dlMs = CFG.dlDefault; naturalMs = ''; total = 0; log = []; roundNo = 0; blockEnd = null;
  $('introNote').textContent = ''; $('exitBtn').classList.add('hide'); plan = buildPlan(); seg = 0; runSegment();
}
function startDemo() {
  demo = true; pid = 'demo'; sessionId = ''; dlMs = CFG.dlDefault; total = 0; log = []; roundNo = 0; blockEnd = null;
  plan = [{ kind: 'demo', rounds: [false, true, false].slice(0, CFG.demoRounds) }]; seg = 0;
  $('exitBtn').classList.remove('hide'); runSegment();
}
function exitDemo(note) {
  clearTimers(); stopClock(); phase = 'intro'; demo = false; T = null; log = [];
  $('exitBtn').classList.add('hide'); $('conf').classList.remove('on'); show(['intro', 'saved']); refreshPanel(); $('introNote').textContent = note || '';
}
function end() {
  clearTimers(); stopClock(); phase = 'end'; show(['end', 'saved']); refreshPanel(); $('savedSel').value = pid; showSummary();
}

$('startBtn').onclick = start; $('demoBtn').onclick = startDemo; $('exitBtn').onclick = () => exitDemo('Demo exited. Nothing was saved.');
refreshPanel(); $('verNote').textContent = 'Game version ' + CFG.version;
