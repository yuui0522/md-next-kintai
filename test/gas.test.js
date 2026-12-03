// npm test で実行（GASのモックの上で、実際の使い方の流れを確かめる）
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGas } = require('./mock');

const OFFICE = { lat: 34.7700, lng: 135.5100 };
const NEAR = { lat: 34.7702, lng: 135.5101, acc: 15 };   // 約25m
const FAR = { lat: 34.7730, lng: 135.5100, acc: 15 };    // 約330m
const ms = (s) => Date.parse(s + '+09:00');

function setup() {
  const g = createGas();
  const C = g.ctx;
  C.menuSetupSheets();
  g.props.LINE_CHANNEL_ACCESS_TOKEN = 'token'; g.props.LINE_LOGIN_CHANNEL_ID = '123';
  const set = (k, v) => {
    const sh = g.book.getSheetByName('設定');
    const row = sh.data.findIndex((r) => r[0] === k);
    sh.set(row + 1, 2, v);
  };
  set('会社の緯度', String(OFFICE.lat)); set('会社の経度', String(OFFICE.lng));
  set('利用開始日', '2026/11/21'); set('画面のURL', 'https://example.github.io/kintai'); set('LIFF ID', '2000000000-abc');
  set('外回りのエリア', '吹田市,豊中市');
  // 営業の休み申請は部長が承認
  const dep = g.book.getSheetByName('部署');
  dep.set(2, 9, '中村 誠');

  let seq = 0;
  const at = (s) => { C.now_ = () => ms(s); };
  const api = (uid, action, data, when) => {
    if (when) at(when);
    const out = C.doPost({ parameter: {}, postData: { contents: JSON.stringify({ action, idToken: 'tok-' + uid, data }) } });
    return JSON.parse(out.text);
  };
  const ok = (uid, action, data, when) => { const r = api(uid, action, data, when); assert.equal(r.ok, true, action + ': ' + r.error); return r.data; };
  const ng = (uid, action, data, when) => { const r = api(uid, action, data, when); assert.equal(r.ok, false, action + ' should fail'); return r.error; };
  const mark = () => g.calls.length;
  const pushesSince = (i) => g.calls.slice(i).filter((c) => c.url.endsWith('/message/push')).map((c) => ({ to: c.body.to, text: c.body.messages.map(msgText).join('\n') }));
  const hook = (uid, ev, when) => {
    if (when) at(when);
    const i = mark();
    C.doPost({ parameter: { key: g.props.WEBHOOK_KEY }, postData: { contents: JSON.stringify({ events: [Object.assign({ replyToken: 'rt', webhookEventId: 'e' + seq++, source: { type: 'user', userId: uid } }, ev)] }) } });
    return g.calls.slice(i).filter((c) => c.url.endsWith('/message/reply')).flatMap((c) => c.body.messages).map(msgText).join('\n---\n');
  };
  const say = (uid, text, when) => hook(uid, { type: 'message', message: { type: 'text', text } }, when);
  const postback = (uid, data, when) => hook(uid, { type: 'postback', postback: { data } }, when);
  const minute = (when) => { at(when); C.resetMemo_(); const i = mark(); C.runMinute_(ms(when)); return pushesSince(i); };

  // メンバー登録：主管理者 → 招待リンク → 登録
  C.resetMemo_();
  at('2026-11-21T09:00:00');
  const owner = C.addMember_({ isOwner: true }, { name: '山田 太郎', dept: '管理部', role: '主管理者', join: '2019/4/1' }, ms('2026-11-21T09:00:00'));
  ok('U_OWNER', 'invite.accept', { code: owner.code });
  const add = (d) => ok('U_OWNER', 'admin.member.add', d);
  const chief = add({ name: '中村 誠', dept: '営業', role: '部長', join: '2018/10/1' });
  const sato = add({ name: '佐藤 花子', dept: '営業', role: '一般', join: '2023/4/1', grants: [{ date: '2025/10/1', days: 12, used: 9 }, { date: '2026/10/1', days: 14 }] });
  const tanaka = add({ name: '田中 優子', dept: '管理部', role: '一般', join: '2022/5/1', grants: [{ date: '2026/5/1', days: 12 }] });
  ok('U_CHIEF', 'invite.accept', { code: chief.code });
  ok('U_SATO', 'invite.accept', { code: sato.code });
  ok('U_TANAKA', 'invite.accept', { code: tanaka.code });
  return { g, C, at, api, ok, ng, mark, pushesSince, hook, say, postback, minute, ids: { owner: owner.id, sato: sato.id, tanaka: tanaka.id, chief: chief.id } };
}

