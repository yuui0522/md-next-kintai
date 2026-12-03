/**
 * LINEのトークへの返信（返信は無料・通数に数えられない）
 *  - 「使い方」「？」、よくある質問
 *  - 退勤ボタン、今日の状況、月の集計、承認ボタン、押し忘れのお知らせのボタン
 *  - 画面（LIFF）から送られる「出勤しました」などのメッセージに、結果を返信する
 */

const FAQ = {
  '位置が取れない': '📍 位置が取れないとき\n① スマホの設定で、LINEの位置情報を「アプリの使用中は許可」にしてください\n　iPhone：設定 → LINE → 位置情報\n　Android：設定 → アプリ → LINE → 権限 → 位置情報\n② それでもダメなら、出勤画面の「上司に打刻を申請する」を押してください。押した時刻で申請されます',
  '押し忘れた': '⏰ 押し忘れたとき\nメニューの「その他の申請」→「打刻の申請」から、日付と正しい時刻を入れて申請してください。承認されると直ります',
  '遅れるとき': '🕐 遅れるとき\nメニューの「連絡」→「遅刻・遅延」から、理由と到着予定を送ってください。\n期限：営業は9:50、管理部は8:50まで（期限後でも送れます）',
  '休むとき': '🏠 休むとき\n今日休む：メニューの「連絡」→「今日休みます」（承認なし）\n前もって休む：メニューの「休み申請」（上司の承認が必要・原則1週間前まで）',
  '有給の残り': '🌴 有給の残り\nメニューの「自分の記録」か「休み申請」で、残りの日数と、いつ何日消えるかが見られます',
  '間違えて押した': '↩️ 間違えて押したとき\n打刻や連絡を間違えたときは、管理者に伝えてください。管理者が直します。\n休み申請は、承認される前なら「休み申請」の画面から取り消せます',
};

function helpMessages_() {
  return [withQuick_(buttons_('使い方', '📖 使い方はこちらです。\nよくある質問は下のボタンからどうぞ。', [uriAct_('使い方を開く', liffUrl_('help'))]),
    Object.keys(FAQ).map(function (k) { return msgAct_(k, k); }))];
}

function handleWebhook_(events) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    events.forEach(function (ev) {
      // 同じイベントの再送は1回だけ処理
      if (ev.webhookEventId) { const c = CacheService.getScriptCache(), k = 'ev:' + ev.webhookEventId; if (c.get(k)) return; c.put(k, '1', 21600); }
      let msgs;
      try { resetMemo_(); msgs = handleEvent_(ev, now_()); }
      catch (err) { if (!err.userFacing) logError_('トーク', err); msgs = [err.userFacing ? '⚠️ ' + err.message : '⚠️ エラーが起きました。時間をおいて、もう一度お試しください']; }
      if (msgs && msgs.length && ev.replyToken) reply_(ev.replyToken, msgs);
    });
  } finally { lock.releaseLock(); }
}

function handleEvent_(ev, nowMs) {
  if (!ev.source || ev.source.type !== 'user') return null;
  const ctx = loadCtx_();
  const me = ctx.membersByUid[ev.source.userId];
  const active = me && me.status === STATUS.ACTIVE;
  if (ev.type === 'follow') return active ? ['おかえりなさい、' + me.name + 'さん！'].concat(helpMessages_()) : ['友だち追加ありがとうございます。\n' + APP_NAME + 'を使うには、管理者から届いた「招待リンク」を開いてください。'];
  if (ev.type === 'message' && ev.message && ev.message.type === 'text') {
    const text = String(ev.message.text || '').trim();
    if (/^(使い方|ヘルプ|help|\?|？)$/i.test(text)) return helpMessages_();
    if (FAQ[text]) return [FAQ[text]];
    if (!active) return ['まだ登録されていません。管理者から届いた「招待リンク」を開いてください。'];
    return textCommand_(ctx, me, text, nowMs);
  }
  if (ev.type === 'postback') {
    if (!active) return ['まだ登録されていません。'];
    return postback_(ctx, me, parseQuery_(ev.postback && ev.postback.data), nowMs);
  }
  return null;
}

function textCommand_(ctx, me, text, nowMs) {
  const key = dateKey_(nowMs);
  if (text === '退勤') return [outMessage_(clockOut_(me, nowMs))];
  if (/^出勤しました/.test(text)) {
    const r = clockInResult_(me, key, nowMs);
    if (!r.in) return ['今日の出勤の記録はまだありません。'];
    return [clockInMessage_(r)];
  }
  if (/^登録しました/.test(text)) return welcomeMessages_(me);
  if (/^連絡しました/.test(text)) {
    const c = ctx.contactList.filter(function (x) { return x.id === me.id; }).sort(function (a, b) { return (b.sentMs || 0) - (a.sentMs || 0); })[0];
    return c ? [contactMessage_(ctx, me, c)] : null;
  }
  if (/^申請しました/.test(text)) {
    const q = ctx.reqs.filter(function (x) { return x.id === me.id; }).sort(function (a, b) { return (b.ms || 0) - (a.ms || 0); })[0];
    return q ? ['📝 ' + q.type + 'の申請を受け付けました\n' + (q.type === REQ_TYPES.LEAVE ? q.content + '　' + mdw_(q.from) + (q.to !== q.from ? '〜' + mdw_(q.to) : '') : mdw_(q.from) + '　' + (q.type === REQ_TYPES.PUNCH ? q.content + ' ' + hmText_(q.time) : q.content.replace('-', '〜'))) + '\n承認者：' + q.approver + '\n結果はLINEでお知らせします'] : null;
  }
  if (me.isAdmin && text === '今日の状況') return [todayStatusText_(nowMs)];
  return [withQuick_('メニューのボタンから操作してください。\n分からないときは「使い方」を押してください。', [msgAct_('使い方', '使い方')])];
}

