// ============================================================
// MAZE GENERATION: path shapes and hidden values. Pure functions: no drawing, no game state.
// ============================================================
const PATHS = ['A', 'B', 'C'];
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const rnd = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const key = c => c[0] + ',' + c[1];
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };

// Random self-avoiding path of `len` cells that keeps clear of other paths.
function walkFrom(d0, used, len) {
  let pos = [0, 0], dir = d0, cells = [];
  for (let i = 0; i < len; i++) {
    if (i > 0) { const r = Math.random(); if (r < .25) dir = [-dir[1], dir[0]]; else if (r < .5) dir = [dir[1], -dir[0]]; }
    const nx = [pos[0] + dir[0], pos[1] + dir[1]];
    if (Math.abs(nx[0]) > CFG.R || Math.abs(nx[1]) > CFG.R || used.has(key(nx)) || cells.some(c => key(c) === key(nx))) return null;
    const nb = DIRS.map(d => key([nx[0] + d[0], nx[1] + d[1]]));
    if (nb.some(k => used.has(k) && !(i === 0 && k === '0,0'))) return null;
    if (cells.slice(0, -1).some(c => nb.includes(key(c)))) return null;
    cells.push(nx); pos = nx;
  }
  return cells;
}

// Three non-touching paths from the centre, one per entry of CFG.pathLengths.
function genPaths() {
  for (let t = 0; t < 20000; t++) {
    const used = new Set(['0,0']), firsts = shuffle(DIRS).slice(0, 3), out = [];
    for (let k = 0; k < 3; k++) { const c = walkFrom(firsts[k], used, CFG.pathLengths[k]); if (!c) break; c.forEach(x => used.add(key(x))); out.push(c); }
    if (out.length === 3) return out;
  }
  return null;
}

// A round's problem: shapes, hidden path averages and stop values for a gap condition.
function makeProblem(gapCond) {
  const g = CFG.gaps[gapCond], cells = genPaths();
  const means = shuffle([CFG.mu0 + g, CFG.mu0, CFG.mu0 - g]);
  const paths = {};
  PATHS.forEach((n, i) => {
    paths[n] = { cells: cells[i], mean: means[i], vals: cells[i].map(() => Math.round(means[i] + CFG.sd * gauss())) };
  });
  return { gapCond, gap: g, paths };
}
