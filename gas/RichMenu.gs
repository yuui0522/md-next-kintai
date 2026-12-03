/**
 * リッチメニュー（トーク画面の下のボタン）
 * 6種類：メンバー用（退勤あり6つ／退勤なし5つ）、管理者用（自分の勤怠タブ×2、管理者タブ×2）
 * 画像は GitHub Pages の /richmenu/<名前>.png に置いておき、ここから読み込んで登録する。
 */
const RM_W = 2500, RM_H = 1686, RM_STRIP = 236, RM_ROW = (RM_H - RM_STRIP) / 2;

function rmArea_(x, y, w, h, action) { return { bounds: { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) }, action: action }; }

/** 下の6つ（または5つ）のボタン */
function memberGrid_(six) {
  const y1 = RM_STRIP, y2 = RM_STRIP + RM_ROW, c = RM_W / 3;
  const top = six
    ? [rmArea_(0, y1, c, RM_ROW, uriAct_('出勤', liffUrl_('clockin'))), rmArea_(c, y1, c, RM_ROW, pb_('退勤', 'a=out', '退勤')), rmArea_(2 * c, y1, c, RM_ROW, uriAct_('連絡', liffUrl_('contact')))]
    : [rmArea_(0, y1, 2 * c, RM_ROW, uriAct_('出勤', liffUrl_('clockin'))), rmArea_(2 * c, y1, c, RM_ROW, uriAct_('連絡', liffUrl_('contact')))];
  return top.concat([
    rmArea_(0, y2, c, RM_ROW, uriAct_('休み申請', liffUrl_('leave'))),
    rmArea_(c, y2, c, RM_ROW, uriAct_('その他の申請', liffUrl_('request'))),
    rmArea_(2 * c, y2, c, RM_ROW, uriAct_('自分の記録', liffUrl_('record'))),
  ]);
}
function adminGrid_() {
  const y1 = RM_STRIP, y2 = RM_STRIP + RM_ROW, c = RM_W / 3;
  return [
    rmArea_(0, y1, c, RM_ROW, pb_('今日の状況', 'a=status', '今日の状況')),
    rmArea_(c, y1, c, RM_ROW, uriAct_('承認待ち', liffUrl_('admin-approvals'))),
    rmArea_(2 * c, y1, c, RM_ROW, uriAct_('確認が必要', liffUrl_('admin-confirm'))),
    rmArea_(0, y2, c, RM_ROW, uriAct_('メンバー管理', liffUrl_('admin-members'))),
    rmArea_(c, y2, c, RM_ROW, pb_('月の集計', 'a=summary', '月の集計')),
    rmArea_(2 * c, y2, c, RM_ROW, uriAct_('スプレッドシート', ss_().getUrl())),
  ];
}
function helpArea_(x, w) { return rmArea_(x, 0, w, RM_STRIP, uriAct_('使い方', liffUrl_('help'))); }
function tabAreas_(meAlias, admAlias) {
  return [
    rmArea_(0, 0, 1000, RM_STRIP, { type: 'richmenuswitch', richMenuAliasId: meAlias, data: 'tab=me' }),
    rmArea_(1000, 0, 1000, RM_STRIP, { type: 'richmenuswitch', richMenuAliasId: admAlias, data: 'tab=adm' }),
    helpArea_(2000, 500),
  ];
}

function richMenuDefs_() {
  return [
    { name: 'member6', areas: [helpArea_(0, RM_W)].concat(memberGrid_(true)) },
    { name: 'member5', areas: [helpArea_(0, RM_W)].concat(memberGrid_(false)) },
    { name: 'adminMe6', alias: 'mdk-me6', areas: tabAreas_('mdk-me6', 'mdk-adm6').concat(memberGrid_(true)) },
    { name: 'adminMe5', alias: 'mdk-me5', areas: tabAreas_('mdk-me5', 'mdk-adm5').concat(memberGrid_(false)) },
    { name: 'adminAdm6', alias: 'mdk-adm6', areas: tabAreas_('mdk-me6', 'mdk-adm6').concat(adminGrid_()) },
    { name: 'adminAdm5', alias: 'mdk-adm5', areas: tabAreas_('mdk-me5', 'mdk-adm5').concat(adminGrid_()) },
  ];
}

/** 全部作り直す（設定の画面URL・LIFF IDが入っている必要あり） */
function setupRichMenus_() {
  const s = settings_();
  if (!s.appUrl || !s.liffId) throw userError_('設定シートの「画面のURL」と「LIFF ID」を先に入れてください');
  const p = PropertiesService.getScriptProperties();
  const old = JSON.parse(p.getProperty('RICHMENUS') || '{}');
  const ids = {};
  richMenuDefs_().forEach(function (d) {
    const res = lineFetch_('/richmenu', { size: { width: RM_W, height: RM_H }, selected: true, name: d.name, chatBarText: 'メニュー', areas: d.areas });
    if (res.code !== 200) throw new Error('リッチメニュー「' + d.name + '」を作れませんでした：' + JSON.stringify(res.body));
    const id = res.body.richMenuId;
    const img = UrlFetchApp.fetch(s.appUrl + '/richmenu/' + d.name + '.png', { muteHttpExceptions: true });
    if (img.getResponseCode() !== 200) throw new Error('メニューの画像が見つかりません：' + s.appUrl + '/richmenu/' + d.name + '.png');
    const up = lineFetch_(LINE_DATA_API + '/richmenu/' + id + '/content', null, 'post', { contentType: 'image/png', payload: img.getBlob().getBytes() });
    if (up.code !== 200) throw new Error('メニューの画像を登録できませんでした：' + JSON.stringify(up.body));
    ids[d.name] = id;
    if (d.alias) {
      const a = lineFetch_('/richmenu/alias', { richMenuAliasId: d.alias, richMenuId: id });
      if (a.code !== 200) lineFetch_('/richmenu/alias/' + d.alias, { richMenuId: id });
    }
  });
  lineFetch_('/user/all/richmenu/' + ids.member6, null, 'post');
  p.setProperty('RICHMENUS', JSON.stringify(ids));
  Object.keys(old).forEach(function (k) { if (old[k] !== ids[k]) lineFetch_('/richmenu/' + old[k], null, 'delete'); });
  resetCtx_();
  loadCtx_().members.forEach(function (m) { if (m.uid && m.status === STATUS.ACTIVE) linkRichMenu_(m); });
  return ids;
}

function linkRichMenu_(m) {
  const ids = JSON.parse(PropertiesService.getScriptProperties().getProperty('RICHMENUS') || '{}');
  const dept = loadCtx_().depts[m.dept];
  const six = !!(dept && dept.needOut);
  const id = ids[(m.isAdmin ? 'adminMe' : 'member') + (six ? '6' : '5')];
  if (id && m.uid) lineFetch_('/user/' + m.uid + '/richmenu/' + id, null, 'post');
}
function unlinkRichMenu_(uid) { lineFetch_('/user/' + uid + '/richmenu', null, 'delete'); }
