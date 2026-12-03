/**
 * データの読み込みと「1日の判定」
 * シートの内容をまとめて ctx に読み込み、メンバーごと・日付ごとに
 * 予定（始業・終業・休み）と結果（出勤・遅刻・残業・確認が必要な印）を計算する。
 */

function loadCtx_() {
  if (memo_.ctx) return memo_.ctx;
  const ctx = { settings: settings_(), depts: {}, members: [], membersById: {}, membersByUid: {}, holidays: [], att: {}, contacts: {}, contactList: [], reqs: [], leaveReqs: {}, otReqs: {}, grants: [] };

  table_(SHEETS.DEPTS).rows.forEach(function (r) {
    const name = str_(r['部署']);
    if (!name) return;
    ctx.depts[name] = {
      name: name,
      offDays: list_(r['休みの曜日']).map(function (s) { return WEEKDAYS.indexOf(s.replace(/曜日?$/, '')); }).filter(function (i) { return i >= 0; }),
      start: minOf_(r['始業']), end: minOf_(r['終業']), pmStart: minOf_(r['午後の開始']),
      needOut: yes_(r['退勤の打刻']), outReminder: yes_(r['退勤押し忘れのお知らせ']), ot: yes_(r['残業申請']),
      approver: str_(r['休み申請の承認者']) || ROLE.ADMIN,
    };
  });

  table_(SHEETS.MEMBERS).rows.forEach(function (r) {
    const m = {
      row: r._row, id: str_(r['社員ID']), name: str_(r['名前']), dept: str_(r['部署']), role: str_(r['権限']) || ROLE.MEMBER,
      joinKey: keyOf_(r['入社日']), status: str_(r['状態']) || STATUS.ACTIVE, uid: str_(r['LINEユーザーID']), code: str_(r['招待コード']),
      ind: { from: keyOf_(r['個別勤務の開始日']), to: keyOf_(r['個別勤務の終了日']), start: minOf_(r['個別勤務の始業']), end: minOf_(r['個別勤務の終業']) },
      regKey: keyOf_(r['登録日']), retireKey: keyOf_(r['退職日']), memo: str_(r['メモ']),
    };
    if (!m.id || !m.name) return;
    m.isAdmin = m.role === ROLE.ADMIN || m.role === ROLE.OWNER;
    m.isOwner = m.role === ROLE.OWNER;
    ctx.members.push(m);
    ctx.membersById[m.id] = m;
    if (m.uid) ctx.membersByUid[m.uid] = m;
  });

  table_(SHEETS.HOLIDAYS).rows.forEach(function (r) {
    const from = keyOf_(r['開始日']);
    if (!from) return;
    ctx.holidays.push({ name: str_(r['名前']) || '休日', from: from, to: keyOf_(r['終了日']) || from, target: str_(r['対象']) || '全員' });
  });

  table_(SHEETS.ATT).rows.forEach(function (r) {
    const key = keyOf_(r['日付']), id = str_(r['社員ID']);
    if (!key || !id) return;
    ctx.att[id + '|' + key] = {
      row: r._row, key: key, id: id, in: minOf_(r['出勤']), out: minOf_(r['退勤']), method: str_(r['出勤の方法']),
      dist: num_(r['会社からの距離(m)'], null), acc: num_(r['GPSの精度(m)'], null), memo: str_(r['メモ']),
    };
  });

  table_(SHEETS.CONTACTS).rows.forEach(function (r) {
    if (str_(r['状態']) === '取消') return;
    const c = {
      row: r._row, cid: str_(r['連絡ID']), sentMs: msOf_(r['送信日時']), id: str_(r['社員ID']), name: str_(r['名前']), key: keyOf_(r['対象日']),
      type: str_(r['種類']), reason: str_(r['理由']), detail: str_(r['理由の詳細']), eta: minOf_(r['到着予定']),
      customer: str_(r['お客様名']), purpose: str_(r['用件']), area: str_(r['エリア']), ret: str_(r['戻り']),
      range: str_(r['範囲']) || '1日', paid: str_(r['有給']) === '使う', time: minOf_(r['時刻']),
    };
    if (!c.key || !c.id) return;
    c.sentKey = c.sentMs != null ? dateKey_(c.sentMs) : c.key;
    c.sentMin = c.sentKey < c.key ? -1 : (c.sentMs != null ? minOfDay_(c.sentMs) : 0);
    (ctx.contacts[c.id + '|' + c.key] = ctx.contacts[c.id + '|' + c.key] || []).push(c);
    ctx.contactList.push(c);
  });

  table_(SHEETS.REQS).rows.forEach(function (r) {
    const q = {
      row: r._row, rid: str_(r['申請ID']), ms: msOf_(r['申請日時']), id: str_(r['社員ID']), name: str_(r['名前']), type: str_(r['種類']),
      from: keyOf_(r['開始日']), to: keyOf_(r['終了日']) || keyOf_(r['開始日']), content: str_(r['内容']), time: minOf_(r['時刻']),
      reason: str_(r['理由']), last: str_(r['直前']) === '直前', approver: str_(r['承認者']), status: str_(r['状態']),
      by: str_(r['処理者']), at: msOf_(r['処理日時']),
    };
    if (!q.rid) return;
    ctx.reqs.push(q);
    if (q.status !== REQ_STATUS.OK) return;
    if (q.type === REQ_TYPES.LEAVE) (ctx.leaveReqs[q.id] = ctx.leaveReqs[q.id] || []).push(q);
    if (q.type === REQ_TYPES.OT) {
      const t = q.content.split('-').map(parseHm_);
      if (t[0] != null && t[1] != null) ctx.otReqs[q.id + '|' + q.from] = { start: t[0], end: t[1], len: t[1] - t[0], req: q };
    }
  });

  table_(SHEETS.GRANTS).rows.forEach(function (r) {
    const date = keyOf_(r['付与日']);
    if (!date) return;
    ctx.grants.push({
      row: r._row, gid: str_(r['付与ID']), id: str_(r['社員ID']), date: date, days: num_(r['日数'], 0),
      expiry: keyOf_(r['消える日']) || expiryKey_(date), preUsed: num_(r['開始前に使った日数'], 0), kind: str_(r['区分']), memo: str_(r['メモ']),
    });
  });

  memo_.ctx = ctx;
  return ctx;
}

