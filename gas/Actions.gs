/**
 * 打刻・連絡・申請・承認・修正（LINEの画面とトークの両方から使う処理）
 * どの処理も、最後に「結果」をオブジェクトで返す。失敗は userError_ で、画面に出す文を投げる。
 */

function userError_(msg) { const e = new Error(msg); e.userFacing = true; return e; }
function nowHm_(nowMs) { return hmText_(minOfDay_(nowMs)); }

/* ---------- 勤怠シートの書き込みと記録 ---------- */

function writeAtt_(m, key, patch, nowMs) {
  const ctx = loadCtx_();
  const a = ctx.att[m.id + '|' + key];
  const row = Object.assign({}, patch, { '更新日時': stamp_(nowMs) });
  if (a) update_(SHEETS.ATT, a.row, row);
  else insert_(SHEETS.ATT, Object.assign({ '日付': slashDate_(key), '社員ID': m.id, '名前': m.name }, row));
  markDirty_(m.id);
}

function logChange_(byName, m, key, item, before, after, method, nowMs) {
  insert_(SHEETS.CHANGES, { '日時': stamp_(nowMs), '変更者': byName, '社員ID': m.id, '名前': m.name, '対象日': slashDate_(key), '項目': item, '変更前': before == null ? '' : before, '変更後': after == null ? '' : after, '方法': method });
}

function logPunch_(m, kind, dist, acc, result, nowMs) {
  insert_(SHEETS.PUNCHLOG, { '日時': stamp_(nowMs), '社員ID': m.id, '名前': m.name, '種類': kind, '会社からの距離(m)': dist == null ? '' : dist, 'GPSの精度(m)': acc == null ? '' : Math.round(acc), '結果': result });
}

/* ---------- 出勤（GPS） ---------- */

function locate_(lat, lng, acc) {
  const s = settings_();
  if (s.lat == null || s.lng == null) throw userError_('会社の位置がまだ設定されていません。管理者に連絡してください');
  lat = Number(lat); lng = Number(lng); acc = Number(acc);
  if (isNaN(lat) || isNaN(lng)) throw userError_('位置が取れませんでした');
  const dist = distanceM_(lat, lng, s.lat, s.lng);
  return { dist: dist, acc: acc, poor: !(acc <= s.maxAccuracy), inRange: dist <= s.radius };
}

/** 出勤画面を開いたときの確認（記録はしない） */
function checkLocation_(m, lat, lng, acc, nowMs) {
  const ctx = loadCtx_(), key = dateKey_(nowMs);
  const loc = locate_(lat, lng, acc);
  const a = ctx.att[m.id + '|' + key];
  const plan = dayPlan_(ctx, m, key);
  return {
    inRange: loc.inRange && !loc.poor, poor: loc.poor, distance: ctx.settings.showDistance ? loc.dist : null,
    already: a && a.in != null ? hmText_(a.in) : null, now: nowHm_(nowMs), start: plan.effStart != null ? hmText_(plan.effStart) : null, workday: plan.workday,
  };
}

function clockIn_(m, lat, lng, acc, nowMs) {
  const ctx = loadCtx_(), key = dateKey_(nowMs);
  const loc = locate_(lat, lng, acc);
  if (loc.poor) { logPunch_(m, '出勤', loc.dist, loc.acc, '精度不足', nowMs); throw userError_('位置のずれが大きいため打刻できませんでした。少し待ってから「もう一度確認」を押してください'); }
  if (!loc.inRange) { logPunch_(m, '出勤', loc.dist, loc.acc, '範囲外', nowMs); throw userError_('会社に着いてから押してください'); }
  const a = ctx.att[m.id + '|' + key];
  if (a && a.in != null) return Object.assign(clockInResult_(m, key, nowMs), { already: true });
  logPunch_(m, '出勤', loc.dist, loc.acc, '記録', nowMs);
  writeAtt_(m, key, { '出勤': nowHm_(nowMs), '出勤の方法': 'GPS', '会社からの距離(m)': loc.dist, 'GPSの精度(m)': Math.round(loc.acc) }, nowMs);
  return clockInResult_(m, key, nowMs);
}

