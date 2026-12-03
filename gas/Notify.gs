/**
 * 決まった時刻の自動処理（1分ごとのトリガーから呼ばれる）
 *  - 始業の5分前：遅刻・外回り・休みの連絡まとめ → 管理者（連絡がある日だけ）
 *  - 始業の1分後：出勤済み・来ていない人 → 管理者（勤務日は毎日）
 *  - 終業の60分後：退勤の押し忘れ → 本人
 *  - 毎朝6時：有給の付与・消える30日前のお知らせ
 *  - 21日の朝7時：前の期間の報告書 → 管理者
 *  - 月曜3時：バックアップ
 */

function minuteJob() {
  resetMemo_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    runMinute_(now_());
  } catch (e) {
    logError_('毎分の処理', e);
  } finally {
    lock.releaseLock();
  }
}

/** 同じ通知を2回送らないための印（その日のうちだけ使う） */
function once_(key) {
  const p = PropertiesService.getScriptProperties();
  const k = 'sent:' + key;
  if (p.getProperty(k)) return false;
  p.setProperty(k, '1');
  return true;
}
/** 予定の時刻を過ぎていて、30分以内なら true（トリガーが少し遅れても送る） */
function due_(nowMin, target) { return target != null && nowMin >= target && nowMin < target + 30; }

function runMinute_(nowMs) {
  const ctx = loadCtx_(), s = ctx.settings, key = dateKey_(nowMs), nowMin = minOfDay_(nowMs);
  const members = activeMembers_(ctx).filter(function (m) { return m.status === STATUS.ACTIVE; });

  // 始業時刻ごとのグループ（部署・個別の勤務時間・午前半休でずれる）
  const groups = {};
  members.forEach(function (m) {
    const p = dayPlan_(ctx, m, key);
    if (!p.workday) return;
    const start = p.expected ? p.effStart : p.start; // 1日休みの人は本来の始業のグループに入れる
    if (start == null) return;
    (groups[start] = groups[start] || []).push(m);
  });

  Object.keys(groups).forEach(function (st) {
    const start = Number(st), ms = groups[st];
    if (due_(nowMin, start - s.summaryLead) && once_(key + ':sum:' + start)) {
      const text = summaryText_(ctx, ms, key, start, nowMs);
      if (text) pushOwners_(text);
    }
    if (due_(nowMin, start + s.statusLag) && once_(key + ':st:' + start)) {
      const rs = ms.map(function (m) { return evalDay_(ctx, m, key, nowMs); });
      pushOwners_('【' + hmText_(start + s.statusLag) + ' ' + groupName_(ctx, ms) + ' 出勤状況】\n\n' + statusBlock_(rs, nowMs).join('\n'));
    }
  });

  // 退勤の押し忘れ
  members.forEach(function (m) {
    const dept = ctx.depts[m.dept];
    if (!dept || !dept.needOut || !dept.outReminder || !m.uid) return;
    const a = ctx.att[m.id + '|' + key];
    if (!a || a.in == null || a.out != null) return;
    const p = dayPlan_(ctx, m, key), ot = ctx.otReqs[m.id + '|' + key];
    const end = ot ? ot.end : p.effEnd;
    if (due_(nowMin, end + s.outReminderLag) && once_(key + ':out:' + m.id)) {
      push_(m.uid, buttons_('退勤が押されていません', '⏰ まだ退勤が押されていません（' + mdw_(key) + '）', [
        pb_(hmText_(end) + 'に帰りました', 'a=outfix&k=' + key, hmText_(end) + 'に帰りました'),
        pb_('まだ仕事中です', 'a=still', 'まだ仕事中です'),
      ]));
    }
  });

  // 毎朝6時：有給
  if (due_(nowMin, 6 * 60) && once_(key + ':leave')) {
    runLeaveGrants_(nowMs).forEach(function (g) {
      if (g.member.uid) push_(g.member.uid, '🌴 有給が' + g.days + '日付与されました\n使える期限：' + slashDate_(expiryKey_(g.date)) + 'まで\n残りは「自分の記録」で見られます');
    });
    resetCtx_();
    expiringSoon_(loadCtx_(), key).forEach(function (x) {
      if (x.member.uid) push_(x.member.uid, '🌴 有給が' + x.grant.remaining + '日、' + slashDate_(x.grant.expiry) + 'に消えます\n使う場合は「休み申請」から申請してください');
    });
  }

  // 21日（締め日の翌日）の朝7時：報告書
  if (Number(key.slice(8)) === s.closingDay + 1 && due_(nowMin, 7 * 60) && once_(key + ':report')) {
    const prev = periodOf_(addDaysKey_(key, -1), s.closingDay);
    sendReport_(prev, nowMs);
  }

  // 月曜3時：バックアップ
  if (dowOfKey_(key) === 1 && due_(nowMin, 3 * 60) && once_(key + ':backup')) backup_(nowMs);

  // 1時間に1回：通数のチェック
  if (nowMin % 60 === 7) checkQuota_(key);

  // 一人ずつのページの更新
  refreshDirtyPages_(nowMs, 3);

  // 0時台：前の日の印を片づける
  if (nowMin < 5 && once_(key + ':cleanup')) cleanupProps_(key);
}

