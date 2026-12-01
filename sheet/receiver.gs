/**
 * Google Apps Script: receives one game round per request and adds it as a row to the sheet "data".
 * New columns are added to the header automatically, so the game can log new measures without
 * changing this script. Setup steps: sheet/SETUP.md
 */
const SHEET_NAME = 'data';

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);                                     // several players at once: one write at a time
  try {
    const row = JSON.parse(e.postData.contents);
    row.received_at = new Date().toISOString();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    let header = sh.getLastRow() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    const missing = Object.keys(row).filter(k => !header.includes(k));
    if (missing.length) {
      header = header.concat(missing);
      sh.getRange(1, 1, 1, header.length).setValues([header]);
    }
    // store everything as text so values like JSON lists or "true" are kept exactly
    sh.appendRow(header.map(h => (row[h] === undefined || row[h] === null) ? '' : "'" + String(row[h])));
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error: ' + err);
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return ContentService.createTextOutput('overthinking-maze receiver is running');
}
