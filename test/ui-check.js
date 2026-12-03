// 画面の動作確認（Playwrightが入っている環境で： node test/ui-check.js）
// 見本のAPI（docs/mock-api.js）を使って、主な画面のボタンを押し、エラーが出ないか確かめる。
const path = require('path');
const { chromium } = require('playwright');
const BASE = 'file://' + path.resolve(__dirname, '../docs/index.html');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/static\.line-scdn\.net|cdnjs/, (r) => r.abort());
  const errs = [];
  const open = async (q) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(q + ': ' + e.message)); await p.goto(BASE + '?mock=1&' + q); await p.waitForTimeout(600); return p; };
  const expect = async (p, word, label) => { const t = await p.textContent('#app'); if (!t.includes(word)) errs.push(label + ': 「' + word + '」が表示されませんでした'); else console.log('OK', label); };
  let p = await open('p=clockin&role=member'); await p.click('button:has-text("出勤する")'); await p.waitForTimeout(500); await expect(p, '出勤しました', '出勤');
  p = await open('p=clockin&role=member&place=out'); await expect(p, '会社に着いてから', '範囲外');
  p = await open('p=clockin&role=member&place=fail'); await expect(p, '上司に打刻を申請する', '位置が取れない');
  p = await open('p=contact&role=member'); await p.click('text=電車・バスの遅延'); await p.click('button:has-text("送信する")'); await p.waitForTimeout(500); await expect(p, '連絡しました', '遅刻の連絡');
  p = await open('p=leave&role=member'); await p.fill('input[type=date] >> nth=0', '2026-12-07'); await p.click('text=有給（1日）'); await p.fill('textarea', '私用'); await p.click('button:has-text("申請する")'); await p.waitForTimeout(500); await expect(p, '申請しました', '休み申請');
  p = await open('p=record&role=owner'); await expect(p, '日ごとの記録', '自分の記録');
  p = await open('p=help&role=member'); await expect(p, '困ったとき', '使い方');
  p = await open('p=admin-approvals&role=owner'); await p.click('button.btn:has-text("承認") >> nth=0'); await p.waitForTimeout(500); await expect(p, '「承認」にしました', '承認');
  p = await open('p=admin-confirm&role=owner'); await expect(p, '確認済み', '確認が必要');
  p = await open('p=admin-members&role=owner'); await p.click('.tabs >> text=部署の設定'); await expect(p, '退勤の打刻', '部署の設定');
  await b.close();
  if (errs.length) { console.error('NG\n' + errs.join('\n')); process.exit(1); }
  console.log('すべてOK');
})();
