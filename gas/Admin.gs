/**
 * メンバー管理・部署の設定・確認が必要・画面に出す一覧
 */

/* ---------- メンバー ---------- */

function nextMemberId_(ctx) {
  let n = 0;
  ctx.members.forEach(function (m) { const x = Number(String(m.id).replace(/\D/g, '')); if (x > n) n = x; });
  return 'E' + ('00' + (n + 1)).slice(-3);
}
function newCode_() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function validateMember_(ctx, d) {
  if (!str_(d.name)) throw userError_('名前を入れてください');
  if (!ctx.depts[d.dept]) throw userError_('部署を選んでください');
  if ([ROLE.MEMBER, ROLE.CHIEF, ROLE.ADMIN, ROLE.OWNER].indexOf(d.role || ROLE.MEMBER) < 0) throw userError_('権限が正しくありません');
  if (d.join && !keyOf_(d.join)) throw userError_('入社日は「2024/4/1」のように入れてください');
}

function addMember_(who, d, nowMs) {
  const ctx = loadCtx_();
  validateMember_(ctx, d);
  if (d.role === ROLE.OWNER && !who.isOwner) throw userError_('主管理者を追加できるのは主管理者だけです');
  const id = nextMemberId_(ctx), code = newCode_();
  insert_(SHEETS.MEMBERS, { '社員ID': id, '名前': str_(d.name), '部署': d.dept, '権限': d.role || ROLE.MEMBER, '入社日': d.join ? slashDate_(keyOf_(d.join)) : '', '状態': STATUS.INVITED, '招待コード': code, 'メモ': '' });
  // 今残っている有給（付与日ごとに入力された分）
  (d.grants || []).forEach(function (g) {
    const gk = keyOf_(g.date);
    if (!gk || !(Number(g.days) > 0)) return;
    insert_(SHEETS.GRANTS, { '付与ID': newId_('G'), '社員ID': id, '名前': str_(d.name), '付与日': slashDate_(gk), '日数': Number(g.days), '消える日': slashDate_(expiryKey_(gk)), '開始前に使った日数': Number(g.used) || 0, '区分': '初期入力' });
  });
  return { id: id, code: code, url: liffUrl_('invite', { c: code }) };
}

function editMember_(who, id, d, nowMs) {
  const ctx = loadCtx_(), m = ctx.membersById[id];
  if (!m) throw userError_('メンバーが見つかりません');
  validateMember_(ctx, d);
  if ((d.role === ROLE.OWNER || m.role === ROLE.OWNER) && d.role !== m.role && !who.isOwner) throw userError_('主管理者の変更は主管理者だけができます');
  const patch = { '名前': str_(d.name), '部署': d.dept, '権限': d.role, '入社日': d.join ? slashDate_(keyOf_(d.join)) : '' };
  if (d.hours !== undefined) {
    if (!who.isOwner) throw userError_('勤務時間の変更は主管理者だけができます');
    const h = d.hours;
    if (h) {
      if (!keyOf_(h.from) || !keyOf_(h.to) || parseHm_(h.start) == null || parseHm_(h.end) == null) throw userError_('期間と時間を全部入れてください');
      Object.assign(patch, { '個別勤務の開始日': slashDate_(keyOf_(h.from)), '個別勤務の終了日': slashDate_(keyOf_(h.to)), '個別勤務の始業': h.start, '個別勤務の終業': h.end });
    } else Object.assign(patch, { '個別勤務の開始日': '', '個別勤務の終了日': '', '個別勤務の始業': '', '個別勤務の終業': '' });
  }
  update_(SHEETS.MEMBERS, m.row, patch);
  resetCtx_();
  const after = loadCtx_().membersById[id];
  if (after.uid && after.status === STATUS.ACTIVE) linkRichMenu_(after);
  markDirty_(id);
  return { ok: true };
}

