/**
 * スプレッドシートの読み書き（見出しの名前で列を探す）
 */
let memo_ = {};
function resetMemo_() { memo_ = {}; }
function now_() { return Date.now(); }

function ss_() {
  if (memo_.ss) return memo_.ss;
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  memo_.ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  return memo_.ss;
}
function sheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('シート「' + name + '」がありません。メニュー「勤怠管理 > ① 初期設定」を実行してください');
  return sh;
}

/** シートを {headers, idx, rows:[{_row, 見出し: 値}]} で返す（1回の実行の中ではキャッシュ） */
function table_(name) {
  const key = 't:' + name;
  if (memo_[key]) return memo_[key];
  const sh = sheet_(name);
  const lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  const values = lastRow > 0 ? sh.getRange(1, 1, lastRow, lastCol).getValues() : [[]];
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const idx = {};
  headers.forEach(function (h, i) { if (h) idx[h] = i; });
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const v = values[r];
    if (v.every(function (x) { return x === '' || x == null; })) continue;
    const o = { _row: r + 1 };
    headers.forEach(function (h, i) { if (h) o[h] = v[i]; });
    rows.push(o);
  }
  memo_[key] = { sh: sh, headers: headers, idx: idx, rows: rows };
  return memo_[key];
}
function invalidate_(name) { delete memo_['t:' + name]; delete memo_.ctx; }

function colOf_(t, header) {
  if (!(header in t.idx)) throw new Error('シート「' + t.sh.getName() + '」に列「' + header + '」がありません');
  return t.idx[header] + 1;
}

function insert_(name, obj) {
  const t = table_(name);
  const row = t.headers.map(function (h) { return h in obj ? obj[h] : ''; });
  t.sh.appendRow(row);
  invalidate_(name);
  return t.sh.getLastRow();
}

function update_(name, rowNum, patch) {
  const t = table_(name);
  Object.keys(patch).forEach(function (h) {
    t.sh.getRange(rowNum, colOf_(t, h)).setValue(patch[h]);
  });
  invalidate_(name);
}

function deleteRow_(name, rowNum) {
  sheet_(name).deleteRow(rowNum);
  invalidate_(name);
}

function newId_(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase();
}

/* ---------- 値の読み取り ---------- */

/** セルの値 → 'yyyy-MM-dd'（読めなければ ''） */
function keyOf_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  const m = String(v == null ? '' : v).trim().match(/^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
  return m ? m[1] + '-' + pad2_(Number(m[2])) + '-' + pad2_(Number(m[3])) : '';
}
/** セルの値 → 分（読めなければ null） */
function minOf_(v) {
  if (v instanceof Date) return parseHm_(Utilities.formatDate(v, TZ, 'H:mm'));
  return parseHm_(v);
}
function msOf_(v) {
  if (v instanceof Date) return v.getTime();
  const s = String(v || '').trim();
  const m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - JST_OFFSET_MS;
  return null;
}
function str_(v) { return v == null ? '' : String(v).trim(); }
function num_(v, d) { const n = Number(v); return v === '' || v == null || isNaN(n) ? d : n; }
function yes_(v) { return ['する', 'あり', 'はい', 'true', 'TRUE', '○'].indexOf(str_(v)) >= 0 || v === true; }
function list_(v) { return str_(v).split(/[,、，\s]+/).map(function (s) { return s.trim(); }).filter(Boolean); }

/** 'yyyy/MM/dd HH:mm:ss' の文字列（シートに日時を書くとき用） */
function stamp_(ms) {
  const p = jst_(ms);
  return p.y + '/' + pad2_(p.m) + '/' + pad2_(p.d) + ' ' + pad2_(p.hh) + ':' + pad2_(p.mi) + ':' + pad2_(p.ss);
}

/* ---------- 設定 ---------- */

function settings_() {
  if (memo_.settings) return memo_.settings;
  const map = {};
  DEFAULT_SETTINGS.forEach(function (d) { map[d[0]] = d[1]; });
  try {
    table_(SHEETS.SETTINGS).rows.forEach(function (r) {
      const k = str_(r['項目']);
      if (k && str_(r['値']) !== '') map[k] = r['値'];
    });
  } catch (e) { /* 初期設定前 */ }
  memo_.settings = {
    lat: num_(map['会社の緯度'], null),
    lng: num_(map['会社の経度'], null),
    radius: num_(map['打刻できる範囲(m)'], 150),
    maxAccuracy: num_(map['GPSの精度の上限(m)'], 300),
    showDistance: yes_(map['会社からの距離を画面に表示']),
    closingDay: num_(map['締め日'], 20),
    contactLead: num_(map['連絡の期限(始業の何分前)'], 10),
    summaryLead: num_(map['連絡まとめの通知(始業の何分前)'], 5),
    statusLag: num_(map['出勤状況の通知(始業の何分後)'], 1),
    outReminderLag: num_(map['退勤押し忘れのお知らせ(終業の何分後)'], 60),
    lastMinuteDays: num_(map['直前の申請(何日前より後)'], 7),
    purposes: list_(map['外回りの用件']),
    areas: list_(map['外回りのエリア']),
    quotaWarn: num_(map['通数の注意(通)'], 180),
    startKey: keyOf_(map['利用開始日']),
    appUrl: str_(map['画面のURL']).replace(/\/+$/, ''),
    liffId: str_(map['LIFF ID']),
    reportViewers: list_(map['報告書を見られる人(メール)']),
  };
  return memo_.settings;
}
