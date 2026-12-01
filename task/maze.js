// ============================================================
// MINE GENERATION: tunnel shapes and hidden gold. Pure functions: no drawing, no game state.
// ============================================================
const PATHS = ['A', 'B', 'C'];
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
let rand = Math.random;   // swapped for a seeded generator while building the fixed mine bank
const seeded = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const key = c => c[0] + ',' + c[1];
const gauss = () => { let u = 0; while (!u) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };

// Random self-avoiding tunnel of `len` cells that keeps clear of other tunnels.
function walkFrom(d0, used, len) {
  let pos = [0, 0], dir = d0, cells = [];
  for (let i = 0; i < len; i++) {
    if (i > 0) { const r = rand(); if (r < .25) dir = [-dir[1], dir[0]]; else if (r < .5) dir = [dir[1], -dir[0]]; }
    const nx = [pos[0] + dir[0], pos[1] + dir[1]];
    if (Math.abs(nx[0]) > CFG.R || Math.abs(nx[1]) > CFG.R || used.has(key(nx)) || cells.some(c => key(c) === key(nx))) return null;
    const nb = DIRS.map(d => key([nx[0] + d[0], nx[1] + d[1]]));
    if (nb.some(k => used.has(k) && !(i === 0 && k === '0,0'))) return null;
    if (cells.slice(0, -1).some(c => nb.includes(key(c)))) return null;
    cells.push(nx); pos = nx;
  }
  return cells;
}

// Three non-touching tunnels from camp, one per entry of CFG.pathLengths.
function genPaths() {
  for (let t = 0; t < 20000; t++) {
    const used = new Set(['0,0']), firsts = shuffle(DIRS).slice(0, 3), out = [];
    for (let k = 0; k < 3; k++) { const c = walkFrom(firsts[k], used, CFG.pathLengths[k]); if (!c) break; c.forEach(x => used.add(key(x))); out.push(c); }
    if (out.length === 3) return out;
  }
  return null;
}

// A round's problem: shapes, hidden tunnel averages and spot values for a gap condition.
function makeProblem(gapCond, id = '') {
  const g = CFG.gaps[gapCond], cells = genPaths();
  const means = shuffle([CFG.mu0 + g, CFG.mu0, CFG.mu0 - g]);
  const paths = {};
  PATHS.forEach((n, i) => {
    paths[n] = { cells: cells[i], mean: means[i], vals: cells[i].map(() => Math.round(means[i] + CFG.sd * gauss())) };
  });
  return { id, gapCond, gap: g, paths };
}

// ---- Fixed mine bank: the same CFG.bankSize mines for every player (half similar, half different) ----
// Each shift shows them rotated/mirrored and with the A/B/C letters reshuffled, so the two copies of a mine
// look different but can be matched by problem_id.
const MINE_BANK = (() => {
  const keep = rand; rand = seeded(CFG.bankSeed);
  const bank = Array.from({ length: CFG.bankSize }, (_, i) => makeProblem(i % 2 ? 'different' : 'similar', 'M' + String(i + 1).padStart(2, '0')));
  rand = keep; return bank;
})();

// Rotate (0-3 quarter turns) and optionally mirror a cell around camp.
const tf = ([x, y], rot, mir) => { if (mir) x = -x; for (let r = 0; r < rot; r++) [x, y] = [-y, x]; return [x, y]; };

// A displayed copy of a bank mine: transformed cells, letters reassigned (letterMap[letter] = bank tunnel index 0-2).
function copyOf(prob, rot, mir, order) {
  const paths = {}, letterMap = {};
  PATHS.forEach((n, i) => { const q = prob.paths[PATHS[order[i]]]; letterMap[n] = order[i]; paths[n] = { cells: q.cells.map(c => tf(c, rot, mir)), mean: q.mean, vals: q.vals.slice() }; });
  return { id: prob.id, gapCond: prob.gapCond, gap: prob.gap, paths, rot, mir, letterMap };
}