function clockInResult_(m, key, nowMs) {
  resetCtx_();
  const ctx = loadCtx_();
  const r = evalDay_(ctx, m, key, nowMs);
  const period = periodOf_(key, ctx.settings.closingDay);
  let count = 0;
  eachDay_(period.from, key, function (k) { const x = evalDay_(ctx, m, k, nowMs); if (x.lateMin > 0 && x.lateType !== '遅延') count++; });
  return { key: key, in: hmText_(r.in), lateMin: r.lateType === '遅延' ? 0 : r.lateMin, lateType: r.lateType, delay: r.lateType === '遅延', holidayWork: r.holidayWork, lateCount: count };
}

function resetCtx_() { delete memo_.ctx; Object.keys(SHEETS).forEach(function (k) { delete memo_['t:' + SHEETS[k]]; }); }

/** 出勤画面から「位置が取れない」→ 押した時刻で打刻の申請 */
function punchRequestNow_(m, nowMs) {
  return submitRequest_(m, { type: REQ_TYPES.PUNCH, date: dateKey_(nowMs), which: '出勤', time: nowHm_(nowMs), reason: '位置が取れない' }, nowMs);
}

/* ---------- 退勤 ---------- */

function clockOut_(m, nowMs) {
  const ctx = loadCtx_(), key = dateKey_(nowMs);
  const dept = ctx.depts[m.dept];
  if (!dept || !dept.needOut) throw userError_('この部署は退勤の打刻はありません');
  const a = ctx.att[m.id + '|' + key];
  if (!a || a.in == null) throw userError_('今日の出勤の記録がありません。先に「出勤」を押してください');
  if (a.out != null) return { already: true, out: hmText_(a.out) };
  writeAtt_(m, key, { '退勤': nowHm_(nowMs) }, nowMs);
  logPunch_(m, '退勤', null, null, '記録', nowMs);
  resetCtx_();
  const r = evalDay_(loadCtx_(), m, key, nowMs);
  return { out: hmText_(r.out), in: hmText_(r.in), otMin: r.otMin, otReq: r.otReq ? r.otReq.len : null, early: r.early };
}

/** 押し忘れのお知らせから「17:00に帰りました」 */
function outFix_(m, key, nowMs) {
  const ctx = loadCtx_();
  const a = ctx.att[m.id + '|' + key];
  if (!a || a.in == null) throw userError_('出勤の記録がありません');
  if (a.out != null) return { already: true, out: hmText_(a.out) };
  const plan = dayPlan_(ctx, m, key), ot = ctx.otReqs[m.id + '|' + key];
  const t = ot ? ot.end : plan.effEnd;
  writeAtt_(m, key, { '退勤': hmText_(t), 'メモ': (a.memo ? a.memo + '／' : '') + '退勤押し忘れ（お知らせから入力）' }, nowMs);
  logChange_(m.name, m, key, '退勤', '', hmText_(t), 'お知らせから入力', nowMs);
  return { out: hmText_(t) };
}

/* ---------- 連絡（遅刻・外回り・休み・早退） ---------- */