/* ---------- 予定 ---------- */

/** 休みかどうか・始業・終業（休みの申請や連絡は見ない） */
function basePlan_(ctx, m, key) {
  const dept = ctx.depts[m.dept];
  const plan = { key: key, dept: dept, workday: false, offReason: '', start: null, end: null, pmStart: null, individual: false };
  if (!dept) { plan.offReason = '部署が未設定'; return plan; }
  if (m.joinKey && key < m.joinKey) { plan.offReason = '入社前'; return plan; }
  if (m.retireKey && key > m.retireKey) { plan.offReason = '退職後'; return plan; }
  plan.start = dept.start; plan.end = dept.end; plan.pmStart = dept.pmStart;
  if (m.ind.from && m.ind.to && m.ind.from <= key && key <= m.ind.to && m.ind.start != null && m.ind.end != null) {
    plan.start = m.ind.start; plan.end = m.ind.end; plan.individual = true;
  }
  const hol = ctx.holidays.find(function (h) { return h.from <= key && key <= h.to && (h.target === '全員' || h.target === dept.name); });
  if (hol) { plan.offReason = hol.name; return plan; }
  if (dept.offDays.indexOf(dowOfKey_(key)) >= 0) { plan.offReason = '定休日'; return plan; }
  plan.workday = true;
  return plan;
}

