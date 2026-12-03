/**
 * 有給休暇：法律どおりの付与、使った分の差し引き（消える日が早い分から）、消滅、年5日の取得義務
 */

/** メンバーが有給を使った日（承認された申請＋当日の連絡）。workday の日だけ数える */
function paidUsages_(ctx, m) {
  const out = [];
  (ctx.leaveReqs[m.id] || []).forEach(function (q) {
    const t = LEAVE_TYPES[q.content];
    if (!t || !t.paid) return;
    eachDay_(q.from, q.to, function (k) { if (basePlan_(ctx, m, k).workday) out.push({ key: k, days: t.paid, ref: q.rid }); });
  });
  ctx.contactList.forEach(function (c) {
    if (c.id !== m.id || !c.paid) return;
    if (c.type === CONTACT_TYPES.ABSENT) out.push({ key: c.key, days: c.range === '1日' ? 1 : 0.5, ref: c.cid });
    if (c.type === CONTACT_TYPES.EARLY) {
      const p = basePlan_(ctx, m, c.key);
      if (p.pmStart != null && c.time != null && c.time < p.pmStart) out.push({ key: c.key, days: 0.5, ref: c.cid });
    }
  });
  return out;
}

/** 承認待ちの有給申請の日数 */
function pendingPaid_(ctx, m) {
  let s = 0;
  ctx.reqs.forEach(function (q) {
    if (q.id !== m.id || q.type !== REQ_TYPES.LEAVE || q.status !== REQ_STATUS.PENDING) return;
    const t = LEAVE_TYPES[q.content];
    if (!t || !t.paid) return;
    eachDay_(q.from, q.to, function (k) { if (basePlan_(ctx, m, k).workday) s += t.paid; });
  });
  return s;
}

function memberGrants_(ctx, m) {
  return ctx.grants.filter(function (g) { return g.id === m.id && g.kind !== '保留' && g.days > 0; });
}

/** 有給の状況：残り・付与ごとの内訳・消える日・年5日 */
function leaveStatus_(ctx, m, todayKey) {
  const alloc = allocateLeave_(memberGrants_(ctx, m), paidUsages_(ctx, m));
  const available = availableAt_(alloc, todayKey);
  const grants = alloc.grants.filter(function (g) { return g.expiry >= todayKey && g.date <= todayKey; })
    .map(function (g) { return { date: g.date, days: g.days, expiry: g.expiry, remaining: g.remaining, daysLeft: diffDays_(todayKey, g.expiry) }; });
  // 年5日：10日以上付与された直近の付与日から1年
  const base = alloc.grants.filter(function (g) { return g.days >= 10 && g.date <= todayKey && addDaysKey_(addMonthsKey_(g.date, 12), -1) >= todayKey; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];
  let five = null;
  if (base) {
    const end = addDaysKey_(addMonthsKey_(base.date, 12), -1);
    const taken = paidUsages_(ctx, m).filter(function (u) { return u.key >= base.date && u.key <= end; }).reduce(function (s, u) { return s + u.days; }, 0);
    five = { from: base.date, to: end, taken: taken, need: Math.max(0, 5 - taken) };
  }
  return { available: available, pending: pendingPaid_(ctx, m), grants: grants, five: five, unallocated: alloc.unallocated };
}

/** 出勤率（前回の付与日〜今回の付与日の前日）。データが足りないときは null */
function attendanceRate_(ctx, m, fromKey, toKey) {
  const s = ctx.settings;
  if (!s.startKey || fromKey < s.startKey) return null;
  let work = 0, attended = 0;
  eachDay_(fromKey, toKey, function (k) {
    const p = dayPlan_(ctx, m, k);
    if (!p.workday) return;
    work++;
    const a = ctx.att[m.id + '|' + k];
    const leave = p.leave;
    if ((a && a.in != null) || (leave && (leave.kind === '有給' || leave.kind === '慶弔')) || (ctx.contacts[m.id + '|' + k] || []).some(function (c) { return c.type === CONTACT_TYPES.OUTSIDE; })) attended++;
    else if (leave && leave.part !== 'full') attended += 0.5;
  });
  return work ? attended / work : null;
}

/**
 * 毎朝：今日が付与日の人に有給を付与する。出勤率8割未満なら「保留」にして確認が必要へ。
 * 戻り値：付与した [{member, days}]
 */
function runLeaveGrants_(nowMs) {
  const ctx = loadCtx_(), today = dateKey_(nowMs), s = ctx.settings;
  const done = [];
  activeMembers_(ctx).forEach(function (m) {
    if (!m.joinKey) return;
    lawGrants_(m.joinKey, today).forEach(function (g, i, all) {
      if (s.startKey && g.date < s.startKey) return;
      if (ctx.grants.some(function (x) { return x.id === m.id && x.date === g.date; })) return;
      const from = i === 0 ? m.joinKey : all[i - 1].date;
      const rate = attendanceRate_(ctx, m, from, addDaysKey_(g.date, -1));
      const hold = rate != null && rate < 0.8;
      insert_(SHEETS.GRANTS, {
        '付与ID': newId_('G'), '社員ID': m.id, '名前': m.name, '付与日': slashDate_(g.date), '日数': hold ? 0 : g.days,
        '消える日': slashDate_(expiryKey_(g.date)), '開始前に使った日数': 0, '区分': hold ? '保留' : '自動',
        'メモ': hold ? '出勤率' + Math.round(rate * 100) + '%（8割未満）のため保留。付与する場合は日数を入れ、区分を「手動」に' : (rate == null ? '' : '出勤率' + Math.round(rate * 100) + '%'),
      });
      ctx.grants.push({ id: m.id, date: g.date, days: hold ? 0 : g.days, expiry: expiryKey_(g.date), preUsed: 0, kind: hold ? '保留' : '自動' });
      if (!hold) done.push({ member: m, days: g.days, date: g.date });
    });
  });
  invalidate_(SHEETS.GRANTS);
  return done;
}

/** 有給の印（確認が必要）：付与の保留、年5日が足りない */
function leaveFlags_(ctx, todayKey) {
  const out = [];
  activeMembers_(ctx).forEach(function (m) {
    ctx.grants.forEach(function (g) {
      if (g.id === m.id && g.kind === '保留') out.push({ key: m.id + '|' + g.date + '|有給保留', member: m, date: g.date, code: '有給保留', text: '有給の付与を保留中（' + (g.memo || '出勤率8割未満') + '）' });
    });
    const st = leaveStatus_(ctx, m, todayKey);
    if (st.five && st.five.need > 0 && todayKey >= addMonthsKey_(st.five.from, 9)) {
      out.push({ key: m.id + '|' + st.five.from + '|年5日', member: m, date: st.five.to, code: '年5日', text: '有給の年5日まであと' + st.five.need + '日（期限 ' + slashDate_(st.five.to) + '）' });
    }
  });
  return out;
}

/** 消える30日前の人（お知らせ用） */
function expiringSoon_(ctx, todayKey) {
  const out = [];
  activeMembers_(ctx).forEach(function (m) {
    leaveStatus_(ctx, m, todayKey).grants.forEach(function (g) {
      if (g.remaining > 0 && g.daysLeft === 30) out.push({ member: m, grant: g });
    });
  });
  return out;
}
