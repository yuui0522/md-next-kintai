/**
 * 社労士さんへの報告書（休み・遅刻）と、年次有給休暇管理簿
 */

function reportData_(period, nowMs) {
  const ctx = loadCtx_();
  const lastKey = period.to < dateKey_(nowMs) ? period.to : dateKey_(nowMs);
  const summary = [], details = [];
  ctx.members.forEach(function (m) {
    if (m.status === STATUS.INVITED) return;
    if (m.retireKey && m.retireKey < period.from) return;
    const dept = ctx.depts[m.dept] || {};
    const sum = { work: 0, late: 0, lateMin: 0, lateNoContact: 0, delay: 0, outside: 0, paid: 0, absent: 0, special: 0, other: 0, early: 0, ot: 0, holidayWork: 0 };
    eachDay_(period.from, lastKey, function (k) {
      const r = evalDay_(ctx, m, k, nowMs);
      addToSum_(sum, r);
      const items = [];
      if (r.plan.leave) leaveItems_(r.plan.leave).forEach(function (it) { items.push(it.label.replace('（午後・早退）', '（午後）') + (r.plan.leave.reason ? '・' + r.plan.leave.reason : '')); });
      if (r.lateType === '遅延') items.push('遅延（電車・バス、連絡あり）' + hmText_(r.in) + '着');
      else if (r.lateMin > 0) items.push('遅刻 ' + r.lateMin + '分（' + r.lateType + '）' + hmText_(r.in) + '着');
      if (r.early) items.push('早退 ' + hmText_(r.earlyAt));
      if (r.holidayWork) items.push('休日出勤 ' + hmText_(r.in) + (r.out != null ? '〜' + hmText_(r.out) : ''));
      if (dept.ot && r.otMin > 0) items.push('残業 ' + durText_(r.otMin) + (r.otReq ? '' : '（申請なし）'));
      if (r.plan.expected && r.in == null && !r.outside && k < dateKey_(nowMs)) items.push('出勤の記録なし（要確認）');
      items.forEach(function (t) { details.push([m.name, m.dept, slashDate_(k) + '（' + WEEKDAYS[dowOfKey_(k)] + '）', t]); });
    });
    summary.push([m.name, m.dept, sum.work, sum.late, sum.lateMin, sum.lateNoContact, sum.delay, sum.early, sum.paid, sum.absent, sum.special, sum.other, sum.holidayWork, dept.ot ? durText_(sum.ot) : '―']);
  });
  return { summary: summary, details: details };
}

const REPORT_HEAD = ['名前', '部署', '出勤日数', '遅刻(回)', '遅刻(分)', '遅刻のうち連絡なし(回)', '遅延(回)', '早退(回)', '有給(日)', '欠勤(日)', '慶弔休暇(日)', 'その他の休み(日)', '休日出勤(日)', '残業(時間)'];

function folder_(propKey, name) {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty(propKey);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* 消された */ } }
  const f = DriveApp.createFolder(name);
  p.setProperty(propKey, f.getId());
  return f;
}

/** 報告書を作って、管理者のLINEにリンクを届ける */
function sendReport_(period, nowMs) {
  const r = buildReport_(period, nowMs);
  const open = confirmItems_(nowMs).filter(function (x) { return x.date >= period.from && x.date <= period.to; }).length;
  pushOwners_(buttons_('勤怠報告書ができました', '📊 ' + slashDate_(period.from) + '〜' + slashDate_(period.to) + ' の勤怠報告書ができました' + (open ? '\n⚠️ まだ確認していないものが' + open + '件あります' : ''), [
    uriAct_('PDFを開く', r.pdfUrl), uriAct_('Excelを開く', r.xlsxUrl),
  ].concat(open ? [uriAct_('確認が必要を開く', liffUrl_('admin-confirm'))] : [])));
  return r;
}