/** その日の休み（申請の承認分＋当日の連絡）を1つにまとめる */
function leaveOfDay_(ctx, m, key, plan) {
  const parts = [];
  (ctx.leaveReqs[m.id] || []).forEach(function (q) {
    if (q.from > key || q.to < key) return;
    const t = LEAVE_TYPES[q.content] || LEAVE_TYPES['その他'];
    parts.push({ kind: t.kind, part: t.part, paid: t.paid, label: q.content, source: '申請' });
  });
  (ctx.contacts[m.id + '|' + key] || []).forEach(function (c) {
    if (c.type === CONTACT_TYPES.ABSENT) {
      const part = c.range === '午前' ? 'am' : c.range === '午後' ? 'pm' : 'full';
      const days = part === 'full' ? 1 : 0.5;
      parts.push({ kind: c.paid ? '有給' : '欠勤', part: part, paid: c.paid ? days : 0, label: (c.paid ? '有給' : '欠勤') + (part === 'full' ? '（1日）' : part === 'am' ? '（午前）' : '（午後）'), source: '連絡', reason: c.reason });
    }
    if (c.type === CONTACT_TYPES.EARLY && plan.pmStart != null && c.time != null && c.time < plan.pmStart) {
      parts.push({ kind: c.paid ? '有給' : '欠勤', part: 'pm', paid: c.paid ? 0.5 : 0, label: (c.paid ? '有給' : '欠勤') + '（午後・早退）', source: '連絡', reason: c.reason });
    }
  });
  if (!parts.length) return null;
  const full = parts.find(function (p) { return p.part === 'full'; });
  if (full) return Object.assign({}, full, { paid: full.paid, all: parts });
  const am = parts.find(function (p) { return p.part === 'am'; }), pm = parts.find(function (p) { return p.part === 'pm'; });
  if (am && pm) return { kind: am.kind === pm.kind ? am.kind : '有給・欠勤', part: 'full', paid: am.paid + pm.paid, label: am.label + '＋' + pm.label, source: '連絡', all: parts };
  return Object.assign({}, am || pm, { all: parts });
}

function dayPlan_(ctx, m, key) {
  const plan = basePlan_(ctx, m, key);
  plan.leave = plan.workday ? leaveOfDay_(ctx, m, key, plan) : null;
  plan.effStart = plan.start; plan.effEnd = plan.end;
  if (plan.leave && plan.leave.part === 'am') plan.effStart = plan.pmStart;
  if (plan.leave && plan.leave.part === 'pm') plan.effEnd = plan.pmStart;
  plan.expected = plan.workday && !(plan.leave && plan.leave.part === 'full');
  return plan;
}

/* ---------- 1日の判定 ---------- */

