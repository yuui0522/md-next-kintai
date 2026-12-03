// Google Apps Script のモック（ローカルで全体の流れを確かめるため）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const JST = 9 * 3600 * 1000;
function formatDate(date, tz, fmt) {
  const d = new Date(date.getTime() + JST);
  const p = (n) => String(n).padStart(2, '0');
  return fmt.replace('yyyy', d.getUTCFullYear()).replace('MM', p(d.getUTCMonth() + 1)).replace('dd', p(d.getUTCDate()))
    .replace('HH', p(d.getUTCHours())).replace('H', d.getUTCHours()).replace('mm', p(d.getUTCMinutes())).replace('ss', p(d.getUTCSeconds()));
}

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = this.sh.data[this.r - 1 + i] || []; const o = []; for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined ? '' : v); } out.push(o); } return out; }
  getValue() { return this.getValues()[0][0]; }
  setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
  setValue(v) { this.sh.set(this.r, this.c, v); return this; }
  getSheet() { return this.sh; }
  getRow() { return this.r; } getColumn() { return this.c; } getNumRows() { return this.nr; } getNumColumns() { return this.nc; }
}
['setNumberFormat', 'setFontWeight', 'setFontSize', 'setFontColor', 'setBackground', 'setDataValidation', 'setNote'].forEach((k) => { Range.prototype[k] = function () { return this; }; });

class Sheet {
  constructor(name) { this.name = name; this.data = []; }
  set(r, c, v) { while (this.data.length < r) this.data.push([]); const row = this.data[r - 1]; while (row.length < c) row.push(''); row[c - 1] = v; }
  getName() { return this.name; }
  getLastRow() { for (let i = this.data.length; i > 0; i--) if (this.data[i - 1].some((v) => v !== '' && v != null)) return i; return 0; }
  getLastColumn() { return Math.max(0, ...this.data.map((r) => r.length)); }
  getMaxRows() { return 1000; }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  appendRow(v) { const r = this.getLastRow() + 1; v.forEach((x, j) => this.set(r, j + 1, x)); }
  deleteRow(r) { this.data.splice(r - 1, 1); }
  clear() { this.data = []; }
}
['setFrozenRows', 'setColumnWidth', 'hideColumns'].forEach((k) => { Sheet.prototype[k] = function () { return this; }; });

class Book {
  constructor(id) { this.id = id; this.sheets = []; }
  getId() { return this.id; } getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets; } deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
  setSpreadsheetTimeZone() {}
}

function createGas() {
  const book = new Book('SS1');
  const props = {}, cache = {}, calls = [];
  const ui = { alerts: [], answers: [], Button: { OK: 'OK' }, ButtonSet: { OK: 1, OK_CANCEL: 2 },
    alert(...a) { this.alerts.push(a.join(' | ')); },
    prompt() { const t = this.answers.shift(); return { getSelectedButton: () => 'OK', getResponseText: () => t || '' }; },
    createMenu() { const m = { addItem: () => m, addSeparator: () => m, addToUi: () => m }; return m; } };
  const dv = { requireValueInList: () => dv, setAllowInvalid: () => dv, build: () => ({}) };
  const ctx = {
    console: { log() {}, error: (...a) => { if (process.env.DEBUG) console.error(...a); }, warn() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, getUi: () => ui, newDataValidation: () => dv, flush() {}, create: (n) => { const b = new Book('R' + n); b.insertSheet('Sheet1'); return b; } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); }, getProperties: () => ({ ...props }), deleteProperty: (k) => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ContentService: { createTextOutput: (s) => ({ text: s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    Utilities: { formatDate, getUuid: () => crypto.randomUUID(), computeDigest: (a, s) => [...crypto.createHash('sha256').update(s).digest()], base64EncodeWebSafe: (b) => Buffer.from(b).toString('base64url'), DigestAlgorithm: { SHA_256: 1 } },
    UrlFetchApp: {
      fetch(url, opt = {}) {
        let body = null;
        if (typeof opt.payload === 'string') { try { body = JSON.parse(opt.payload); } catch (e) { body = opt.payload; } } else body = opt.payload;
        calls.push({ url, method: opt.method || 'get', body });
        let res = {};
        if (url.includes('/oauth2/v2.1/verify')) {
          const t = body.id_token;
          if (!t.startsWith('tok-')) return { getResponseCode: () => 400, getContentText: () => '{}' };
          res = { sub: t.slice(4) };
        } else if (url === 'https://api.line.me/v2/bot/richmenu') res = { richMenuId: 'rm-' + body.name };
        else if (url.includes('/quota/consumption')) res = { totalUsage: ctx.__quota || 10 };
        else if (url.endsWith('/quota')) res = { type: 'limited', value: 200 };
        else if (url.endsWith('/info')) res = { displayName: 'MD NEXT勤怠' };
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(res), getBlob: () => ({ getBytes: () => [1], setName() { return this; } }) };
      },
    },
    ScriptApp: { getProjectTriggers: () => [], getOAuthToken: () => 'x', newTrigger: () => { const t = { timeBased: () => t, everyMinutes: () => t, forSpreadsheet: () => t, onEdit: () => t, create: () => t }; return t; } },
    DriveApp: {},
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'gas');
  const src = fs.readdirSync(dir).filter((f) => f.endsWith('.gs')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  vm.runInContext(src, ctx, { filename: 'gas.js' });
  return { ctx, book, props, cache, calls, ui };
}

module.exports = { createGas };
