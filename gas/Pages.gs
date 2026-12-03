/**
 * 一人ずつのページ（スプレッドシートの「👤名前」シート）
 * 出勤・退勤のマスを書き換えると、勤怠シートに反映され、変更記録が残る。
 */
const PAGE_HEAD_ROW = 4;
const PAGE_COLS = ['日付', '予定', '出勤', '退勤', '会社からの距離(m)', '内容', '印', 'キー'];

function pageName_(m) { return '👤' + m.name; }

function markDirty_(id) {
  const p = PropertiesService.getScriptProperties();
  const cur = (p.getProperty('dirtyPages') || '').split(',').filter(Boolean);
  if (cur.indexOf(id) < 0) { cur.push(id); p.setProperty('dirtyPages', cur.join(',')); }
}

function refreshDirtyPages_(nowMs, limit) {
  const p = PropertiesService.getScriptProperties();
  const cur = (p.getProperty('dirtyPages') || '').split(',').filter(Boolean);
  if (!cur.length) return;
  const todo = cur.slice(0, limit), rest = cur.slice(limit);
  p.setProperty('dirtyPages', rest.join(','));
  const ctx = loadCtx_();
  todo.forEach(function (id) { const m = ctx.membersById[id]; if (m) regenPage_(m, nowMs); });
}

function refreshAllPages_(nowMs) {
  resetCtx_();
  activeMembers_(loadCtx_()).forEach(function (m) { regenPage_(m, nowMs); });
}

function regenPage_(m, nowMs) {
  const ctx = loadCtx_(), today = dateKey_(nowMs);
  const p = periodOf_(today, ctx.settings.closingDay);
  const ss = ss_();
  let sh = ss.getSheetByName(pageName_(m));
  if (!sh) sh = ss.insertSheet(pageName_(m));
  sh.clear();
  const rows = [], marks = [];
  const sum = { work: 0, late: 0, lateMin: 0, lateNoContact: 0, delay: 0, outside: 0, paid: 0, absent: 0, special: 0, early: 0, ot: 0, holidayWork: 0 };
  eachDay_(p.from, p.to, function (k) {
    const r = evalDay_(ctx, m, k, nowMs);
    if (k <= today) addToSum_(sum, r);
    const plan = r.plan;
    const planText = !plan.workday ? plan.offReason : (plan.effStart != null ? hmText_(plan.effStart) + '〜' + hmText_(plan.effEnd) : '');
    rows.push([mdw_(k), planText, hmText_(r.in), hmText_(r.out), r.att && r.att.dist != null ? r.att.dist : '', dayNotes_(r), r.flags.map(function (f) { return '⚠️' + f.code; }).join(' '), k]);
    marks.push(r.flags.length ? 'flag' : !plan.workday ? 'off' : '');
  });
  const st = leaveStatus_(ctx, m, today);
  const dept = ctx.depts[m.dept] || {};
  sh.getRange(1, 1).setValue(m.name + '（' + m.dept + '）　' + slashDate_(p.from) + '〜' + slashDate_(p.to)).setFontWeight('bold').setFontSize(14);
  sh.getRange(2, 1).setValue('出勤 ' + sum.work + '日／遅刻 ' + sum.late + '回（計' + sum.lateMin + '分・うち連絡なし' + sum.lateNoContact + '回）／遅延 ' + sum.delay + '回／有給 ' + sum.paid + '日／欠勤 ' + sum.absent + '日' + (dept.ot ? '／残業 ' + durText_(sum.ot) : '') + '／有給の残り ' + st.available + '日');
  sh.getRange(3, 1).setValue('出勤・退勤のマスは書き換えられます（「9:05」のように入力。変更は「変更記録」シートに残ります）').setFontColor('#666666');
  sh.getRange(PAGE_HEAD_ROW, 1, 1, PAGE_COLS.length).setValues([PAGE_COLS]).setFontWeight('bold').setBackground('#e8f0fe');
  if (rows.length) {
    const body = sh.getRange(PAGE_HEAD_ROW + 1, 1, rows.length, PAGE_COLS.length);
    sh.getRange(PAGE_HEAD_ROW + 1, 3, rows.length, 2).setNumberFormat('@');
    body.setValues(rows);
    marks.forEach(function (mk, i) {
      if (mk) sh.getRange(PAGE_HEAD_ROW + 1 + i, 1, 1, PAGE_COLS.length - 1).setBackground(mk === 'flag' ? '#fdecea' : '#f1f3f4');
    });
  }
  sh.getRange(1, PAGE_COLS.length).setValue(m.id);
  sh.hideColumns(PAGE_COLS.length);
  sh.setFrozenRows(PAGE_HEAD_ROW);
  sh.setColumnWidth(6, 360);
}

/** 一人ずつのページを手で書き換えたとき（インストール型の編集トリガー） */
function onSheetEdit(e) {
  try {
    const sh = e.range.getSheet(), name = sh.getName();
    if (name.indexOf('👤') !== 0) return;
    const col = e.range.getColumn(), row = e.range.getRow();
    if (row <= PAGE_HEAD_ROW || (col !== 3 && col !== 4) || e.range.getNumRows() > 1 || e.range.getNumColumns() > 1) return;
    resetMemo_();
    const id = str_(sh.getRange(1, PAGE_COLS.length).getValue());
    const key = keyOf_(sh.getRange(row, PAGE_COLS.length).getValue());
    const m = loadCtx_().membersById[id];
    if (!m || !key) return;
    const who = (e.user && e.user.getEmail && e.user.getEmail()) || 'スプレッドシート';
    try {
      editTime_(who, m, key, col === 3 ? '出勤' : '退勤', e.value == null ? '' : e.value, 'スプレッドシートで修正', now_());
    } catch (err) {
      e.range.setValue(e.oldValue == null ? '' : e.oldValue);
      e.range.setNote(err.message);
      return;
    }
    resetCtx_();
    regenPage_(loadCtx_().membersById[id], now_());
  } catch (err) {
    logError_('一人ずつのページの編集', err);
  }
}
