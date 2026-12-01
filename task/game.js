// ============================================================
// GAME: session structure, round flow, drawing and input.
// Round phases: card -> ready -> plan -> choose -> hide -> walk -> feedback
// Loaded last (after config.js, maze.js, data.js).
// ============================================================
const S = 40, svg = $('svg'), msg = $('msg');
const KEYDIR = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const PRACTICE = CFG.practiceFree + CFG.practiceTimed;

// --- Session state ---
let dlMs = CFG.defaultDeadlineMs, naturalMs = '', demo = false, trials = [], ti = 0, T = null, total = 0, log = [], phase = 'intro', timers = [], raf = null, pid = '', sessionId = '';

// ---------- Session structure ----------
function buildTrials() {
  // practice: fresh mazes. Real: each of CFG.pairs problems appears once per block (same paths and rewards,
  // different rotation/mirror, same click price), plus unpaired fillers in each block.
  trials = []; const mix = n => shuffle(Array.from({ length: n }, (_, i) => CFG.costs[i % 2]));
  mix(CFG.practiceFree).forEach((c, i) => trials.push({ block: 'practice', cost: c, deadline: false, prob: makeProblem('practice' + (i + 1)), xf: [0, false] }));
  mix(CFG.practiceTimed).forEach((c, i) => trials.push({ block: 'practice', cost: c, deadline: true, prob: makeProblem('practice' + (CFG.practiceFree + i + 1)), xf: [0, false] }));
  const costs = mix(CFG.pairs), probs = costs.map((c, i) => ({ ...makeProblem('P' + (i + 1)), cost: c }));
  const xfs = probs.map(() => shuffle(Array.from({ length: 8 }, (_, k) => [k % 4, k >= 4])).slice(0, 2));
  shuffle([false, true]).forEach((dl, b) => {
    const list = probs.map((p, i) => ({ block: 'block' + (b + 1), cost: p.cost, deadline: dl, prob: p, xf: xfs[i][b], copy: b + 1 }));
    mix(CFG.fillers).forEach((c, f) => list.push({ block: 'block' + (b + 1), cost: c, deadline: dl, prob: makeProblem('F' + (b + 1) + '_' + (f + 1)), xf: [0, false], copy: '' }));
    shuffle(list).forEach(t => trials.push(t));
  });
}

// Per-player deadline: dlFrac x median planning time in the untimed practice rounds.
function calibrate() {
  const pr = log.filter(r => r.block === 'practice' && !r.deadline).map(r => r.planning_time_ms).sort((a, b) => a - b);
  if (!pr.length) return; const m = pr.length % 2 ? pr[(pr.length - 1) / 2] : (pr[pr.length / 2 - 1] + pr[pr.length / 2]) / 2; naturalMs = Math.round(m);
  dlMs = Math.round(Math.min(CFG.dlMax, Math.max(CFG.dlMin, CFG.dlFrac * m)) / 500) * 500;
}

function clearTimers() { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); $('timer').style.visibility = 'hidden'; }

// ---------- Round flow ----------
// 1. Price card
function newTrial() {
  clearTimers(); const t = trials[ti], paths = {}, [rot, mir] = t.xf;
  LEVELS.forEach(n => {
    const q = t.prob.paths[n], cells = q.cells.map(c => tf(c, rot, mir));
    paths[n] = { cells, acts: acts(cells), nats: nats(cells), bigAt: q.bigAt, vals: q.vals.slice(), shown: cells.map(() => false) };
  });
  // T = everything recorded about the current round (turned into a CSV row by makeRow in data.js)
  T = { ...t, paths, clicks: [], leaders: [], t0: null, tDone: null, tChoice: null, chosen: null, walk: [], walkCells: [], timedOut: false, froze: false, away: [], awayStart: null };
  phase = 'card'; render(); status(); msg.textContent = 'Get ready…';
  $('nextBtn').classList.add('hide'); $('pad').classList.remove('on');
  const card = $('card'), cp = $('cardPrice'); cp.textContent = t.cost + (t.cost === 1 ? ' point' : ' points'); cp.style.color = t.cost === CFG.costs[0] ? 'var(--sky)' : 'var(--pink)';
  $('cardDl').textContent = t.deadline ? `You'll have ${dlMs / 1000} seconds to look.` : 'No time limit this round.'; card.classList.add('on');
  timers.push(setTimeout(() => { card.classList.remove('on'); T.tCardEnd = performance.now(); phase = 'ready'; render(); msg.textContent = 'Click the start square to begin the round.'; }, CFG.cardMs));
}