function retireMember_(who, id, nowMs) {
  const m = loadCtx_().membersById[id];
  if (!m) throw userError_('メンバーが見つかりません');
  if (m.id === who.id) throw userError_('自分を退職にはできません');
  update_(SHEETS.MEMBERS, m.row, { '状態': STATUS.RETIRED, '退職日': slashDate_(dateKey_(nowMs)) });
  if (m.uid) unlinkRichMenu_(m.uid);
  return { ok: true };
}
function undoRetire_(who, id) {
  const m = loadCtx_().membersById[id];
  if (!m) throw userError_('メンバーが見つかりません');
  update_(SHEETS.MEMBERS, m.row, { '状態': m.uid ? STATUS.ACTIVE : STATUS.INVITED, '退職日': '' });
  if (m.uid) { resetCtx_(); linkRichMenu_(loadCtx_().membersById[id]); }
  return { ok: true };
}
function deleteInvite_(who, id) {
  const m = loadCtx_().membersById[id];
  if (!m || m.status !== STATUS.INVITED || m.uid) throw userError_('取り消せるのは、まだつながっていない招待中の人だけです');
  deleteRow_(SHEETS.MEMBERS, m.row);
  return { ok: true };
}
function inviteLink_(id) {
  const m = loadCtx_().membersById[id];
  if (!m || m.status !== STATUS.INVITED) throw userError_('招待中のメンバーではありません');
  return { url: liffUrl_('invite', { c: m.code }), code: m.code };
}

/** 招待リンクを開いた人をメンバーにつなぐ */
function acceptInvite_(uid, code, nowMs) {
  const ctx = loadCtx_();
  const already = ctx.membersByUid[uid];
  if (already && already.status !== STATUS.RETIRED) return { already: true, name: already.name };
  const m = ctx.members.find(function (x) { return x.code && x.code === str_(code).toUpperCase() && x.status === STATUS.INVITED; });
  if (!m) throw userError_('招待リンクが無効です。管理者に新しいリンクをもらってください');
  update_(SHEETS.MEMBERS, m.row, { 'LINEユーザーID': uid, '状態': STATUS.ACTIVE, '登録日': slashDate_(dateKey_(nowMs)), '招待コード': '' });
  resetCtx_();
  const after = loadCtx_().membersById[m.id];
  linkRichMenu_(after);
  push_(uid, welcomeMessages_(after));
  owners_(loadCtx_()).forEach(function (o) { if (o.id !== m.id) push_(o.uid, '👤 ' + m.name + 'さん（' + m.dept + '）の登録が完了しました'); });
  return { name: m.name, dept: m.dept };
}

/* ---------- 部署 ---------- */

function deptsView_() {
  const ctx = loadCtx_();
  return Object.keys(ctx.depts).map(function (k) {
    const d = ctx.depts[k];
    return { name: d.name, off: d.offDays.map(function (i) { return WEEKDAYS[i]; }).join('・'), start: hmText_(d.start), end: hmText_(d.end), pmStart: hmText_(d.pmStart),
      deadline: hmText_(d.start - ctx.settings.contactLead), needOut: d.needOut, outReminder: d.outReminder, ot: d.ot, approver: d.approver };
  });
}

function saveDept_(who, name, d) {
  const t = table_(SHEETS.DEPTS);
  const r = t.rows.find(function (x) { return str_(x['部署']) === name; });
  if (!r) throw userError_('部署が見つかりません');
  const patch = {};
  if (d.needOut !== undefined) patch['退勤の打刻'] = d.needOut ? 'する' : 'しない';
  if (d.outReminder !== undefined) patch['退勤押し忘れのお知らせ'] = d.outReminder ? 'する' : 'しない';
  if (d.needOut === false) patch['退勤押し忘れのお知らせ'] = 'しない';
  update_(SHEETS.DEPTS, r._row, patch);
  resetCtx_();
  const ctx = loadCtx_();
  ctx.members.forEach(function (m) { if (m.dept === name && m.uid && m.status === STATUS.ACTIVE) linkRichMenu_(m); });
  return { ok: true };
}

/* ---------- 一覧（画面用） ---------- */

function memberView_(ctx, m) {
  return { id: m.id, name: m.name, dept: m.dept, role: m.role, join: slashDate_(m.joinKey), status: m.status, linked: !!m.uid,
    hours: m.ind.from ? { from: slashDate_(m.ind.from), to: slashDate_(m.ind.to), start: hmText_(m.ind.start), end: hmText_(m.ind.end) } : null,
    leave: leaveStatus_(ctx, m, dateKey_(now_())).available };
}
function membersView_() {
  const ctx = loadCtx_();
  return ctx.members.map(function (m) { return memberView_(ctx, m); });
}