function postback_(ctx, me, p, nowMs) {
  switch (p.a) {
    case 'out': return [outMessage_(clockOut_(me, nowMs))];
    case 'outfix': { const r = outFix_(me, p.k, nowMs); return [r.already ? 'すでに ' + r.out + ' に退勤しています' : '✅ 退勤を ' + r.out + ' で記録しました。お疲れさまでした！']; }
    case 'still': return ['了解です。仕事が終わったら「退勤」を押してください。'];
    case 'dec': { const r = decide_(me, p.id, p.v, nowMs); return [r.name + 'さんの申請を「' + r.status + '」にしました\n' + r.what]; }
    case 'status': if (!me.isAdmin) return ['管理者だけが使えます']; return [todayStatusText_(nowMs)];
    case 'summary': if (!me.isAdmin) return ['管理者だけが使えます']; return summaryMessages_(ctx, nowMs);
  }
  return null;
}

/** 登録したときに本人に届くメッセージ */
function welcomeMessages_(m) {
  return ['✅ 登録が完了しました！\n' + m.name + 'さん、よろしくお願いします。',
    buttons_('はじめに', '🔰 はじめに、これだけ読んでください\n・出勤は会社に着いてから\n・遅れるときは期限までに「連絡」\n・最初の出勤で位置情報を許可', [uriAct_('使い方を開く', liffUrl_('help'))]),
    '分からないことがあれば、メニュー上の「？ 使い方・困ったとき」を押してください。'];
}

function clockInMessage_(r) {
  if (r.delay) return '✅ 出勤しました\n' + mdw_(r.key) + ' ' + r.in + '\n遅延（連絡あり）のため遅刻にはなりません';
  if (r.lateMin > 0) return '⚠️ 出勤しました\n' + mdw_(r.key) + ' ' + r.in + '\n' + r.lateMin + '分の遅刻です（今月' + r.lateCount + '回目）';
  return '✅ 出勤しました\n' + mdw_(r.key) + ' ' + r.in + (r.holidayWork ? '\n（休日出勤）' : '') + '\n今日もよろしくお願いします！';
}

function outMessage_(r) {
  if (r.already) return 'すでに ' + r.out + ' に退勤しています。';
  let t = '🏠 退勤しました\n' + r.in + ' 〜 ' + r.out;
  if (r.otMin > 0) t += '\n残業 ' + durText_(r.otMin) + (r.otReq ? '' : '（申請なし）');
  return t + '\nお疲れさまでした！';
}

function contactMessage_(ctx, me, c) {
  const plan = dayPlan_(ctx, me, c.key);
  const deadline = plan.effStart != null ? plan.effStart - ctx.settings.contactLead : null;
  const late = c.sentKey === c.key && deadline != null && c.sentMin > deadline;
  let t = '📮 連絡を受け付けました（' + mdw_(c.key) + '）\n';
  if (c.type === CONTACT_TYPES.LATE) t += '🕐 ' + (c.reason === LATE_REASONS.DELAY ? '遅延' : '遅刻') + '・' + hmText_(c.eta) + '着予定';
  if (c.type === CONTACT_TYPES.OUTSIDE) t += '🚗 外回り・' + [c.customer, c.purpose, c.area].filter(Boolean).join('・') + '・' + (c.ret === '今日は戻らない' ? '戻らない' : c.ret + '戻り') + '\n戻ったら会社で「出勤」を押してください';
  if (c.type === CONTACT_TYPES.ABSENT) t += '🏠 休み（' + c.range + '）・' + (c.paid ? '有給' : '欠勤');
  if (c.type === CONTACT_TYPES.EARLY) t += '🤒 早退 ' + hmText_(c.time) + (c.paid ? '（有給・午後）' : '') + '\nお大事にしてください';
  if (late && c.type !== CONTACT_TYPES.EARLY) t += '\n※期限（' + hmText_(deadline) + '）を過ぎていますが、連絡ありとして記録しました';
  return t;
}

/** 月の集計：今の期間のここまで（返信なので無料） */
function summaryMessages_(ctx, nowMs) {
  const p = periodOf_(dateKey_(nowMs), ctx.settings.closingDay);
  const data = reportData_(p, nowMs);
  const lines = ['📊 ' + slashDate_(p.from) + '〜' + slashDate_(p.to) + '（' + mdw_(dateKey_(nowMs)) + 'まで）'];
  data.summary.forEach(function (r) {
    lines.push('', r[0] + '（' + r[1] + '）', '　出勤' + r[2] + '日・遅刻' + r[3] + '回（' + r[4] + '分）・遅延' + r[6] + '回', '　有給' + r[8] + '日・欠勤' + r[9] + '日' + (r[13] !== '―' ? '・残業' + r[13] : ''));
  });
  lines.push('', '社労士さんへの報告書は、毎月' + (ctx.settings.closingDay + 1) + '日の朝に届きます。');
  return [cut_(lines.join('\n'), 4900)];
}
