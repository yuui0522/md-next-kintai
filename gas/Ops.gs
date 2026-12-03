/**
 * エラーの記録と通知、バックアップ
 */

/** エラー記録シートに書くだけ（通知はしない） */
function recordError_(where, e) {
  const msg = e && e.message ? e.message : String(e);
  console.error(where + ': ' + msg);
  try { insert_(SHEETS.ERRORS, { '日時': stamp_(now_()), '場所': where, '内容': msg }); } catch (x) { /* 記録できなくても続ける */ }
}

function logError_(where, e) {
  const msg = e && e.message ? e.message : String(e);
  console.error(where + ': ' + msg + (e && e.stack ? '\n' + e.stack : ''));
  try { insert_(SHEETS.ERRORS, { '日時': stamp_(now_()), '場所': where, '内容': msg }); } catch (x) { /* シートがないときは記録だけあきらめる */ }
  try {
    const cache = CacheService.getScriptCache();
    if (!cache.get('errpush')) { // 通知は1時間に1回まで（通数を使いすぎないように）
      cache.put('errpush', '1', 3600);
      pushOwners_('⚠️ ' + APP_NAME + 'でエラーが起きました\n場所：' + where + '\n内容：' + cut_(msg, 200) + '\n\nスプレッドシートの「エラー記録」シートを確認してください');
    }
  } catch (x) { /* 通知できないときは記録だけ */ }
}

/** スプレッドシートのコピーを保存（新しい8つだけ残す） */
function backup_(nowMs) {
  const folder = folder_('BACKUP_FOLDER_ID', APP_NAME + ' バックアップ');
  const src = DriveApp.getFileById(ss_().getId());
  src.makeCopy(APP_NAME + '_バックアップ_' + dateKey_(nowMs), folder);
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); }).slice(8).forEach(function (f) { f.setTrashed(true); });
}