// 2. Plan (clicking reveals values); starts when the start square is clicked
function startPlan() {
  const t = trials[ti]; T.t0 = performance.now(); T.doneReady = false; phase = 'plan'; render();
  timers.push(setTimeout(() => { if (phase === 'plan' && !T.doneReady) { T.doneReady = true; render(); } }, CFG.doneDelayMs));
  const prac = t.block === 'practice' ? 'Practice. ' : '';
  msg.innerHTML = prac + (t.deadline ? `Time limit: ${dlMs / 1000} s to look. ` : '') + 'Click stops to reveal points, then click <b>done</b> in the middle to choose.' + (t.deadline ? ` Then you have ${CFG.choiceMs / 1000} s to pick.` : '');
  if (t.deadline) {
    $('timer').style.visibility = 'visible'; const end = T.t0 + dlMs;
    const tick = () => { const f = Math.max(0, (end - performance.now()) / dlMs); $('bar').style.width = (f * 100) + '%'; if (f > 0 && phase === 'plan') raf = requestAnimationFrame(tick); }; tick();
    timers.push(setTimeout(() => { if (phase === 'plan') { T.timedOut = true; toChoose(); msg.textContent = `Time's up! Pick a path within ${CFG.choiceMs / 1000} s.`; } }, dlMs));
  }
}

// 3. Choose
function toChoose() {
  phase = 'choose'; T.tDone = performance.now(); clearTimers(); render();
  if (T.deadline) {
    $('timer').style.visibility = 'visible'; const end = T.tDone + CFG.choiceMs;
    const tick = () => { const f = Math.max(0, (end - performance.now()) / CFG.choiceMs); $('bar').style.width = (f * 100) + '%'; if (f > 0 && phase === 'choose') raf = requestAnimationFrame(tick); }; tick();
    timers.push(setTimeout(() => { if (phase === 'choose') { T.froze = true; T.tChoice = performance.now(); finish(); } }, CFG.choiceMs));
  }
}

// 4. Hide, then 5. walk from memory
function startHide() {
  phase = 'hide'; render(); msg.textContent = 'Remember your path…';
  timers.push(setTimeout(() => { phase = 'walk'; T.tWalk = performance.now(); render(); $('pad').classList.add('on'); msg.textContent = `Walk your path from the start with the arrow keys (${CFG.steps} steps).`; }, CFG.hideMs));
}
function step(k) {
  if (phase !== 'walk' || !KEYDIR[k]) return; const d = KEYDIR[k], last = T.walkCells.length ? T.walkCells[T.walkCells.length - 1] : [0, 0];
  T.walkCells.push([last[0] + d[0], last[1] + d[1]]); T.walk.push({ k: k.replace('Arrow', ''), t: Math.round(performance.now() - T.tWalk) }); render();
  if (T.walkCells.length === CFG.steps) finish();
}

// 6. Score, log and show feedback
function finish() {
  cameBack(); clearTimers(); const p = T.froze ? null : T.paths[T.chosen]; let err = null;
  if (p) for (let i = 0; i < CFG.steps; i++) if (key(T.walkCells[i]) !== key(p.cells[i])) { err = i + 1; break; }
  const sums = LEVELS.map(n => T.paths[n].vals.reduce((a, b) => a + b, 0)), best = LEVELS[sums.indexOf(Math.max(...sums))];
  const reward = p ? sums[LEVELS.indexOf(T.chosen)] : 0, paid = T.clicks.length * T.cost, score = (p && !err ? reward : 0) - paid;
  if (T.block !== 'practice') total += score;
  const row = makeRow({ p, err, sums, best, reward, paid, score });
  log.push(row); if (!demo) saveRow(row);
  phase = 'feedback'; render(); $('pad').classList.remove('on'); status();
  msg.textContent = T.froze ? `No path picked in time, so no path points. You paid ${paid}. Round score: ${score}.` : ((err ? `Wrong step at ${err}, so no path points.` : `Correct walk! Path worth ${reward > 0 ? '+' : ''}${reward}.`) + ` You paid ${paid}. Round score: ${score}. ` + (T.chosen === best ? 'You picked the best path.' : 'The highlighted path wasn\'t the best one.'));
  $('nextBtn').classList.remove('hide'); $('nextBtn').focus();
}