function submitContact_(m, d, nowMs) {
  const ctx = loadCtx_(), today = dateKey_(nowMs);
  const key = d.date || today;
  if (key !== today && key !== addDaysKey_(today, 1)) throw userError_('連絡できるのは今日と明日の分です');
  const plan = dayPlan_(ctx, m, key);
  const row = { '連絡ID': newId_('C'), '送信日時': stamp_(nowMs), '社員ID': m.id, '名前': m.name, '対象日': slashDate_(key), '種類': d.type, '状態': '有効' };
  if (d.type === CONTACT_TYPES.LATE) {
    if ([LATE_REASONS.DELAY, LATE_REASONS.OTHER].indexOf(d.reason) < 0) throw userError_('理由を選んでください');
    if (parseHm_(d.eta) == null) throw userError_('到着予定の時刻を入れてください');
    Object.assign(row, { '理由': d.reason, '理由の詳細': str_(d.detail), '到着予定': d.eta });
  } else if (d.type === CONTACT_TYPES.OUTSIDE) {
    if (!str_(d.customer)) throw userError_('お客様名を入れてください');
    if (!str_(d.purpose)) throw userError_('用件を選んでください');
    if (d.ret !== '今日は戻らない' && parseHm_(d.ret) == null) throw userError_('戻りの時刻を選んでください');
    Object.assign(row, { 'お客様名': d.customer, '用件': d.purpose, 'エリア': str_(d.area), '戻り': d.ret });
  } else if (d.type === CONTACT_TYPES.ABSENT) {
    if (['1日', '午前', '午後'].indexOf(d.range) < 0) throw userError_('休む範囲を選んでください');
    if (!d.reason) throw userError_('理由を選んでください');
    if (d.reason === 'その他' && !str_(d.detail)) throw userError_('理由を入れてください');
    if (d.paid) {
      const need = d.range === '1日' ? 1 : 0.5, st = leaveStatus_(ctx, m, key);
      if (st.available - st.pending < need) throw userError_('有給の残りが足りません（残り' + st.available + '日' + (st.pending ? '、うち申請中' + st.pending + '日' : '') + '）');
    }
    Object.assign(row, { '範囲': d.range, '理由': d.reason, '理由の詳細': str_(d.detail), '有給': d.paid ? '使う' : '使わない' });
  } else if (d.type === CONTACT_TYPES.EARLY) {
    if (key !== today) throw userError_('早退の連絡は当日だけです');
    if (!d.reason) throw userError_('理由を選んでください');
    const t = minOfDay_(nowMs);
    const half = plan.pmStart != null && t < plan.pmStart;
    if (half && d.paid) {
      const st = leaveStatus_(ctx, m, key);
      if (st.available - st.pending < 0.5) throw userError_('有給の残りが足りません');
    }
    Object.assign(row, { '理由': d.reason, '理由の詳細': str_(d.detail), '時刻': hmText_(t), '有給': half ? (d.paid ? '使う' : '使わない') : '' });
    const dept = ctx.depts[m.dept], a = ctx.att[m.id + '|' + key];
    if (dept && dept.needOut && a && a.in != null && a.out == null) writeAtt_(m, key, { '退勤': hmText_(t) }, nowMs);
  } else {
    throw userError_('連絡の種類が正しくありません');
  }
  insert_(SHEETS.CONTACTS, row);
  markDirty_(m.id);
  const deadline = plan.effStart != null ? plan.effStart - ctx.settings.contactLead : null;
  return { type: d.type, date: key, afterDeadline: key === today && deadline != null && minOfDay_(nowMs) > deadline, deadline: deadline != null ? hmText_(deadline) : null };
}

/* ---------- 申請（休み・打刻・残業） ---------- */

function approverOf_(ctx, m, type) {
  if (type !== REQ_TYPES.LEAVE) return { name: ROLE.ADMIN, members: owners_(ctx) };
  const dept = ctx.depts[m.dept];
  const name = dept ? dept.approver : ROLE.ADMIN;
  const who = ctx.members.find(function (x) { return x.name === name && x.status === STATUS.ACTIVE; });
  if (name === ROLE.ADMIN || !who || who.id === m.id) return { name: ROLE.ADMIN, members: owners_(ctx) };
  return { name: who.name, members: [who] };
}

