/**
 * 日付・時刻・距離の計算（GASのAPIを使わない純粋な関数だけ）
 * 日本時間（UTC+9、サマータイムなし）で計算する。
 * 日付は 'yyyy-MM-dd' の文字列（このファイルでは「キー」と呼ぶ）、時刻は 0時からの分で扱う。
 */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MIN_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function jst_(ms) {
  const d = new Date(ms + JST_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mi: d.getUTCMinutes(), ss: d.getUTCSeconds(), dow: d.getUTCDay() };
}
function pad2_(n) { return (n < 10 ? '0' : '') + n; }

/** タイムスタンプ → 'yyyy-MM-dd' */
function dateKey_(ms) { const p = jst_(ms); return p.y + '-' + pad2_(p.m) + '-' + pad2_(p.d); }
/** 'yyyy-MM-dd' → その日の0:00のタイムスタンプ */
function dayStartMs_(key) { const a = String(key).split('-').map(Number); return Date.UTC(a[0], a[1] - 1, a[2]) - JST_OFFSET_MS; }
function addDaysKey_(key, n) { return dateKey_(dayStartMs_(key) + n * DAY_MS); }
function dowOfKey_(key) { return jst_(dayStartMs_(key)).dow; }
function diffDays_(a, b) { return Math.round((dayStartMs_(b) - dayStartMs_(a)) / DAY_MS); }

/** 月を足す（月末はその月の最終日に合わせる） */
function addMonthsKey_(key, n) {
  const a = key.split('-').map(Number);
  let y = a[0], m = a[1] - 1 + n;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return y + '-' + pad2_(m + 1) + '-' + pad2_(Math.min(a[2], last));
}

/** タイムスタンプ → 0時からの分（日本時間） */
function minOfDay_(ms) { const p = jst_(ms); return p.hh * 60 + p.mi; }
/** 'H:mm' → 分。不正なら null */
function parseHm_(s) {
  const m = String(s == null ? '' : s).trim().replace('：', ':').match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h > 47 || mi > 59 ? null : h * 60 + mi;
}
/** 分 → 'H:mm' */
function hmText_(min) { if (min == null) return ''; return Math.floor(min / 60) + ':' + pad2_(min % 60); }
/** 分の長さ → '1:05' */
function durText_(min) { min = Math.max(0, Math.round(min || 0)); return Math.floor(min / 60) + ':' + pad2_(min % 60); }
/** '12/4（金）' */
function mdw_(key) { const p = jst_(dayStartMs_(key)); return p.m + '/' + p.d + '（' + WEEKDAYS[p.dow] + '）'; }
function slashDate_(key) { return key ? key.replace(/-/g, '/') : ''; }

/** 締め日から、その日が入る期間 {from, to}（例：締め日20 → 21日〜翌月20日） */
function periodOf_(key, closingDay) {
  const cd = Math.min(28, Number(closingDay) || 20);
  const a = key.split('-').map(Number);
  const first = a[0] + '-' + pad2_(a[1]) + '-01';
  const endMonth = a[2] > cd ? addMonthsKey_(first, 1) : first;
  const to = endMonth.slice(0, 8) + pad2_(cd);
  const from = addDaysKey_(addMonthsKey_(endMonth, -1).slice(0, 8) + pad2_(cd), 1);
  return { from: from, to: to };
}
function eachDay_(from, to, fn) { for (let k = from; k <= to; k = addDaysKey_(k, 1)) fn(k); }

/** 2点間の距離（m） */
function distanceM_(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/* ---------- 有給（労働基準法 第39条） ---------- */
const LAW_GRANT_DAYS = [10, 11, 12, 14, 16, 18, 20];

/** 入社日から until までに来る付与日と日数（通常の労働者：週5日以上または週30時間以上） */
function lawGrants_(joinKey, untilKey) {
  const out = [];
  if (!joinKey) return out;
  for (let i = 0; ; i++) {
    const key = addMonthsKey_(joinKey, 6 + 12 * i);
    if (key > untilKey) break;
    out.push({ date: key, days: LAW_GRANT_DAYS[Math.min(i, LAW_GRANT_DAYS.length - 1)], index: i });
  }
  return out;
}
/** 有給が消える日（付与から2年の前日まで使える） */
function expiryKey_(grantKey) { return addDaysKey_(addMonthsKey_(grantKey, 24), -1); }

/**
 * 消える日が早い分から使う（先入れ先出し）。
 * grants: [{id, date, days, preUsed}]  usages: [{key, days, ref}]
 * 戻り値: {grants:[{...grant, expiry, used, remaining}], unallocated:[usage...]}
 */
function allocateLeave_(grants, usages) {
  const gs = grants.map(function (g) {
    const pre = Number(g.preUsed) || 0;
    return Object.assign({}, g, { expiry: g.expiry || expiryKey_(g.date), used: pre, remaining: Number(g.days) - pre, uses: [] });
  }).sort(function (a, b) { return a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0; });
  const unallocated = [];
  usages.slice().sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; }).forEach(function (u) {
    let need = Number(u.days);
    gs.forEach(function (g) {
      if (need <= 0 || g.remaining <= 0 || g.date > u.key || g.expiry < u.key) return;
      const take = Math.min(need, g.remaining);
      g.remaining -= take; g.used += take; need -= take;
      g.uses.push({ key: u.key, days: take, ref: u.ref });
    });
    if (need > 0) unallocated.push(Object.assign({}, u, { days: need }));
  });
  return { grants: gs, unallocated: unallocated };
}
/** asOf の時点で使える残り日数 */
function availableAt_(alloc, asOfKey) {
  return alloc.grants.reduce(function (s, g) { return g.date <= asOfKey && g.expiry >= asOfKey ? s + g.remaining : s; }, 0);
}
