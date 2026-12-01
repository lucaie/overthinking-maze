// ============================================================
// MAZE GENERATION: paths, turn codes, complexity (nats), problems.
// Pure functions: no drawing, no game state.
// ============================================================
const LEVELS = ['low', 'mid', 'high'];
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const rnd = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const key = c => c[0] + ',' + c[1];

// Turn codes for a path: S (straight), L, R. The first step counts as S.
function acts(cells) {
  let prev = [0, 0], d = [];
  for (const c of cells) { d.push([c[0] - prev[0], c[1] - prev[1]]); prev = c; }
  return d.map((v, i) => { if (!i) return 'S'; const p = d[i - 1], cr = p[0] * v[1] - p[1] * v[0]; return cr === 0 ? 'S' : (cr > 0 ? 'R' : 'L'); }).join('');
}

// Policy complexity of a path: entropy of its turn codes, in nats.
function nats(cells) {
  const a = acts(cells), n = {};
  for (const x of a) n[x] = (n[x] || 0) + 1;
  return -Object.values(n).reduce((s, k) => { const p = k / a.length; return s + p * Math.log(p); }, 0);
}

// Random self-avoiding path that keeps clear of other paths.
function walkFrom(d0, used) {
  let pos = [0, 0], dir = d0, cells = [];
  for (let i = 0; i < CFG.steps; i++) {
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

// Three paths, one per complexity band (low, mid, high), sorted by nats.
function genPaths() {
  for (let t = 0; t < 20000; t++) {
    const used = new Set(['0,0']), firsts = shuffle(DIRS).slice(0, 3), out = [];
    for (const d of firsts) { const c = walkFrom(d, used); if (!c) break; c.forEach(x => used.add(key(x))); out.push(c); }
    if (out.length < 3) continue;
    const sorted = out.map(c => ({ c, n: nats(c) })).sort((a, b) => a.n - b.n);
    if (sorted.every((o, i) => o.n >= CFG.bands[i][0] && o.n <= CFG.bands[i][1])) return sorted;
  }
  return null;
}

// A problem = three paths with hidden values (small everywhere, one big value per path).
function makeProblem(id) {
  const g = genPaths(), paths = {};
  g.forEach((o, i) => {
    const bigAt = Math.floor(Math.random() * CFG.steps);
    paths[LEVELS[i]] = { cells: o.c, bigAt, vals: o.c.map((_, d) => d === bigAt ? rnd(CFG.big) : rnd(CFG.small)) };
  });
  return { id, paths };
}

// Rotate (0-3 quarter turns) and optionally mirror a cell, for matched-pair copies.
const tf = ([x, y], rot, mir) => { if (mir) x = -x; for (let r = 0; r < rot; r++) [x, y] = [-y, x]; return [x, y]; };