function submitRequest_(m, d, nowMs) {
  const ctx = loadCtx_(), s = ctx.settings, today = dateKey_(nowMs);
  const row = { '申請ID': newId_('R'), '申請日時': stamp_(nowMs), '社員ID': m.id, '名前': m.name, '種類': d.type, '状態': REQ_STATUS.PENDING };
  let summary;
  if (d.type === REQ_TYPES.LEAVE) {
    const t = LEAVE_TYPES[d.kind];
    if (!t) throw userError_('休みの種類を選んでください');
    const from = d.from, to = d.to || d.from;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw userError_('日付を選んでください');
    if (from <= today) throw userError_('今日の休みは「連絡」→「今日休みます」から送ってください');
    if (to < from || diffDays_(from, to) > 31) throw userError_('日付の範囲が正しくありません');
    if (t.part !== 'full' && from !== to) throw userError_('半休は1日ずつ申請してください');
    const days = [];
    eachDay_(from, to, function (k) { if (basePlan_(ctx, m, k).workday) days.push(k); });
    if (!days.length) throw userError_('選んだ日はすべてお休みの日です');
    const last = diffDays_(today, from) < s.lastMinuteDays;
    if ((last || d.kind === 'その他') && !str_(d.reason)) throw userError_(last ? '直前の申請なので、理由を入れてください' : '理由を入れてください');
    const clash = ctx.reqs.find(function (q) { return q.id === m.id && q.type === REQ_TYPES.LEAVE && (q.status === REQ_STATUS.PENDING || q.status === REQ_STATUS.OK) && q.from <= to && q.to >= from && !(LEAVE_TYPES[q.content] && LEAVE_TYPES[q.content].part !== 'full' && t.part !== 'full' && LEAVE_TYPES[q.content].part !== t.part); });
    if (clash) throw userError_(mdw_(clash.from) + 'はすでに「' + clash.content + '」を申請しています（' + clash.status + '）');
    if (t.paid) {
      const st = leaveStatus_(ctx, m, from);
      const need = t.paid * days.length;
      if (st.available - st.pending < need) throw userError_('有給の残りが足りません（' + slashDate_(from) + '時点で残り' + st.available + '日' + (st.pending ? '、うち申請中' + st.pending + '日' : '') + '）');
    }
    Object.assign(row, { '開始日': slashDate_(from), '終了日': slashDate_(to), '内容': d.kind, '理由': str_(d.reason), '直前': last ? '直前' : '' });
    summary = d.kind + '\n' + mdw_(from) + (to !== from ? '〜' + mdw_(to) + '（' + days.length + '日）' : '') + (last ? '\n⚠️ 直前の申請' : '') + (d.reason ? '\n理由：' + d.reason : '');
  } else if (d.type === REQ_TYPES.PUNCH) {
    const key = d.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '') || key > today || diffDays_(key, today) > 31) throw userError_('日付が正しくありません（過去1か月まで）');
    if (['出勤', '退勤'].indexOf(d.which) < 0) throw userError_('出勤か退勤かを選んでください');
    if (parseHm_(d.time) == null) throw userError_('時刻を入れてください');
    if (!str_(d.reason)) throw userError_('理由を入れてください');
    Object.assign(row, { '開始日': slashDate_(key), '終了日': slashDate_(key), '内容': d.which, '時刻': d.time, '理由': d.reason });
    summary = mdw_(key) + ' ' + d.which + ' ' + d.time + '\n理由：' + d.reason;
  } else if (d.type === REQ_TYPES.OT) {
    const dept = ctx.depts[m.dept];
    if (!dept || !dept.ot) throw userError_('この部署は残業申請はありません');
    const key = d.date, a = parseHm_(d.start), b = parseHm_(d.end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '') || key < addDaysKey_(today, -7) || key > addDaysKey_(today, 14)) throw userError_('日付が正しくありません');
    if (a == null || b == null || b <= a || a % 15 || b % 15) throw userError_('時間は15分単位で入れてください（例：17:00〜17:30）');
    if (!str_(d.reason)) throw userError_('内容を入れてください');
    const dup = ctx.reqs.find(function (q) { return q.id === m.id && q.type === REQ_TYPES.OT && q.from === key && (q.status === REQ_STATUS.PENDING || q.status === REQ_STATUS.OK); });
    if (dup) throw userError_(mdw_(key) + 'の残業はすでに申請しています（' + dup.status + '）');
    Object.assign(row, { '開始日': slashDate_(key), '終了日': slashDate_(key), '内容': d.start + '-' + d.end, '理由': d.reason });
    summary = mdw_(key) + ' ' + d.start + '〜' + d.end + '（' + (b - a) + '分）\n内容：' + d.reason;
  } else {
    throw userError_('申請の種類が正しくありません');
  }
  const ap = approverOf_(ctx, m, d.type);
  row['承認者'] = ap.name;
  insert_(SHEETS.REQS, row);
  const text = '【' + d.type + 'の申請】\n' + m.name + '（' + m.dept + '）\n' + summary;
  ap.members.forEach(function (x) {
    push_(x.uid, confirmTpl_(d.type + 'の申請：' + m.name, text,
      pb_('承認', 'a=dec&id=' + row['申請ID'] + '&v=ok', '承認'),
      pb_(d.type === REQ_TYPES.LEAVE ? '別の日に' : '承認しない', 'a=dec&id=' + row['申請ID'] + '&v=' + (d.type === REQ_TYPES.LEAVE ? 'alt' : 'ng'), d.type === REQ_TYPES.LEAVE ? '別の日にしてほしい' : '承認しない')));
  });
  return { id: row['申請ID'], approver: ap.name, summary: summary };
}

