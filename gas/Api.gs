/**
 * 入口：LINEのWebhook と、LINEの中の画面（LIFF）からの呼び出し
 * どちらも同じウェブアプリのURLに POST される。
 *  - Webhook：{"events": [...]}（URLの ?key= で照合）
 *  - 画面：  {"action": "...", "idToken": "...", ...}（IDトークンをLINEに照会して本人確認）
 */

function doGet() { return ContentService.createTextOutput(APP_NAME + ' は動いています'); }

function doPost(e) {
  resetMemo_();
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: '形式が正しくありません' }); }
  if (body.events) {
    const key = prop_('WEBHOOK_KEY');
    if (key && (!e.parameter || e.parameter.key !== key)) return json_({ ok: false });
    handleWebhook_(body.events);
    return json_({ ok: true });
  }
  return json_(handleApi_(body));
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

const API_WRITE_ACTIONS = /^(clockin|clockin\.request|contact\.submit|request\.submit|request\.cancel|invite\.accept|admin\.(decide|fix|check|member\.|dept\.|report))/;

function handleApi_(body) {
  const nowMs = now_();
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const uid = verifyIdToken_(body.idToken);
    if (API_WRITE_ACTIONS.test(body.action || '')) { lock.waitLock(20000); locked = true; }
    const data = routeApi_(uid, body.action, body.data || {}, nowMs);
    return { ok: true, data: data };
  } catch (err) {
    if (!err.userFacing) logError_('画面：' + body.action, err);
    return { ok: false, error: err.userFacing ? err.message : 'エラーが起きました。時間をおいて、もう一度お試しください' };
  } finally {
    if (locked) lock.releaseLock();
  }
}

function routeApi_(uid, action, d, nowMs) {
  if (action === 'invite.accept') return acceptInvite_(uid, d.code, nowMs);
  const ctx = loadCtx_();
  const me = ctx.membersByUid[uid];
  if (action === 'me' && (!me || me.status !== STATUS.ACTIVE)) return { registered: false };
  if (!me || me.status !== STATUS.ACTIVE) throw userError_('まだ登録されていません。管理者から届いた招待リンクを開いてください');
  const approver = me.isAdmin || me.role === ROLE.CHIEF;
  const need = function (ok) { if (!ok) throw userError_('この操作をする権限がありません'); };

  switch (action) {
    case 'me': return meView_(ctx, me, nowMs);
    case 'location.check': return checkLocation_(me, d.lat, d.lng, d.acc, nowMs);
    case 'clockin': return clockIn_(me, d.lat, d.lng, d.acc, nowMs);
    case 'clockin.request': return punchRequestNow_(me, nowMs);
    case 'contact.submit': return submitContact_(me, d, nowMs);
    case 'request.submit': return submitRequest_(me, d, nowMs);
    case 'request.cancel': return cancelRequest_(me, d.id, nowMs);
    case 'request.mine': return myRequests_(ctx, me);
    case 'leave.info': return leaveStatus_(ctx, me, dateKey_(nowMs));
    case 'record': return recordView_(me, d.which, nowMs);
    case 'admin.approvals': need(approver); return approvalsView_(me);
    case 'admin.decide': need(approver); return decide_(me, d.id, d.v, nowMs);
  }
  need(me.isAdmin);
  switch (action) {
    case 'admin.confirm': return confirmItems_(nowMs);
    case 'admin.fix': { const m = ctx.membersById[d.id]; if (!m) throw userError_('メンバーが見つかりません'); return editTime_(me.name, m, d.date, d.field, d.value, 'LINEで修正', nowMs); }
    case 'admin.check': return checkItem_(me, d.key, d.text, nowMs);
    case 'admin.members': return { members: membersView_(), depts: deptsView_(), isOwner: me.isOwner };
    case 'admin.member.add': return addMember_(me, d, nowMs);
    case 'admin.member.edit': return editMember_(me, d.id, d, nowMs);
    case 'admin.member.retire': return retireMember_(me, d.id, nowMs);
    case 'admin.member.undo': return undoRetire_(me, d.id);
    case 'admin.member.delete': return deleteInvite_(me, d.id);
    case 'admin.member.invite': return inviteLink_(d.id);
    case 'admin.dept.save': return saveDept_(me, d.name, d);
    case 'admin.report': { const s = ctx.settings, cur = periodOf_(dateKey_(nowMs), s.closingDay); const p = d.which === 'cur' ? cur : periodOf_(addDaysKey_(cur.from, -1), s.closingDay); const r = buildReport_(p, nowMs); return { pdfUrl: r.pdfUrl, xlsxUrl: r.xlsxUrl, sheetUrl: r.sheetUrl }; }
  }
  throw userError_('この操作はありません：' + action);
}

function meView_(ctx, m, nowMs) {
  const key = dateKey_(nowMs), s = ctx.settings;
  const plan = dayPlan_(ctx, m, key);
  const dept = ctx.depts[m.dept] || {};
  const r = evalDay_(ctx, m, key, nowMs);
  return {
    registered: true,
    member: { id: m.id, name: m.name, dept: m.dept, role: m.role, isAdmin: m.isAdmin, isOwner: m.isOwner, approver: m.isAdmin || m.role === ROLE.CHIEF },
    today: key, todayText: mdw_(key), tomorrow: addDaysKey_(key, 1), now: nowHm_(nowMs),
    plan: { workday: plan.workday, offReason: plan.offReason, start: hmText_(plan.effStart), end: hmText_(plan.effEnd), pmStart: hmText_(plan.pmStart), deadline: plan.effStart != null ? hmText_(plan.effStart - s.contactLead) : '' },
    deptInfo: { needOut: !!dept.needOut, ot: !!dept.ot, start: hmText_(dept.start), end: hmText_(dept.end), pmStart: hmText_(dept.pmStart) },
    todayRecord: { in: hmText_(r.in), out: hmText_(r.out), contacts: r.contacts.map(function (c) { return c.type; }) },
    options: { purposes: s.purposes, areas: s.areas, lastMinuteDays: s.lastMinuteDays, showDistance: s.showDistance, leaveTypes: Object.keys(LEAVE_TYPES) },
  };
}

function myRequests_(ctx, m) {
  return ctx.reqs.filter(function (q) { return q.id === m.id && q.status !== REQ_STATUS.CANCEL; })
    .sort(function (a, b) { return (b.ms || 0) - (a.ms || 0); }).slice(0, 30)
    .map(function (q) { return { id: q.rid, type: q.type, from: q.from, to: q.to, fromText: mdw_(q.from), toText: q.to !== q.from ? mdw_(q.to) : '', content: q.content, time: hmText_(q.time), status: q.status, by: q.by }; });
}