function approvalsView_(who) {
  const ctx = loadCtx_();
  return ctx.reqs.filter(function (q) { return q.status === REQ_STATUS.PENDING && canDecide_(who, q); })
    .sort(function (a, b) { return a.from < b.from ? -1 : 1; })
    .map(function (q) {
      const m = ctx.membersById[q.id];
      return { id: q.rid, type: q.type, name: q.name, dept: m ? m.dept : '', from: q.from, to: q.to, fromText: mdw_(q.from), toText: q.to !== q.from ? mdw_(q.to) : '',
        content: q.content, time: hmText_(q.time), reason: q.reason, last: q.last, leftDays: m && q.type === REQ_TYPES.LEAVE ? leaveStatus_(ctx, m, q.from).available : null };
    });
}

/** 確認が必要（今の期間と前の期間）。確認済みのものは除く */
function confirmItems_(nowMs) {
  const ctx = loadCtx_(), today = dateKey_(nowMs);
  const cur = periodOf_(today, ctx.settings.closingDay), prev = periodOf_(addDaysKey_(cur.from, -1), ctx.settings.closingDay);
  const checked = {};
  table_(SHEETS.CHECKED).rows.forEach(function (r) { checked[str_(r['キー'])] = true; });
  const out = [];
  activeMembers_(ctx).forEach(function (m) {
    eachDay_(prev.from, today, function (k) {
      if (ctx.settings.startKey && k < ctx.settings.startKey) return;
      evalDay_(ctx, m, k, nowMs).flags.forEach(function (f) {
        if (checked[f.key]) return;
        const field = f.code === '退勤なし' ? '退勤' : (f.code === '連絡なし遅刻' || f.code === '未出勤') ? '出勤' : null;
        out.push({ key: f.key, id: m.id, name: m.name, date: k, dateText: mdw_(k), code: f.code, text: f.text, field: field });
      });
    });
  });
  leaveFlags_(ctx, today).forEach(function (f) {
    if (!checked[f.key]) out.push({ key: f.key, id: f.member.id, name: f.member.name, date: f.date, dateText: mdw_(f.date), code: f.code, text: f.text, field: null });
  });
  return out.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
}

function checkItem_(who, key, text, nowMs) {
  insert_(SHEETS.CHECKED, { 'キー': key, '内容': text || '', '確認者': who.name, '日時': stamp_(nowMs) });
  return { ok: true };
}

/** 自分の記録（今の期間か前の期間） */
function recordView_(m, which, nowMs) {
  const ctx = loadCtx_(), today = dateKey_(nowMs);
  let p = periodOf_(today, ctx.settings.closingDay);
  if (which === 'prev') p = periodOf_(addDaysKey_(p.from, -1), ctx.settings.closingDay);
  const sum = { work: 0, late: 0, lateMin: 0, lateNoContact: 0, delay: 0, outside: 0, paid: 0, absent: 0, special: 0, early: 0, ot: 0, holidayWork: 0 };
  const days = [];
  eachDay_(p.from, p.to < today ? p.to : today, function (k) {
    const r = evalDay_(ctx, m, k, nowMs);
    addToSum_(sum, r);
    if (r.in != null || r.plan.leave || r.contacts.length || r.flags.length) days.push({ date: k, dateText: mdw_(k), in: hmText_(r.in), out: hmText_(r.out), note: dayNotes_(r), flag: r.flags.length ? r.flags[0].code : '' });
  });
  const dept = ctx.depts[m.dept] || {};
  return { from: p.from, to: p.to, fromText: slashDate_(p.from), toText: slashDate_(p.to), sum: sum, days: days.reverse(), leave: leaveStatus_(ctx, m, today), showOut: !!dept.needOut, showOt: !!dept.ot };
}