function buildReport_(period, nowMs) {
  const data = reportData_(period, nowMs);
  const folder = folder_('REPORT_FOLDER_ID', APP_NAME + ' 報告書');
  const title = '勤怠報告書_' + period.from.replace(/-/g, '') + '-' + period.to.replace(/-/g, '');
  // 同じ期間の古い報告書は消す（作り直しのとき）
  [title, title + '.xlsx', title + '.pdf'].forEach(function (n) { const it = folder.getFilesByName(n); while (it.hasNext()) it.next().setTrashed(true); });
  const book = SpreadsheetApp.create(title);
  const s1 = book.getSheets()[0];
  s1.setName('一覧');
  s1.getRange(1, 1).setValue('勤怠報告書　' + slashDate_(period.from) + '〜' + slashDate_(period.to) + '　（' + APP_NAME + '・' + stamp_(nowMs).slice(0, 16) + ' 作成）').setFontWeight('bold');
  s1.getRange(3, 1, 1, REPORT_HEAD.length).setValues([REPORT_HEAD]).setFontWeight('bold').setBackground('#e8f0fe');
  if (data.summary.length) s1.getRange(4, 1, data.summary.length, REPORT_HEAD.length).setValues(data.summary);
  s1.getRange(4 + data.summary.length + 1, 1).setValue('※遅延（電車・バスの遅延で連絡があったもの）は遅刻に含めていません。遅刻は1分単位です。');
  const s2 = book.insertSheet('明細');
  s2.getRange(1, 1, 1, 4).setValues([['名前', '部署', '日付', '内容']]).setFontWeight('bold').setBackground('#e8f0fe');
  if (data.details.length) s2.getRange(2, 1, data.details.length, 4).setValues(data.details);
  s2.setColumnWidth(4, 420);
  SpreadsheetApp.flush();
  const file = DriveApp.getFileById(book.getId());
  file.moveTo(folder);
  const token = ScriptApp.getOAuthToken();
  const base = 'https://docs.google.com/spreadsheets/d/' + book.getId() + '/export?';
  const xlsx = folder.createFile(UrlFetchApp.fetch(base + 'format=xlsx', { headers: { Authorization: 'Bearer ' + token } }).getBlob().setName(title + '.xlsx'));
  const pdf = folder.createFile(UrlFetchApp.fetch(base + 'format=pdf&size=A4&portrait=false&fitw=true&gridlines=true', { headers: { Authorization: 'Bearer ' + token } }).getBlob().setName(title + '.pdf'));
  settings_().reportViewers.forEach(function (mail) { [file, xlsx, pdf].forEach(function (f) { try { f.addViewer(mail); } catch (e) { logError_('報告書の共有', e); } }); });
  return { sheetUrl: book.getUrl(), xlsxUrl: xlsx.getUrl(), pdfUrl: pdf.getUrl(), summary: data.summary };
}

/** 年次有給休暇管理簿（法律で作成・保存が必要な帳簿） */
function buildLeaveLedger_(nowMs) {
  const ctx = loadCtx_(), today = dateKey_(nowMs);
  const rows = [];
  ctx.members.forEach(function (m) {
    if (m.status === STATUS.INVITED) return;
    const alloc = allocateLeave_(memberGrants_(ctx, m), paidUsages_(ctx, m));
    alloc.grants.sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (g) {
      rows.push([m.name, m.dept, slashDate_(g.date), g.days, slashDate_(g.expiry), g.preUsed || 0, g.uses.map(function (u) { return slashDate_(u.key) + (u.days < 1 ? '(半日)' : ''); }).join('、'), g.used, g.expiry < today ? '消滅（' + g.remaining + '日）' : g.remaining]);
    });
  });
  const ss = ss_();
  let sh = ss.getSheetByName('有給管理簿');
  if (!sh) sh = ss.insertSheet('有給管理簿');
  sh.clear();
  const head = ['名前', '部署', '付与日（基準日）', '付与日数', '消える日', '開始前に使った日数', '取得した日', '使った日数', '残り'];
  sh.getRange(1, 1).setValue('年次有給休暇管理簿（' + stamp_(nowMs).slice(0, 10) + ' 時点）').setFontWeight('bold');
  sh.getRange(2, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#e8f0fe');
  if (rows.length) sh.getRange(3, 1, rows.length, head.length).setValues(rows);
  sh.setColumnWidth(7, 420);
  return rows.length;
}
