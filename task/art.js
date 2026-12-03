// ============================================================
// ART: original pixel-art sprites, drawn in code (no image files).
// Small structured objects (lantern, pickaxe, cart, ...) are pixel grids; rounded rocks and ore
// are generated (shaded blobs with an outline) so they stay consistent.
// Everything becomes <symbol>s in one hidden <svg>; use them with ART.icon(id) or <use href="#id">.
// Loaded after data.js, before game.js.
// ============================================================
const ART = (() => {
  const K = '#1a0f08';   // outline
  const PAL = {
    k: K, y: '#ffe066', Y: '#f5b82e', o: '#c97a12', w: '#fff8d0',
    r: '#ff6a4a', R: '#d0301c', m: '#7a140a', b: '#2b1a10', f: '#d9c39a', s: '#ffe27a', S: '#ff9a2e',
    n: '#b07a45', N: '#7a4e28', e: '#3a2412', i: '#d6d1c8', I: '#8e8a84', l: '#3e3a36',
    q: '#ffe68a', Q: '#ffc23d', u: '#ff9a2e', c: '#ead9b0', C: '#b49d70', v: '#3fdc5a', V: '#1f7a3c'
  };
  const sprites = {};   // id -> {w, h, grid}

  function fromRows(id, rows) {
    const w = Math.max(...rows.map(r => r.length));
    sprites[id] = { w, h: rows.length, grid: rows.map(r => [...r.padEnd(w, '.')].map(ch => ch === '.' ? null : PAL[ch])) };
  }
  // rows -> run-length rects (one rect per run of the same colour)
  function rects(grid) {
    let out = '';
    grid.forEach((row, y) => {
      for (let x = 0; x < row.length;) {
        const c = row[x]; let e = x + 1; while (e < row.length && row[e] === c) e++;
        if (c) out += `<rect x="${x}" y="${y}" width="${e - x}" height="1" fill="${c}"/>`;
        x = e;
      }
    });
    return out;
  }
  function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // Shaded blob: union of ellipses, lit from the top-left, quantised to a colour ramp, outlined.
  function blob(id, W, H, shapes, ramp, o = {}) {
    const R = rng(o.seed || 1), g = Array.from({ length: H }, () => Array(W).fill(null));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      for (const s of shapes) {
        const dx = (x + .5 - s[0]) / s[2], dy = (y + .5 - s[1]) / s[3], e = dx * dx + dy * dy;
        if (e > 1) continue;
        let light = -(dx * .8 + dy * 1.0) - (e > .72 ? .55 : 0) + (o.noise ? (R() - .5) * o.noise : 0);
        let idx = Math.max(0, Math.min(ramp.length - 1, Math.floor((light + 1.15) / 2.3 * ramp.length)));
        g[y][x] = (o.hi && light > .95 && e < .55) ? o.hi : ramp[idx];
        break;
      }
    }
    (o.specks || []).forEach(([x, y, c]) => { if (g[y] && g[y][x]) g[y][x] = c; });
    const out = g.map(r => r.slice());
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!g[y][x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => g[y + b] && g[y + b][x + a])) out[y][x] = K;
    sprites[id] = { w: W, h: H, grid: out };
  }

  // ---- ore and rocks (generated) ----
  blob('nugget', 16, 16, [[7, 9.5, 5.6, 4.6], [11.6, 5.4, 3.1, 2.7], [3.6, 4.6, 2.2, 1.9]], ['#8a520a', '#c97a12', '#f5b82e', '#ffe066'], { hi: '#fff8d0' });
  blob('pebble', 16, 16, [[8, 9.5, 6.2, 4.6]], ['#4f4943', '#7a736b', '#a39b91', '#c9c2b8'], { hi: '#e2dcd2' });
  blob('boulder', 16, 16, [[7.6, 9, 6.6, 5.6], [10.5, 5.8, 3.6, 3]], ['#2a201b', '#4e4038', '#6e5c52', '#8c786c'], { noise: .5, seed: 7, specks: [[6, 7, K], [7, 8, K], [7, 9, K], [8, 10, K], [10, 9, K], [11, 10, K]] });
  blob('hidden', 16, 16, [[8, 9.2, 6.6, 5.2]], ['#3e2e20', '#5e4734', '#7d6248', '#9c8062'], { noise: .6, seed: 3, specks: [[5, 11, '#2e2116'], [10, 12, '#2e2116'], [11, 7, '#2e2116'], [6, 7, '#2e2116']] });

  // ---- objects (pixel grids) ----
  fromRows('dynamite', [
    '.........s...', '........sSs..', '.......f.s...', '......f......', '......f......',
    '.kkkkkkkkkkk.', '.krRmrRmrRmk.', '.krRmrRmrRmk.', '.krRmrRmrRmk.', '.kbbbbbbbbbk.',
    '.krRmrRmrRmk.', '.krRmrRmrRmk.', '.krRmrRmrRmk.', '.kkkkkkkkkkk.']);
  fromRows('lantern', [
    '....kkkk....', '...k....k...', '...k....k...', '....kkkk....', '...kiiiik...', '..kIiiiiIk..', '..kkkkkkkk..',
    '.klQqqqqQlk.', '.klkqwwqklk.', '.klQkwwkQlk.', '.klQqkkqQlk.', '.klQkqqkQlk.', '.klkQqqQklk.', '.kluQQQQulk.',
    '..kkkkkkkk..', '..kIiiiiIk..', '.kIIIIIIIIk.', '.kkkkkkkkkk.']);
  fromRows('pick', [
    '......kkk.......', '....kkiiikk.....', '..kkiiIIIiikk...', '.kiiIkknkkIiik..', 'kiIk..knk..kIik.', 'kIk...knk...kIk.',
    'kk....knk....kk.', '......knk.......', '......knk.......', '......knk.......', '......kNk.......', '......knk.......',
    '......knk.......', '......kNk.......', '......knk.......', '......kkk.......']);
  fromRows('cart', [
    '.....kk..kk.....', '....kyYkkyYk....', '...kyyYYyyYok...', '.kkkkkkkkkkkkkk.', '.knnnnnnnnnnnnk.', '.kniNNNNNNNNink.',
    '..knnnnnnnnnnk..', '..kNNNNNNNNNNk..', '..kkkkkkkkkkkk..', '..klk......klk..', '..kIk......kIk..', '...k........k...']);
  fromRows('bars', [
    '....kkkkkkk.....', '...kwyyyyyYk....', '...kyYYYYYok....', '.kkkkkkkkkkkkkk.', 'kwyyyyYkkwyyyyYk',
    'kyYYYYokkyYYYYok', 'kyYYYYokkyYYYYok', 'kooooookkooooook', 'kkkkkkkkkkkkkkkk']);
  fromRows('tent', [
    '.......kk.......', '......kcCk......', '.....kccCCk.....', '....kcccCCCk....', '...kcccekCCCk...',
    '..kccceekkCCCk..', '.kcccceeekCCCCk.', 'kccccceeeekCCCCk', 'kkkkkkkkkkkkkkkk']);
  fromRows('bulb', [
    '...kkkk...', '..kwqqqk..', '.kwqqqqqk.', '.kqqQQqqk.', '.kqQqqQqk.', '..kqQQqk..', '...kqqk...',
    '...kIIk...', '...kiik...', '...kIIk...', '....kk....']);
  fromRows('spark', ['..s..', '..w..', 'swwws', '..w..', '..s..']);

  // ---- tile patterns for the board (one cell = 40 units, 16 px per tile) ----
  function tile(id, base, mix, seed, pebbles) {
    const R = rng(seed), g = Array.from({ length: 16 }, () => Array(16).fill(base));
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const t = R(); for (const [p, c] of mix) if (t < p) { g[y][x] = c; break; } }
    (pebbles || []).forEach(([x, y, c, d]) => { g[y][x] = c; g[y][x + 1] = c; g[y + 1][x] = d; g[y + 1][x + 1] = d; });
    return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="40" height="40"><g transform="scale(2.5)" shape-rendering="crispEdges">${rects(g)}</g></pattern>`;
  }
  const patterns = tile('dirt', '#563a22', [[.16, '#47301b'], [.26, '#64442a'], [.29, '#3c2817']], 11, [[3, 4, '#7d5a38', '#3c2817'], [11, 10, '#7d5a38', '#3c2817'], [7, 13, '#6e5034', '#3c2817']])
    + tile('floor', '#4b3b37', [[.14, '#56453f'], [.24, '#3f312e']], 5, [[5, 6, '#68564e', '#2c2220'], [12, 11, '#68564e', '#2c2220']]);   // carved tunnel floor (v4.2: same cool brown as the rock, a bit lighter)

  const sym = id => { const s = sprites[id]; return `<symbol id="${id}" viewBox="0 0 ${s.w} ${s.h}" shape-rendering="crispEdges">${rects(s.grid)}</symbol>`; };
  document.body.insertAdjacentHTML('afterbegin',
    `<svg class="sprites" aria-hidden="true" focusable="false"><defs>${patterns}</defs>${Object.keys(sprites).map(sym).join('')}</svg>`);

  // Inline icon at a given pixel scale: ART.icon('lantern', 3, 'cls')
  const icon = (id, scale = 2, cls = '') => { const s = sprites[id]; return `<svg class="px ${cls}" width="${s.w * scale}" height="${s.h * scale}" viewBox="0 0 ${s.w} ${s.h}" aria-hidden="true"><use href="#${id}"/></svg>`; };
  const size = id => [sprites[id].w, sprites[id].h];

  // ---- intro scene: a mine entrance with a lantern, a cart of gold and some tools ----
  function hero() {
    const R = rng(21), W = 160, H = 112; let h = '';
    const block = (x, y, w, hh, c) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${c}"/>`;
    for (let y = 0; y < 84; y += 4) for (let x = 0; x < W; x += 4) h += block(x, y, 4, 4, ['#2e2116', '#3a2a1c', '#47331f', '#33251a'][Math.floor(R() * 4)]);
    for (let y = 84; y < H; y += 4) for (let x = 0; x < W; x += 4) h += block(x, y, 4, 4, ['#563a22', '#47301b', '#64442a', '#563a22'][Math.floor(R() * 4)]);
    h += block(46, 30, 68, 54, '#060403') + block(46, 30, 68, 6, '#120b07');
    for (let y = 84; y < H; y += 2) { const t = (y - 84) / 28, l = 74 - t * 14, r = 86 + t * 14; h += block(Math.round(l), y, 2, 2, '#8e8a84') + block(Math.round(r), y, 2, 2, '#8e8a84'); if (y % 6 === 0) h += block(Math.round(l), y, Math.round(r - l) + 2, 2, '#5a3a20'); }
    h += block(40, 28, 7, 58, '#7a4e28') + block(41, 28, 2, 58, '#b07a45') + block(113, 28, 7, 58, '#7a4e28') + block(114, 28, 2, 58, '#b07a45');
    h += block(34, 22, 92, 8, '#7a4e28') + block(34, 22, 92, 2, '#b07a45') + block(34, 29, 92, 1, K);
    h += `<circle cx="56" cy="52" r="26" fill="#ffb347" opacity=".07" class="glow"/><circle cx="56" cy="52" r="17" fill="#ffb347" opacity=".1" class="glow"/><circle cx="56" cy="52" r="10" fill="#ffd27a" opacity=".14" class="glow"/>`;
    h += block(55, 30, 2, 8, K) + `<g class="sway"><use href="#lantern" x="50" y="37" width="12" height="18"/></g>`;
    h += `<use href="#cart" x="84" y="68" width="32" height="24"/>`;
    h += `<use href="#bars" x="10" y="94" width="24" height="13.5"/><use href="#dynamite" x="132" y="86" width="19.5" height="21"/>`;
    h += `<g transform="rotate(-25 22 82)"><use href="#pick" x="12" y="62" width="22" height="22"/></g>`;
    h += `<use href="#spark" x="114" y="62" width="5" height="5" class="tw"/><use href="#spark" x="88" y="60" width="4" height="4" class="tw d2"/>`;
    return `<svg class="heroart" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" role="img" aria-label="A mine entrance with a lantern and a cart of gold">${h}</svg>`;
  }

  return { icon, size, hero, PAL };
})();

// Fill the art slots in the page.
document.querySelectorAll('[data-icon]').forEach(el => { const [id, sc] = el.dataset.icon.split(':'); el.innerHTML = ART.icon(id, +sc || 2); });
const heroSlot = document.getElementById('heroArt'); if (heroSlot) heroSlot.innerHTML = ART.hero();