function msgText(m) {
  if (m.type === 'text') return m.text;
  if (m.type === 'template') return m.template.text + ' [' + m.template.actions.map((a) => a.label).join('/') + ']';
  return JSON.stringify(m);
}

test('計算：期間・有給の付与日・消える日・先入れ先出し', () => {
  const { C } = setup();
  assert.deepEqual({ ...C.periodOf_('2026-12-04', 20) }, { from: '2026-11-21', to: '2026-12-20' });
  assert.deepEqual({ ...C.periodOf_('2026-12-25', 20) }, { from: '2026-12-21', to: '2027-01-20' });
  assert.deepEqual({ ...C.periodOf_('2027-01-05', 20) }, { from: '2026-12-21', to: '2027-01-20' });
  const g = JSON.parse(JSON.stringify(C.lawGrants_('2024-08-31', '2031-12-31').map((x) => x.date + ':' + x.days)));
  assert.deepEqual(g, ['2025-02-28:10', '2026-02-28:11', '2027-02-28:12', '2028-02-29:14', '2029-02-28:16', '2030-02-28:18', '2031-02-28:20']);
  assert.equal(C.expiryKey_('2024-10-01'), '2026-09-30');
  const a = C.allocateLeave_([{ id: 'a', date: '2025-10-01', days: 12, preUsed: 9 }, { id: 'b', date: '2026-10-01', days: 14 }], [{ key: '2026-11-10', days: 4 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(a.grants.map((x) => x.remaining))), [0, 13]);
  assert.ok(C.distanceM_(OFFICE.lat, OFFICE.lng, NEAR.lat, NEAR.lng) < 40);
  assert.ok(C.distanceM_(OFFICE.lat, OFFICE.lng, FAR.lat, FAR.lng) > 300);
});

test('出勤：会社の範囲だけ打刻でき、1分から遅刻', () => {
  const t = setup();
  let r = t.ok('U_SATO', 'location.check', NEAR, '2026-12-04T09:58:30');
  assert.equal(r.inRange, true);
  assert.equal(t.ng('U_SATO', 'clockin', FAR, '2026-12-04T09:58:40'), '会社に着いてから押してください');
  assert.match(t.ng('U_SATO', 'clockin', { ...NEAR, acc: 900 }), /位置のずれが大きい/);
  r = t.ok('U_SATO', 'clockin', NEAR, '2026-12-04T10:00:59');
  assert.equal(r.in, '10:00'); assert.equal(r.lateMin, 0);
  assert.match(t.say('U_SATO', '出勤しました'), /✅ 出勤しました\n12\/4（金） 10:00/);
  r = t.ok('U_SATO', 'clockin', NEAR, '2026-12-04T10:30:00');
  assert.equal(r.already, true);
  // 田中（管理部）9:01:00 → 1分遅刻、連絡なし
  r = t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-04T09:01:00');
  assert.equal(r.lateMin, 1); assert.equal(r.lateType, '連絡なし'); assert.equal(r.lateCount, 1);
  assert.match(t.say('U_TANAKA', '出勤しました'), /1分の遅刻です（今月1回目）/);
  // 打刻ログに範囲外も残る
  assert.ok(t.g.book.getSheetByName('打刻ログ').data.some((row) => row[6] === '範囲外'));
});

test('連絡：遅刻・遅延・外回り・休み（半休で始業がずれる）', () => {
  const t = setup();
  t.ok('U_SATO', 'contact.submit', { type: '遅刻・遅延', reason: '電車・バスの遅延', eta: '10:15' }, '2026-12-04T09:40:00');
  let r = t.ok('U_SATO', 'clockin', NEAR, '2026-12-04T10:12:00');
  assert.equal(r.delay, true); assert.equal(r.lateMin, 0);
  t.ok('U_CHIEF', 'contact.submit', { type: '外回り', customer: '〇〇様', purpose: '現地案内', area: '吹田市', ret: '13:00' }, '2026-12-04T09:45:00');
  r = t.ok('U_CHIEF', 'clockin', NEAR, '2026-12-04T13:05:00');
  assert.equal(r.lateMin, 0);
  // 外回りの連絡が始業後なら遅刻
  t.ok('U_SATO', 'contact.submit', { type: '外回り', customer: '△△様', purpose: '契約', ret: '今日は戻らない' }, '2026-12-05T10:20:00');
  t.C.resetMemo_();
  const day = t.C.evalDay_(t.C.loadCtx_(), t.C.loadCtx_().membersById[t.ids.sato], '2026-12-05', ms('2026-12-05T12:00:00'));
  assert.equal(day.lateMin, 20); assert.equal(day.in, 620);
  // 当日の午前休み（有給）→ 14:00始業
  r = t.ok('U_CHIEF', 'contact.submit', { type: '休み', range: '午前', reason: '体調不良', paid: false }, '2026-12-07T08:30:00');
  assert.equal(r.afterDeadline, false);
  r = t.ok('U_CHIEF', 'clockin', NEAR, '2026-12-07T13:58:00');
  assert.equal(r.lateMin, 0);
  // 期限後の連絡はそのまま「連絡あり」
  r = t.ok('U_TANAKA', 'contact.submit', { type: '遅刻・遅延', reason: '寝坊・体調・私用など', detail: '寝坊', eta: '9:20' }, '2026-12-04T08:58:00');
  assert.equal(r.afterDeadline, true);
  assert.match(t.say('U_TANAKA', '連絡しました'), /期限（8:50）を過ぎていますが、連絡ありとして記録しました/);
  r = t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-04T09:18:00');
  assert.equal(r.lateType, '連絡あり'); assert.equal(r.lateMin, 18);
});

test('通知：始業5分前の連絡まとめ・1分後の出勤状況は管理者だけに、1回だけ', () => {
  const t = setup();
  t.ok('U_SATO', 'contact.submit', { type: '遅刻・遅延', reason: '寝坊・体調・私用など', detail: '寝坊', eta: '10:05' }, '2026-12-04T09:30:00');
  t.ok('U_CHIEF', 'contact.submit', { type: '外回り', customer: '〇〇様', purpose: '現地案内', area: '吹田市', ret: '13:00' }, '2026-12-04T09:40:00');
  let p = t.minute('2026-12-04T08:55:00');
  assert.equal(p.length, 0, '管理部は連絡がないので送らない');
  p = t.minute('2026-12-04T09:01:00');
  assert.equal(p.length, 1); assert.equal(p[0].to, 'U_OWNER');
  assert.match(p[0].text, /【9:01 管理部 出勤状況】/); assert.match(p[0].text, /⚠️ 来ていません：田中 優子/);
  p = t.minute('2026-12-04T09:55:00');
  assert.equal(p.length, 1);
  assert.match(p[0].text, /【9:55 営業 本日の連絡】\n\n🕐 遅刻：佐藤 花子\n　　寝坊・10:05着予定\n\n🚗 外回り：中村 誠\n　　〇〇様・現地案内\n　　吹田市・13:00戻り/);
  assert.equal(t.minute('2026-12-04T09:56:00').length, 0, '2回は送らない');
  t.ok('U_SATO', 'clockin', NEAR, '2026-12-04T09:59:00');
  p = t.minute('2026-12-04T10:01:00');
  assert.match(p[0].text, /✅ 出勤済み\n　　佐藤 花子　9:59/);
  assert.match(p[0].text, /🚗 外回り：中村 誠/);
  // 営業の休み（火・水）は通知なし
  assert.equal(t.minute('2026-12-08T10:01:00').filter((x) => /営業/.test(x.text)).length, 0);
});

test('退勤（管理部）と押し忘れのお知らせ', () => {
  const t = setup();
  t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-04T08:55:00');
  assert.match(t.postback('U_SATO', 'a=out', '2026-12-04T18:00:00'), /この部署は退勤の打刻はありません/);
  let p = t.minute('2026-12-04T18:00:00');
  assert.equal(p.length, 1); assert.equal(p[0].to, 'U_TANAKA');
  assert.match(p[0].text, /まだ退勤が押されていません.*\[17:00に帰りました\/まだ仕事中です\]/s);
  assert.match(t.postback('U_TANAKA', 'a=outfix&k=2026-12-04', '2026-12-04T18:05:00'), /退勤を 17:00 で記録しました/);
  t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-07T08:50:00');
  assert.match(t.postback('U_TANAKA', 'a=out', '2026-12-07T17:02:00'), /🏠 退勤しました\n8:50 〜 17:02/);
});

test('休み申請：営業は部長が承認、残り不足・直前・重複のチェック', () => {
  const t = setup();
  let i = t.mark();
  assert.match(t.ng('U_SATO', 'request.submit', { type: '休み', kind: '有給（1日）', from: '2026-12-07' }, '2026-12-04T12:00:00'), /直前の申請なので、理由/);
  let r = t.ok('U_SATO', 'request.submit', { type: '休み', kind: '有給（1日）', from: '2026-12-07', reason: '私用' });
  assert.equal(r.approver, '中村 誠');
  let p = t.pushesSince(i);
  assert.equal(p.length, 1); assert.equal(p[0].to, 'U_CHIEF'); assert.match(p[0].text, /⚠️ 直前の申請/);
  assert.match(t.ng('U_SATO', 'request.submit', { type: '休み', kind: '有給（午前半休）', from: '2026-12-07', reason: 'x' }), /すでに/);
  assert.match(t.ng('U_SATO', 'request.submit', { type: '休み', kind: '有給（1日）', from: '2026-12-14', to: '2027-01-14' }), /残りが足りません|範囲/);
  // 一般メンバーは承認できない
  assert.match(t.ng('U_SATO', 'admin.decide', { id: r.id, v: 'ok' }), /権限/);
  i = t.mark();
  assert.match(t.postback('U_CHIEF', 'a=dec&id=' + r.id + '&v=ok', '2026-12-04T13:00:00'), /佐藤 花子さんの申請を「承認」/);
  assert.match(t.pushesSince(i)[0].text, /✅ 休みの申請が承認されました/);
  assert.match(t.postback('U_CHIEF', 'a=dec&id=' + r.id + '&v=ok'), /すでに「承認」/);
  const st = t.ok('U_SATO', 'leave.info', {}, '2026-12-08T09:00:00');
  assert.equal(st.available, 16, '3+14-1（使った1日は古い分から引く）');
  assert.equal(st.grants[0].remaining, 2);
  // 部長本人の休みは主管理者へ
  i = t.mark();
  r = t.ok('U_CHIEF', 'request.submit', { type: '休み', kind: '慶弔休暇', from: '2026-12-24', to: '2026-12-25' }, '2026-12-04T12:00:00');
  assert.equal(r.approver, '管理者'); assert.equal(t.pushesSince(i)[0].to, 'U_OWNER');
  // 取消
  t.ok('U_CHIEF', 'request.cancel', { id: r.id });
  assert.equal(t.ok('U_OWNER', 'admin.approvals', {}).length, 0);
});

test('打刻の申請・残業申請・確認が必要・LINEでの修正', () => {
  const t = setup();
  // 位置が取れない → 押した時刻で申請
  let r = t.ok('U_TANAKA', 'clockin.request', {}, '2026-12-04T08:57:00');
  t.ok('U_OWNER', 'admin.decide', { id: r.id, v: 'ok' }, '2026-12-04T09:30:00');
  t.C.resetMemo_();
  let day = t.C.evalDay_(t.C.loadCtx_(), t.C.loadCtx_().membersById[t.ids.tanaka], '2026-12-04', ms('2026-12-04T10:00:00'));
  assert.equal(day.in, 8 * 60 + 57); assert.equal(day.lateMin, 0);
  // 残業申請 30分 → 実際45分
  r = t.ok('U_TANAKA', 'request.submit', { type: '残業', date: '2026-12-04', start: '17:00', end: '17:30', reason: '請求書' }, '2026-12-04T16:30:00');
  assert.match(t.ng('U_SATO', 'request.submit', { type: '残業', date: '2026-12-04', start: '18:00', end: '18:30', reason: 'x' }), /残業申請はありません/);
  assert.match(t.ng('U_TANAKA', 'request.submit', { type: '残業', date: '2026-12-05', start: '17:00', end: '17:20', reason: 'x' }), /15分単位/);
  t.ok('U_OWNER', 'admin.decide', { id: r.id, v: 'ok' });
  t.postback('U_TANAKA', 'a=out', '2026-12-04T17:45:00');
  // 12/3（木）は出勤したまま退勤なし、12/5（土）は来ていない
  t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-03T08:50:00');
  const items = t.ok('U_OWNER', 'admin.confirm', {}, '2026-12-07T09:00:00');
  const texts = items.map((x) => x.name + ':' + x.date + ':' + x.code);
  assert.ok(texts.includes('田中 優子:2026-12-04:申請より長い残業'));
  assert.ok(texts.includes('田中 優子:2026-12-03:退勤なし'));
  assert.ok(texts.includes('田中 優子:2026-12-05:未出勤'));
  // LINEで退勤を直す → 印が消え、変更記録が残る
  t.ok('U_OWNER', 'admin.fix', { id: t.ids.tanaka, date: '2026-12-03', field: '退勤', value: '17:05' });
  const ch = t.g.book.getSheetByName('変更記録').data.slice(1);
  assert.ok(ch.some((row) => row[1] === '山田 太郎' && row[5] === '退勤' && row[7] === '17:05' && row[8] === 'LINEで修正'));
  // 確認済みにする
  const ot = items.find((x) => x.code === '申請より長い残業');
  t.ok('U_OWNER', 'admin.check', { key: ot.key, text: ot.text });
  const after = t.ok('U_OWNER', 'admin.confirm', {}).map((x) => x.code + x.date);
  assert.ok(!after.includes('退勤なし2026-12-03')); assert.ok(!after.includes('申請より長い残業2026-12-04'));
  // 一般は管理者の操作ができない
  assert.match(t.ng('U_SATO', 'admin.confirm', {}), /権限/);
});

test('有給：入社6か月で自動付与し本人に通知、8割未満は保留', () => {
  const t = setup();
  t.at('2026-11-21T09:00:00');
  const n = t.ok('U_OWNER', 'admin.member.add', { name: '新人 一郎', dept: '管理部', role: '一般', join: '2026/6/1' });
  t.ok('U_NEW', 'invite.accept', { code: n.code });
  const p = t.minute('2026-12-01T06:00:00');
  const g = t.g.book.getSheetByName('有給付与').data.find((row) => row[2] === '新人 一郎');
  assert.equal(g[3], '2026/12/01'); assert.equal(g[4], 10); assert.equal(g[5], '2028/11/30');
  assert.ok(p.some((x) => x.to === 'U_NEW' && /有給が10日付与されました/.test(x.text)));
  // 出勤率：利用開始日以降のデータで判定（全部欠勤なら保留）
  t.C.resetMemo_();
  const c = t.C.loadCtx_();
  const rate = t.C.attendanceRate_(c, c.membersById[t.ids.sato], '2026-11-21', '2026-11-30');
  assert.equal(rate, 0);
});

test('メンバー管理・部署の設定（営業の退勤ON）・権限', () => {
  const t = setup();
  t.g.props.RICHMENUS = JSON.stringify({ member6: 'rm6', member5: 'rm5', adminMe6: 'ra6', adminMe5: 'ra5' });
  let i = t.mark();
  t.ok('U_OWNER', 'admin.dept.save', { name: '営業', needOut: true });
  const links = t.g.calls.slice(i).filter((c) => /\/user\/U_\w+\/richmenu\//.test(c.url)).map((c) => c.url.replace(/.*\/user\//, ''));
  assert.ok(links.includes('U_SATO/richmenu/rm6'));
  const m = t.ok('U_OWNER', 'admin.members', {});
  assert.equal(m.depts.find((d) => d.name === '営業').needOut, true);
  // 個別の勤務時間は主管理者だけ
  t.ok('U_OWNER', 'admin.member.add', { name: '副 管理', dept: '管理部', role: '管理者', join: '2020/1/1' });
  const sub = t.C.loadCtx_().members.find((x) => x.name === '副 管理');
  t.ok('U_SUB', 'invite.accept', { code: sub.code });
  assert.match(t.ng('U_SUB', 'admin.member.edit', { id: t.ids.tanaka, name: '田中 優子', dept: '管理部', role: '一般', hours: { from: '2026/12/7', to: '2027/1/10', start: '11:00', end: '17:00' } }), /主管理者だけ/);
  t.ok('U_OWNER', 'admin.member.edit', { id: t.ids.tanaka, name: '田中 優子', dept: '管理部', role: '一般', join: '2022/5/1', hours: { from: '2026/12/7', to: '2027/1/10', start: '11:00', end: '17:00' } });
  const r = t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-07T10:59:00');
  assert.equal(r.lateMin, 0);
  // 退職 → 使えなくなる、元に戻す
  t.ok('U_OWNER', 'admin.member.retire', { id: t.ids.sato }, '2026-12-08T09:00:00');
  assert.match(t.ng('U_SATO', 'record', {}), /まだ登録されていません/);
  t.ok('U_OWNER', 'admin.member.undo', { id: t.ids.sato });
  t.ok('U_SATO', 'record', {});
  // 招待中の取り消し
  const x = t.ok('U_OWNER', 'admin.member.add', { name: '取消 太郎', dept: '営業', role: '一般' });
  t.ok('U_OWNER', 'admin.member.delete', { id: x.id });
  assert.ok(!t.C.loadCtx_().members.some((mm) => mm.name === '取消 太郎'));
});

test('トーク：使い方・よくある質問・今日の状況・月の集計・報告書のデータ', () => {
  const t = setup();
  assert.match(t.say('U_SATO', '使い方', '2026-12-04T09:00:00'), /使い方はこちらです/);
  assert.match(t.say('U_SATO', '押し忘れた'), /打刻の申請/);
  assert.match(t.say('U_STRANGER', 'こんにちは'), /招待リンク/);
  t.ok('U_SATO', 'contact.submit', { type: '休み', range: '1日', reason: '体調不良', paid: true }, '2026-12-04T08:00:00');
  t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-04T09:03:00');
  const s = t.postback('U_OWNER', 'a=status', '2026-12-04T10:20:00');
  assert.match(s, /■営業（10:00始業）/); assert.match(s, /🏠 休み：佐藤 花子\n　　有給・体調不良/);
  assert.match(s, /🕐 遅刻：田中 優子\n　　9:03着・3分・連絡なし/);
  assert.match(t.postback('U_SATO', 'a=status'), /管理者だけ/);
  const sum = t.postback('U_OWNER', 'a=summary', '2026-12-20T08:00:00');
  assert.match(sum, /田中 優子（管理部）\n　出勤1日・遅刻1回（3分）/);
  t.C.resetMemo_();
  const data = t.C.reportData_({ from: '2026-11-21', to: '2026-12-20' }, ms('2026-12-21T07:00:00'));
  const sato = data.summary.find((r) => r[0] === '佐藤 花子');
  assert.equal(sato[8], 1, '有給1日');
  assert.ok(data.details.some((r) => r[0] === '田中 優子' && /遅刻 3分（連絡なし）/.test(r[3])));
});

test('一人ずつのページ：書き換えると勤怠と変更記録に反映', () => {
  const t = setup();
  t.ok('U_TANAKA', 'clockin', NEAR, '2026-12-04T09:05:00');
  t.C.resetMemo_();
  t.C.refreshAllPages_(ms('2026-12-04T12:00:00'));
  const sh = t.g.book.getSheetByName('👤田中 優子');
  const row = sh.data.findIndex((r) => r[7] === '2026-12-04') + 1;
  assert.equal(sh.data[row - 1][2], '9:05');
  assert.match(sh.data[row - 1][5], /遅刻5分（連絡なし）/);
  sh.set(row, 3, '8:59');
  t.C.onSheetEdit({ range: sh.getRange(row, 3), value: '8:59', oldValue: '9:05', user: { getEmail: () => 'boss@example.com' } });
  const row2 = sh.data.findIndex((r) => r[7] === '2026-12-04');
  assert.doesNotMatch(sh.data[row2][5], /遅刻/);
  assert.ok(t.g.book.getSheetByName('変更記録').data.some((r) => r[1] === 'boss@example.com' && r[7] === '8:59'));
});

test('Webhookのキーが違えば無視、IDトークンが不正ならエラー', () => {
  const t = setup();
  const i = t.mark();
  t.C.doPost({ parameter: { key: 'wrong' }, postData: { contents: JSON.stringify({ events: [{ type: 'message', replyToken: 'x', source: { type: 'user', userId: 'U_SATO' }, message: { type: 'text', text: '使い方' } }] }) } });
  assert.equal(t.g.calls.length, i);
  const out = JSON.parse(t.C.doPost({ parameter: {}, postData: { contents: JSON.stringify({ action: 'me', idToken: 'fake', data: {} }) } }).text);
  assert.equal(out.ok, false);
});