function cancelRequest_(m, rid, nowMs) {
  const q = loadCtx_().reqs.find(function (x) { return x.rid === rid; });
  if (!q || q.id !== m.id) throw userError_('申請が見つかりません');
  if (q.status === REQ_STATUS.OK) throw userError_('承認済みの申請は取り消せません。管理者に連絡してください');
  if (q.status !== REQ_STATUS.PENDING) throw userError_('この申請はすでに「' + q.status + '」です');
  update_(SHEETS.REQS, q.row, { '状態': REQ_STATUS.CANCEL, '処理者': m.name, '処理日時': stamp_(nowMs) });
  return { ok: true };
}

function canDecide_(who, q) {
  if (who.isAdmin) return true;
  return who.role === ROLE.CHIEF && q.approver === who.name;
}

/** 承認・別の日に・承認しない */
function decide_(who, rid, v, nowMs) {
  const ctx = loadCtx_();
  const q = ctx.reqs.find(function (x) { return x.rid === rid; });
  if (!q) throw userError_('申請が見つかりません');
  if (!canDecide_(who, q)) throw userError_('この申請を処理する権限がありません');
  if (q.status !== REQ_STATUS.PENDING) throw userError_(q.name + 'さんのこの申請は、すでに「' + q.status + '」です' + (q.by ? '（' + q.by + '）' : ''));
  const status = v === 'ok' ? REQ_STATUS.OK : v === 'alt' ? REQ_STATUS.ALT : REQ_STATUS.NG;
  update_(SHEETS.REQS, q.row, { '状態': status, '処理者': who.name, '処理日時': stamp_(nowMs) });
  const m = ctx.membersById[q.id];
  if (m && status === REQ_STATUS.OK && q.type === REQ_TYPES.PUNCH) {
    const a = ctx.att[m.id + '|' + q.from];
    const before = a ? (q.content === '出勤' ? a.in : a.out) : null;
    writeAtt_(m, q.from, q.content === '出勤' ? { '出勤': hmText_(q.time), '出勤の方法': '申請（承認）' } : { '退勤': hmText_(q.time) }, nowMs);
    logChange_(who.name, m, q.from, q.content, hmText_(before), hmText_(q.time), '打刻の申請（承認）', nowMs);
  }
  if (m) markDirty_(m.id);
  const what = q.type === REQ_TYPES.LEAVE ? q.content + '\n' + mdw_(q.from) + (q.to !== q.from ? '〜' + mdw_(q.to) : '')
    : q.type === REQ_TYPES.PUNCH ? mdw_(q.from) + ' ' + q.content + ' ' + hmText_(q.time) : mdw_(q.from) + ' 残業 ' + q.content.replace('-', '〜');
  const head = status === REQ_STATUS.OK ? '✅ ' + q.type + 'の申請が承認されました' : status === REQ_STATUS.ALT ? '🔁 ' + q.type + 'の申請：別の日にしてほしいとのことです' : '❌ ' + q.type + 'の申請は承認されませんでした';
  if (m && m.uid) push_(m.uid, head + '\n' + what + (status === REQ_STATUS.OK ? '' : '\n' + who.name + 'さんに相談してください'));
  return { status: status, name: q.name, what: what };
}

/* ---------- 管理者の修正 ---------- */

function editTime_(who, m, key, field, value, method, nowMs) {
  if (['出勤', '退勤'].indexOf(field) < 0) throw userError_('直せるのは出勤と退勤です');
  const v = str_(value);
  if (v && parseHm_(v) == null) throw userError_('「17:05」のように入力してください');
  const ctx = loadCtx_();
  const a = ctx.att[m.id + '|' + key];
  const before = a ? hmText_(field === '出勤' ? a.in : a.out) : '';
  const after = v ? hmText_(parseHm_(v)) : '';
  if (before === after) return { unchanged: true };
  const patch = {}; patch[field] = after;
  if (field === '出勤' && after) patch['出勤の方法'] = '修正';
  writeAtt_(m, key, patch, nowMs);
  logChange_(who, m, key, field, before, after, method || '修正', nowMs);
  return { before: before, after: after };
}