function addToSum_(sum, r) {
  if (r.in != null) sum.work++;
  if (r.holidayWork) sum.holidayWork++;
  if (r.lateType === '遅延') sum.delay++;
  else if (r.lateMin > 0) { sum.late++; sum.lateMin += r.lateMin; if (r.lateType === '連絡なし') sum.lateNoContact++; }
  if (r.outside) sum.outside++;
  if (r.early) sum.early++;
  sum.ot += r.otMin;
  const l = r.plan.leave;
  if (l) leaveItems_(l).forEach(function (it) {
    if (it.kind === '有給') sum.paid += it.days; else if (it.kind === '欠勤') sum.absent += it.days; else if (it.kind === '慶弔') sum.special += it.days; else sum.other = (sum.other || 0) + it.days;
  });
}

/** 今日の状況（管理者がトークで見る） */
function todayStatusText_(nowMs) {
  const ctx = loadCtx_(), key = dateKey_(nowMs);
  const lines = ['👥 ' + mdw_(key) + ' ' + nowHm_(nowMs) + ' の状況'];
  Object.keys(ctx.depts).forEach(function (dn) {
    const ms = activeMembers_(ctx).filter(function (m) { return m.dept === dn && m.status === STATUS.ACTIVE; });
    if (!ms.length) return;
    const rs = ms.map(function (m) { return evalDay_(ctx, m, key, nowMs); });
    const d = ctx.depts[dn];
    lines.push('', '■' + dn + '（' + hmText_(d.start) + '始業）');
    statusBlock_(rs, nowMs).forEach(function (l) { lines.push(l); });
  });
  return lines.join('\n');
}

/** 出勤済み・遅刻・外回り・休み・来ていない人の行（名前の下に理由と時刻） */
function statusBlock_(rs, nowMs) {
  const nowMin = minOfDay_(nowMs), out = [];
  const add = function (head, list) { if (!list.length) return; out.push(head); list.forEach(function (x) { out.push(x); }); };
  const working = [], late = [], delay = [], outside = [], leave = [], missing = [], off = [];
  rs.forEach(function (r) {
    const m = r.member, p = r.plan;
    if (!p.workday) { if (r.in != null) working.push('　　' + m.name + '　' + hmText_(r.in) + '（休日出勤）'); else off.push(m.name); return; }
    if (p.leave && p.leave.part === 'full') { leave.push('🏠 休み：' + m.name, '　　' + p.leave.label.replace(/（.*）/, '') + (p.leave.reason ? '・' + p.leave.reason : '')); return; }
    const lc = r.contacts.filter(function (c) { return c.type === CONTACT_TYPES.LATE; }).pop();
    if (r.outside && r.in == null) { outside.push('🚗 外回り：' + m.name, '　　' + [r.outside.customer, r.outside.purpose].filter(Boolean).join('・'), '　　' + [r.outside.area, r.outside.ret === '今日は戻らない' ? '戻らない' : r.outside.ret + '戻り'].filter(Boolean).join('・')); return; }
    if (r.in != null) {
      if (r.lateType === '遅延') delay.push('🕐 遅延：' + m.name, '　　' + hmText_(r.in) + '着・連絡あり');
      else if (r.lateMin > 0) late.push('🕐 遅刻：' + m.name, '　　' + hmText_(r.in) + '着・' + r.lateMin + '分・' + r.lateType);
      else working.push('　　' + m.name + '　' + hmText_(r.in) + (p.leave ? '（' + p.leave.label + '）' : ''));
      return;
    }
    if (lc) { (lc.reason === LATE_REASONS.DELAY ? delay : late).push((lc.reason === LATE_REASONS.DELAY ? '🕐 遅延：' : '🕐 遅刻：') + m.name, '　　' + (lc.reason === LATE_REASONS.DELAY ? '電車・バス' : (lc.detail || '連絡あり')) + '・' + hmText_(lc.eta) + '着予定'); return; }
    if (p.effStart != null && nowMin < p.effStart) { working.push('　　' + m.name + '　（' + hmText_(p.effStart) + '始業' + (p.leave ? '・' + p.leave.label : '') + '）'); return; }
    missing.push('⚠️ 来ていません：' + m.name, '　　連絡なし');
  });
  if (working.length) { out.push('✅ 出勤済み'); working.forEach(function (x) { out.push(x); }); }
  [late, delay, outside, leave, missing].forEach(function (l) { if (l.length) { out.push(''); l.forEach(function (x) { out.push(x); }); } });
  return out;
}
