/**
 * Google Apps Script for the Gold Mine game. Setup steps: sheet/SETUP.md
 *  - POST {type:'round', ...}   -> one row in the "data" tab (new columns are added automatically)
 *  - POST {type:'summary', ...} -> one row per game in the "leaderboard" tab (updated if the player adds a name)
 *  - GET  ?top=10               -> JSON {top:[{player, session, name, gold}]}, first game per device only
 */
const DATA = 'data', BOARD = 'leaderboard';

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);                                     // several players at once: one write at a time
  try {
    const row = JSON.parse(e.postData.contents);
    const type = row.type || 'round'; delete row.type;
    row.received_at = new Date().toISOString();
    if (type === 'summary') upsertSummary(row); else appendRow(sheet(DATA), row);
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error: ' + err);
  } finally {
    lock.releaseLock();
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

function sheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function header(sh, keys) {
  let head = sh.getLastRow() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
  const missing = keys.filter(k => !head.includes(k));
  if (missing.length) { head = head.concat(missing); sh.getRange(1, 1, 1, head.length).setValues([head]); }
  return head;
}

// store as text so values like JSON lists or "true" are kept exactly
const cell = v => (v === undefined || v === null) ? '' : "'" + String(v);

function appendRow(sh, row) {
  const head = header(sh, Object.keys(row));
  sh.appendRow(head.map(h => cell(row[h])));
}

function upsertSummary(row) {
  const sh = sheet(BOARD), head = header(sh, Object.keys(row));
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
