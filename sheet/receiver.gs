/**
 * Google Apps Script for the Gold Mine game. Setup steps: sheet/SETUP.md
 *  - POST {type:'round', ...}   -> one row in the "data" tab (new columns are added automatically)
 *  - POST {type:'summary', ...} -> one row per game in the "leaderboard" tab (updated if the player adds a name)
 *  - POST {type:'survey', ...}  -> one row per questionnaire in the "survey" tab (updated with every answer)
 *  - GET  ?top=10               -> JSON {top:[{player, session, name, gold}]}, first finished game per device only
 *
 * v2 (built for many simultaneous players): round rows are appended WITHOUT a lock (appendRow is safe
 * when several happen at once) using a cached header; the lock is only taken when a new column must be
 * added to the header, and for leaderboard updates (once or twice per game).
 */
const DATA = 'data', BOARD = 'leaderboard', SURVEY = 'survey';

function doPost(e) {
  try {
    const row = JSON.parse(e.postData.contents);
    const type = row.type || 'round'; delete row.type;
    row.received_at = new Date().toISOString();
    if (type === 'summary') withLock(() => upsertSummary(row));
    else if (type === 'survey') withLock(() => upsertSummary(row, SURVEY));
    else appendRound(row);
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error: ' + err);
  }
}

function doGet(e) {
  const n = Math.min(50, Number((e && e.parameter && e.parameter.top) || 0));
  if (!n) return ContentService.createTextOutput('gold-mine receiver is running');
  const sh = sheet(BOARD), vals = sh.getLastRow() > 1 ? sh.getDataRange().getValues() : [];
  const head = vals.length ? vals[0] : [], col = k => head.indexOf(k);
  const top = vals.slice(1)
    .filter(r => String(r[col('first_session')]).toLowerCase() === 'true')
    .map(r => ({ player: String(r[col('player')]), session: String(r[col('session')]), name: String(r[col('name')] || ''), gold: Number(r[col('gold')]) || 0 }))
    .sort((a, b) => b.gold - a.gold).slice(0, n);
  return ContentService.createTextOutput(JSON.stringify({ top: top })).setMimeType(ContentService.MimeType.JSON);
}

function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function sheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function readHeader(sh) { return sh.getLastRow() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String) : []; }

// add any missing columns to the header (call inside the lock)
function extendHeader(sh, keys) {
  let head = readHeader(sh);
  const missing = keys.filter(k => !head.includes(k));
  if (missing.length) { head = head.concat(missing); sh.getRange(1, 1, 1, head.length).setValues([head]); }
  return head;
}

// store as text so values like JSON lists or "true" are kept exactly
const cell = v => (v === undefined || v === null) ? '' : "'" + String(v);

function appendRound(row) {
  const sh = sheet(DATA), cache = CacheService.getScriptCache(), keys = Object.keys(row);
  let head = JSON.parse(cache.get('dataHeader') || 'null');
  if (!head || keys.some(k => !head.includes(k))) {
    head = readHeader(sh);
    if (keys.some(k => !head.includes(k))) head = withLock(() => extendHeader(sh, keys));   // rare: new columns
    cache.put('dataHeader', JSON.stringify(head), 21600);
  }
  sh.appendRow(head.map(h => cell(row[h])));   // no lock: appendRow is safe with simultaneous writes
}

function upsertSummary(row, name) {
  const sh = sheet(name || BOARD), head = extendHeader(sh, Object.keys(row));
  const vals = sh.getDataRange().getValues(), pc = head.indexOf('player'), sc = head.indexOf('session');
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][pc]) === String(row.player) && String(vals[i][sc]) === String(row.session)) {
      const merged = head.map((h, j) => (row[h] !== undefined && row[h] !== '') ? cell(row[h]) : vals[i][j]);
      sh.getRange(i + 1, 1, 1, head.length).setValues([merged]);
      return;
    }
  }
  sh.appendRow(head.map(h => cell(row[h])));
}