function groupName_(ctx, ms) {
  const depts = {};
  ms.forEach(function (m) { depts[m.dept] = true; });
  return Object.keys(depts).join('・');
}

/** 連絡まとめ（名前の下に理由と時刻）。連絡がなければ '' */
function summaryText_(ctx, ms, key, start, nowMs) {
  const blocks = [];
  ms.forEach(function (m) {
    const r = evalDay_(ctx, m, key, nowMs);
    r.contacts.forEach(function (c) {
      if (c.type === CONTACT_TYPES.LATE) blocks.push([0, (c.reason === LATE_REASONS.DELAY ? '🕐 遅延：' : '🕐 遅刻：') + m.name, '　　' + (c.reason === LATE_REASONS.DELAY ? '電車・バスの遅延' : (c.detail || '寝坊・体調・私用など')) + '・' + hmText_(c.eta) + '着予定']);
      if (c.type === CONTACT_TYPES.OUTSIDE) blocks.push([1, '🚗 外回り：' + m.name, '　　' + [c.customer, c.purpose].filter(Boolean).join('・'), '　　' + [c.area, c.ret === '今日は戻らない' ? '戻らない' : c.ret + '戻り'].filter(Boolean).join('・')]);
      if (c.type === CONTACT_TYPES.ABSENT) blocks.push([2, '🏠 休み：' + m.name, '　　' + (c.range === '1日' ? '' : c.range + '・') + (c.reason === 'その他' ? (c.detail || 'その他') : c.reason) + '・' + (c.paid ? '有給' : '欠勤')]);
    });
    if (r.plan.leave && r.plan.leave.source === '申請') blocks.push([3, '🌴 休み：' + m.name, '　　' + r.plan.leave.label + '（申請済み）']);
  });
  if (!blocks.length) return '';
  return '【' + hmText_(start - ctx.settings.summaryLead) + ' ' + groupName_(ctx, ms) + ' 本日の連絡】\n\n' + blocks.sort(function (a, b) { return a[0] - b[0]; }).map(function (b) { return b.slice(1).join('\n'); }).join('\n\n');
}

function checkQuota_(key) {
  const s = settings_();
  const month = key.slice(0, 7);
  const q = quota_();
  if (q.used != null && q.used >= s.quotaWarn && once_('quota:' + month)) {
    pushOwners_('⚠️ 今月の通知が ' + q.used + '通 になりました' + (q.limit ? '（上限 ' + q.limit + '通）' : '') + '\n上限を超えると、その月は通知が届かなくなります。');
  }
}

function cleanupProps_(todayKey) {
  const p = PropertiesService.getScriptProperties(), all = p.getProperties();
  const keep = addDaysKey_(todayKey, -2);
  Object.keys(all).forEach(function (k) {
    const m = k.match(/^sent:(\d{4}-\d{2}-\d{2}):/);
    if (m && m[1] < keep) p.deleteProperty(k);
  });
}