$('nextBtn').onclick = () => {
  ti++; if (ti >= trials.length) return demo ? exitDemo('Demo finished. Nothing was saved.') : end();
  if (!demo && ti === CFG.practiceFree) calibrate(); newTrial();
};

// ---------- Drawing ----------
const px = ([x, y]) => [(x + CFG.R) * S + S / 2, (y + CFG.R) * S + S / 2];
const sumShown = p => p.vals.reduce((s, v, i) => s + (p.shown[i] ? v : 0), 0);
const leader = () => { const s = LEVELS.map(n => sumShown(T.paths[n])), m = Math.max(...s); return s.filter(v => v === m).length > 1 ? 'tie' : LEVELS[s.indexOf(m)]; };

function render(hover) {
  let h = ''; const W = (2 * CFG.R + 1) * S;
  for (let i = 0; i <= 2 * CFG.R + 1; i++) h += `<line x1="${i * S}" y1="0" x2="${i * S}" y2="${W}" stroke="var(--line)" opacity=".35"/><line x1="0" y1="${i * S}" x2="${W}" y2="${i * S}" stroke="var(--line)" opacity=".35"/>`;
  const st = px([0, 0]);
  if (phase === 'card' || phase === 'plan' || phase === 'choose' || phase === 'feedback') {
    LEVELS.forEach(n => {
      const p = T.paths[n], pts = [st, ...p.cells.map(px)].map(q => q.join(',')).join(' '), hi = hover === n || (phase === 'feedback' && T.chosen === n);
      h += `<polyline points="${pts}" fill="none" stroke="${hi ? 'var(--sky)' : 'var(--line)'}" stroke-width="${hi ? 7 : 4}" stroke-linecap="round" stroke-linejoin="round"/>`;
    });
    LEVELS.forEach(n => {
      const p = T.paths[n]; p.cells.forEach((c, i) => {
        const [x, y] = px(c), show = p.shown[i] || phase === 'feedback', v = p.vals[i];
        const col = !show ? 'var(--node)' : (v > 0 ? 'var(--sky)' : 'var(--pink)');
        h += `<g data-p="${n}" data-i="${i}" style="cursor:pointer"><circle cx="${x}" cy="${y}" r="16" fill="${col}" stroke="${hover === n ? 'var(--sky)' : 'var(--line)'}" stroke-width="2" class="${p.shown[i] && phase === 'plan' ? 'flip' : ''}"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="${show ? '#0a2540' : 'var(--soft)'}" pointer-events="none">${show ? (v > 0 ? '+' : '') + v : '?'}</text></g>`;
      });
    });
  } else if (phase === 'walk') {
    h += `<polyline points="${[st, ...T.walkCells.map(px)].map(q => q.join(',')).join(' ')}" fill="none" stroke="var(--sky)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
    T.walkCells.forEach(c => { const [x, y] = px(c); h += `<circle cx="${x}" cy="${y}" r="8" fill="var(--sky)"/>`; });
  }
  if (phase !== 'hide') {
    const isDone = phase === 'plan' && T.doneReady, live = phase === 'ready' || isDone;
    h += `<rect data-start="1" class="${live ? 'pulse' : ''}" style="cursor:${live ? 'pointer' : 'default'}" x="${st[0] - 20}" y="${st[1] - 20}" width="40" height="40" rx="8" fill="${isDone ? 'var(--sky)' : 'var(--pink)'}"/><text x="${st[0]}" y="${st[1] + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#0a2540" pointer-events="none">${isDone ? 'done' : 'start'}</text>`;
  }
  svg.innerHTML = h;
}

function status() {
  $('sRound').textContent = demo ? 'demo ' + (ti + 1) + ' / ' + trials.length : T.block === 'practice' ? 'practice' : (ti - PRACTICE + 1) + ' / ' + (trials.length - PRACTICE);
  const c = $('sCost'); c.textContent = T.cost + ' pt'; c.className = 'price ' + (T.cost === CFG.costs[0] ? 'cheap' : 'dear'); $('sPaid').textContent = T.clicks.length * T.cost; $('sTotal').textContent = total;
}

function pop(c, cost) {
  const [x, y] = px(c), t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', x + 14); t.setAttribute('y', y - 14); t.setAttribute('class', 'pop'); t.textContent = '−' + cost; svg.appendChild(t);
  timers.push(setTimeout(() => t.remove(), 900));
}

// ---------- Input ----------
svg.addEventListener('click', e => {
  if (phase === 'ready' && e.target.closest('[data-start]')) { T.tReady = performance.now(); startPlan(); return; }
  if (phase === 'plan' && T.doneReady && e.target.closest('[data-start]')) { toChoose(); msg.textContent = 'Click any stop on the path you want.'; return; }
  const g = e.target.closest('g[data-p]'); if (!g) return; const n = g.dataset.p, i = +g.dataset.i, p = T.paths[n];
  if (phase === 'plan' && !p.shown[i]) { p.shown[i] = true; T.clicks.push({ node: n + (i + 1), value: p.vals[i], t: Math.round(performance.now() - T.t0) }); T.leaders.push(leader()); T.doneReady = true; render(); status(); pop(p.cells[i], T.cost); }
  else if (phase === 'choose') { T.chosen = n; T.tChoice = performance.now(); clearTimers(); startHide(); }
});
svg.addEventListener('mousemove', e => { if (phase !== 'choose') return; const g = e.target.closest('g[data-p]'); render(g ? g.dataset.p : null); });
document.addEventListener('keydown', e => { if (KEYDIR[e.key] && phase === 'walk') { e.preventDefault(); step(e.key); } });
$('pad').addEventListener('click', e => { const b = e.target.closest('button'); if (b) step(b.dataset.k); });

// Focus tracking: time spent away from the page during a round
const goneAway = () => { if (T && ['plan', 'choose', 'hide', 'walk'].includes(phase) && T.awayStart === null) T.awayStart = performance.now(); };
const cameBack = () => { if (T && T.awayStart !== null) { T.away.push({ from: Math.round(T.awayStart - T.t0), to: Math.round(performance.now() - T.t0), phase }); T.awayStart = null; } };
window.addEventListener('blur', goneAway); window.addEventListener('focus', cameBack);
document.addEventListener('visibilitychange', () => document.hidden ? goneAway() : cameBack());

// ---------- Start, demo, end ----------
function start() {
  demo = false; dlMs = CFG.defaultDeadlineMs; naturalMs = ''; $('exitBtn').classList.add('hide'); $('introNote').textContent = '';
  pid = ($('pid').value || 'anon').trim().slice(0, 30); sessionId = new Date().toISOString(); $('saved').classList.add('hide');
  buildTrials(); ti = 0; total = 0; log = [];
  $('intro').classList.add('hide'); $('end').classList.add('hide'); $('game').classList.remove('hide'); newTrial();
}
function startDemo() {
  demo = true; pid = 'demo'; sessionId = ''; log = []; total = 0; ti = 0; dlMs = CFG.demoDeadline;
  trials = [{ block: 'practice', cost: CFG.costs[0], deadline: false }, { block: 'practice', cost: CFG.costs[1], deadline: true }, { block: 'practice', cost: CFG.costs[1], deadline: false }]
    .map((t, i) => ({ ...t, prob: makeProblem('demo' + (i + 1)), xf: [0, false] }));
  $('exitBtn').classList.remove('hide'); $('intro').classList.add('hide'); $('saved').classList.add('hide'); $('end').classList.add('hide'); $('game').classList.remove('hide'); newTrial();
}
function exitDemo(note) {
  clearTimers(); phase = 'intro'; demo = false; T = null; log = []; $('exitBtn').classList.add('hide'); $('card').classList.remove('on'); $('pad').classList.remove('on');
  $('game').classList.add('hide'); $('intro').classList.remove('hide'); $('saved').classList.remove('hide'); refreshPanel(); $('introNote').textContent = note || '';
}
function end() {
  clearTimers(); phase = 'end'; $('game').classList.add('hide'); $('end').classList.remove('hide'); $('saved').classList.remove('hide'); refreshPanel(); $('savedSel').value = pid;
  showSummary();
}

$('startBtn').onclick = start; $('againBtn').onclick = start;
$('demoBtn').onclick = startDemo; $('exitBtn').onclick = () => exitDemo('Demo exited. Nothing was saved.');
refreshPanel(); $('verNote').textContent = 'Game version ' + CFG.version;
