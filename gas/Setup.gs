/**
 * スプレッドシートの「勤怠管理」メニューと初期設定
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('勤怠管理')
    .addItem('① 初期設定（シートを作る）', 'menuSetupSheets')
    .addItem('② LINEの接続', 'menuSetupLine')
    .addItem('③ Webhook URLをLINEに登録', 'menuSetupWebhook')
    .addItem('④ リッチメニューを作る', 'menuSetupRichMenus')
    .addItem('⑤ 自動処理を開始する', 'menuStartTriggers')
    .addItem('⑥ 最初の管理者（自分）の招待リンクを作る', 'menuOwnerInvite')
    .addSeparator()
    .addItem('一人ずつのページを今すぐ更新', 'menuRefreshPages')
    .addItem('報告書を今すぐ作る（前の期間）', 'menuReportPrev')
    .addItem('報告書を今すぐ作る（今の期間・途中まで）', 'menuReportCur')
    .addItem('有給管理簿を作る', 'menuLeaveLedger')
    .addItem('バックアップを今すぐ作る', 'menuBackup')
    .addToUi();
}

function ui_() { return SpreadsheetApp.getUi(); }
function ask_(title, msg) {
  const r = ui_().prompt(title, msg, ui_().ButtonSet.OK_CANCEL);
  return r.getSelectedButton() === ui_().Button.OK ? r.getResponseText().trim() : null;
}
function safely_(fn) {
  resetMemo_();
  try { fn(); } catch (e) { ui_().alert('うまくいきませんでした', e.message, ui_().ButtonSet.OK); if (!e.userFacing) logError_('メニュー', e); }
}

function menuSetupSheets() {
  safely_(function () {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ss.setSpreadsheetTimeZone(TZ);
    const props = PropertiesService.getScriptProperties();
    props.setProperty('SPREADSHEET_ID', ss.getId());
    if (!props.getProperty('WEBHOOK_KEY')) props.setProperty('WEBHOOK_KEY', Utilities.getUuid().replace(/-/g, ''));
    Object.keys(HEADERS).forEach(function (name) {
      let sh = ss.getSheetByName(name);
      if (!sh) sh = ss.insertSheet(name);
      if (sh.getLastRow() === 0) {
        sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold').setBackground('#e8f0fe');
        sh.setFrozenRows(1);
      }
      (TEXT_COLUMNS[name] || []).forEach(function (h) {
        const c = HEADERS[name].indexOf(h) + 1;
        if (c > 0) sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@');
      });
    });
    resetMemo_();
    if (table_(SHEETS.DEPTS).rows.length === 0) sheet_(SHEETS.DEPTS).getRange(2, 1, DEFAULT_DEPTS.length, DEFAULT_DEPTS[0].length).setValues(DEFAULT_DEPTS);
    if (table_(SHEETS.SETTINGS).rows.length === 0) sheet_(SHEETS.SETTINGS).getRange(2, 1, DEFAULT_SETTINGS.length, 3).setValues(DEFAULT_SETTINGS);
    const st = sheet_(SHEETS.SETTINGS); st.setColumnWidth(1, 260); st.setColumnWidth(2, 260); st.setColumnWidth(3, 520);
    // 選ぶ形にして書き間違いを防ぐ
    const dv = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
    const mem = sheet_(SHEETS.MEMBERS), dep = sheet_(SHEETS.DEPTS), hol = sheet_(SHEETS.HOLIDAYS);
    mem.getRange(2, HEADERS['従業員'].indexOf('権限') + 1, 500, 1).setDataValidation(dv([ROLE.MEMBER, ROLE.CHIEF, ROLE.ADMIN, ROLE.OWNER]));
    mem.getRange(2, HEADERS['従業員'].indexOf('状態') + 1, 500, 1).setDataValidation(dv([STATUS.INVITED, STATUS.ACTIVE, STATUS.RETIRED]));
    ['退勤の打刻', '退勤押し忘れのお知らせ'].forEach(function (h) { dep.getRange(2, HEADERS['部署'].indexOf(h) + 1, 20, 1).setDataValidation(dv(['する', 'しない'])); });
    dep.getRange(2, HEADERS['部署'].indexOf('残業申請') + 1, 20, 1).setDataValidation(dv(['あり', 'なし']));
    resetMemo_();
    ['シート1', 'Sheet1'].forEach(function (n) { const s = ss.getSheetByName(n); if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s); });
    ui_().alert('① 完了', '必要なシートを作りました。\n「設定」シートに、会社の位置（緯度・経度）、利用開始日、画面のURL、LIFF IDを入れてから、② に進んでください。', ui_().ButtonSet.OK);
  });
}

function menuSetupLine() {
  safely_(function () {
    const token = ask_('② LINEの接続（1/2）', 'LINE Developers の Messaging API チャネル →「Messaging API設定」の一番下にある\n「チャネルアクセストークン（長期）」を貼り付けてください。');
    if (!token) return;
    const res = UrlFetchApp.fetch(LINE_API + '/info', { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw userError_('アクセストークンを確認できませんでした。貼り間違いがないか確認してください。');
    const props = PropertiesService.getScriptProperties();
    props.setProperty('LINE_CHANNEL_ACCESS_TOKEN', token);
    const login = ask_('② LINEの接続（2/2）', 'LINE Developers の「LINEログイン」チャネル →「チャネル基本設定」にある\n「チャネルID」（数字）を貼り付けてください。');
    if (!login || !/^\d+$/.test(login)) throw userError_('LINEログインのチャネルIDは数字です。もう一度 ② を実行してください。');
    props.setProperty('LINE_LOGIN_CHANNEL_ID', login);
    ui_().alert('② 完了', '「' + JSON.parse(res.getContentText()).displayName + '」に接続しました。\n次に、Apps Scriptで「デプロイ → 新しいデプロイ → ウェブアプリ」として公開し、③ に進んでください。', ui_().ButtonSet.OK);
  });
}

function menuSetupWebhook() {
  safely_(function () {
    const url = ask_('③ Webhook URLをLINEに登録', 'ウェブアプリのURL（https://script.google.com/macros/s/…/exec）を貼り付けてください。');
    if (!url) return;
    const base = url.split('?')[0];
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(base)) throw userError_('末尾が /exec のURLを貼り付けてください。');
    const r = lineFetch_('/channel/webhook/endpoint', { endpoint: base + '?key=' + prop_('WEBHOOK_KEY') }, 'put');
    if (r.code !== 200) throw userError_('登録できませんでした：' + JSON.stringify(r.body));
    PropertiesService.getScriptProperties().setProperty('API_URL', base);
    ui_().alert('③ 完了', 'Webhook URLを登録しました。\n画面（GitHub Pages）の config.js の API_URL にも、同じURL（?key= なし）を入れてください：\n\n' + base + '\n\n※LINE Developersの「検証」でエラーが出ることがありますが、GASの仕組みによるもので、実際には動きます。', ui_().ButtonSet.OK);
  });
}

function menuSetupRichMenus() {
  safely_(function () { setupRichMenus_(); ui_().alert('④ 完了', 'リッチメニューを作りました。LINEのトーク画面を開き直すと表示されます。', ui_().ButtonSet.OK); });
}

function menuStartTriggers() {
  safely_(function () {
    ScriptApp.getProjectTriggers().forEach(function (t) { if (['minuteJob', 'onSheetEdit'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('minuteJob').timeBased().everyMinutes(1).create();
    ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create();
    ui_().alert('⑤ 完了', '自動処理を開始しました。\n・毎分：通知、押し忘れのお知らせ、一人ずつのページの更新\n・毎朝6時：有給の付与\n・毎月' + (settings_().closingDay + 1) + '日の朝7時：報告書\n・毎週月曜3時：バックアップ', ui_().ButtonSet.OK);
  });
}

function menuOwnerInvite() {
  safely_(function () {
    const name = ask_('⑥ 最初の管理者（1/3）', 'あなたの名前を入れてください（例：山田 太郎）');
    if (!name) return;
    const depts = Object.keys(loadCtx_().depts);
    const dept = ask_('⑥ 最初の管理者（2/3）', '部署を入れてください（' + depts.join(' / ') + '）');
    if (depts.indexOf(dept) < 0) throw userError_('部署は「' + depts.join('」「') + '」のどれかを入れてください');
    const join = ask_('⑥ 最初の管理者（3/3）', '入社日を入れてください（例：2019/4/1）');
    const r = addMember_({ isOwner: true }, { name: name, dept: dept, role: ROLE.OWNER, join: join }, now_());
    ui_().alert('⑥ 完了', 'あなたを「主管理者」として登録しました。\nこのリンクをスマホで開いてください（LINEが開き、友だち追加と登録をします）：\n\n' + r.url + '\n\n今の有給は「有給付与」シートに、付与日ごとに入力してください。', ui_().ButtonSet.OK);
  });
}

function menuRefreshPages() { safely_(function () { refreshAllPages_(now_()); ui_().alert('一人ずつのページを更新しました'); }); }
function menuReportPrev() { safely_(function () { const s = settings_(), cur = periodOf_(dateKey_(now_()), s.closingDay); const r = sendReport_(periodOf_(addDaysKey_(cur.from, -1), s.closingDay), now_()); ui_().alert('報告書を作りました', 'PDF：' + r.pdfUrl + '\nExcel：' + r.xlsxUrl + '\n（管理者のLINEにも届けました）', ui_().ButtonSet.OK); }); }
function menuReportCur() { safely_(function () { const r = buildReport_(periodOf_(dateKey_(now_()), settings_().closingDay), now_()); ui_().alert('報告書を作りました（今の期間・途中まで）', 'PDF：' + r.pdfUrl + '\nExcel：' + r.xlsxUrl, ui_().ButtonSet.OK); }); }
function menuLeaveLedger() { safely_(function () { const n = buildLeaveLedger_(now_()); ui_().alert('有給管理簿を作りました（' + n + '行）。「有給管理簿」シートを見てください'); }); }
function menuBackup() { safely_(function () { backup_(now_()); ui_().alert('バックアップを作りました（Googleドライブの「' + APP_NAME + ' バックアップ」フォルダ）'); }); }