function evalDay_(ctx, m, key, nowMs) {
  const today = dateKey_(nowMs), nowMin = minOfDay_(nowMs);
  const plan = dayPlan_(ctx, m, key);
  const dept = plan.dept || {};
  const contacts = ctx.contacts[m.id + '|' + key] || [];
  const att = ctx.att[m.id + '|' + key] || null;
  const outside = contacts.filter(function (c) { return c.type === CONTACT_TYPES.OUTSIDE; }).pop() || null;
  const lateContacts = contacts.filter(function (c) { return c.type === CONTACT_TYPES.LATE; });
  const earlyContact = contacts.filter(function (c) { return c.type === CONTACT_TYPES.EARLY; }).pop() || null;
  const r = { key: key, member: m, plan: plan, contacts: contacts, att: att, outside: outside, in: att ? att.in : null, out: att ? att.out : null,
    method: att ? att.method : '', lateMin: 0, lateType: '', early: false, earlyAt: null, otMin: 0, otReq: ctx.otReqs[m.id + '|' + key] || null,
    holidayWork: false, flags: [], isPast: key < today, isToday: key === today };

  // 外回りで「今日は戻らない」→ 始業に出勤したことにする
  if (r.in == null && outside && outside.ret === '今日は戻らない' && plan.expected) {
    r.in = Math.max(plan.effStart, outside.sentMin); r.method = '外回り（直行直帰）';
  }

  if (plan.expected && r.in != null) {
    let arrive = r.in;
    if (outside) arrive = outside.sentMin <= plan.effStart ? Math.min(arrive, plan.effStart) : Math.min(arrive, outside.sentMin);
    const late = arrive - plan.effStart;
    if (late > 0) {
      r.lateMin = late;
      r.lateType = lateContacts.some(function (c) { return c.reason === LATE_REASONS.DELAY; }) ? '遅延' : lateContacts.length ? '連絡あり' : '連絡なし';
    }
  }
  if (!plan.workday && r.in != null) r.holidayWork = true;

  if (earlyContact && !(plan.leave && plan.leave.all && plan.leave.all.some(function (p) { return /早退/.test(p.label); }))) { r.early = true; r.earlyAt = earlyContact.time; }
  if (r.out != null && plan.expected && r.out < plan.effEnd && !r.early) { r.early = true; r.earlyAt = r.out; }
  if (dept.ot && r.out != null && plan.effEnd != null && r.out > plan.effEnd) r.otMin = r.out - plan.effEnd;

  // 確認が必要な印
  const flag = function (code, text) { r.flags.push({ code: code, text: text, key: m.id + '|' + key + '|' + code }); };
  if (dept.needOut && att && att.in != null && att.out == null && r.isPast) flag('退勤なし', '退勤なし');
  if (r.lateType === '連絡なし') flag('連絡なし遅刻', '連絡なし遅刻（' + hmText_(r.in) + '・' + r.lateMin + '分）');
  if (plan.expected && r.in == null && !outside && r.isPast) flag('未出勤', '未出勤（連絡なし）');
  if (r.otReq && r.otMin > r.otReq.len) flag('申請より長い残業', '申請より長い残業（申請' + r.otReq.len + '分→実際' + r.otMin + '分）');
  if (dept.ot && !r.otReq && r.otMin >= 30) flag('申請なしの残業', '申請なしの残業（' + hmText_(r.out) + '退勤）');
  if (outside && parseHm_(outside.ret) != null && !(att && att.in != null) && r.isPast) flag('戻りなし', '戻りなし（' + outside.ret + '戻りの予定）');
  return r;
}

/** 1日の内容を短い文にする（明細・一人ずつのページ用） */
function dayNotes_(r) {
  const n = [];
  const p = r.plan;
  if (!p.workday) n.push(p.offReason);
  if (p.individual) n.push('個別の勤務時間');
  if (p.leave) n.push(p.leave.label + (p.leave.reason ? '・' + p.leave.reason : ''));
  if (r.holidayWork) n.push('休日出勤');
  if (r.outside) n.push('外回り（' + [r.outside.customer, r.outside.purpose, r.outside.area].filter(Boolean).join('・') + (r.outside.ret ? '／' + (r.outside.ret === '今日は戻らない' ? '戻らない' : r.outside.ret + '戻り') : '') + '）');
  if (r.lateType === '遅延') n.push('遅延（連絡あり）');
  else if (r.lateMin > 0) n.push('遅刻' + r.lateMin + '分（' + r.lateType + '）');
  if (r.early) n.push('早退' + (r.earlyAt != null ? ' ' + hmText_(r.earlyAt) : ''));
  if (r.otMin > 0) n.push('残業' + durText_(r.otMin) + (r.otReq ? '' : '（申請なし）'));
  if (r.method && /申請|修正/.test(r.method)) n.push(r.method);
  return n.join('／');
}

/** 休みを種類ごとの日数に分ける（1日なら1、午前＋午後の組み合わせなら0.5ずつ） */
function leaveItems_(l) {
  const parts = l.all && l.all.length ? l.all : [l];
  const full = parts.find(function (p) { return p.part === 'full'; });
  if (full) return [{ kind: full.kind, days: 1, label: full.label }];
  return parts.map(function (p) { return { kind: p.kind, days: 0.5, label: p.label }; });
}

function activeMembers_(ctx) { return ctx.members.filter(function (m) { return m.status !== STATUS.RETIRED; }); }
function owners_(ctx) { return ctx.members.filter(function (m) { return m.isOwner && m.uid && m.status === STATUS.ACTIVE; }); }
