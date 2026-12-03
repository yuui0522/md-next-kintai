/**
 * LINE Messaging API と LINEログイン
 * 秘密の値（アクセストークンなど）はスクリプトプロパティに保存し、コードやGitHubには書かない。
 */
const LINE_API = 'https://api.line.me/v2/bot';
const LINE_DATA_API = 'https://api-data.line.me/v2/bot';

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }

function lineFetch_(url, payload, method, extra) {
  const token = prop_('LINE_CHANNEL_ACCESS_TOKEN');
  if (!token) throw new Error('LINEのアクセストークンが未設定です（メニュー「② LINEの接続」）');
  const opt = Object.assign({ method: method || 'post', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true }, extra || {});
  if (payload != null) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  const res = UrlFetchApp.fetch(url.indexOf('http') === 0 ? url : LINE_API + url, opt);
  const code = res.getResponseCode(), text = res.getContentText();
  let body; try { body = JSON.parse(text); } catch (e) { body = text; }
  if (code >= 300) console.error('LINE ' + url + ' ' + code + ' ' + text);
  return { code: code, body: body };
}

function toMsg_(m) { return typeof m === 'string' ? { type: 'text', text: cut_(m, 5000) } : m; }
function cut_(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function reply_(token, messages) {
  if (!token || !messages || !messages.length) return;
  lineFetch_('/message/reply', { replyToken: token, messages: [].concat(messages).slice(0, 5).map(toMsg_) });
}

/** プッシュ（無料プランの月200通に数えられる） */
function push_(uid, messages) {
  if (!uid) return;
  try {
    const r = lineFetch_('/message/push', { to: uid, messages: [].concat(messages).slice(0, 5).map(toMsg_) });
    if (r.code === 429) recordError_('通知', '今月の送信できる通数の上限に達したため、通知を送れませんでした');
  } catch (e) {
    recordError_('通知', e); // 通知に失敗しても、打刻や申請そのものは止めない
  }
}
function pushOwners_(messages) { owners_(loadCtx_()).forEach(function (m) { push_(m.uid, messages); }); }

/** 今月送った通数と上限 */
function quota_() {
  const used = lineFetch_('/message/quota/consumption', null, 'get').body;
  const limit = lineFetch_('/message/quota', null, 'get').body;
  return { used: used && used.totalUsage, limit: limit && limit.type === 'limited' ? limit.value : null };
}

/** LIFFから送られたIDトークンを検証して、LINEユーザーIDを返す（なりすまし防止） */
function verifyIdToken_(idToken) {
  if (!idToken) throw new Error('ログインの情報がありません。LINEから開き直してください');
  const cache = CacheService.getScriptCache();
  const ck = 'idt:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  const hit = cache.get(ck);
  if (hit) return hit;
  const res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', muteHttpExceptions: true,
    payload: { id_token: idToken, client_id: prop_('LINE_LOGIN_CHANNEL_ID') || '' },
  });
  if (res.getResponseCode() !== 200) throw new Error('ログインの有効期限が切れました。画面を閉じて、もう一度開いてください');
  const sub = JSON.parse(res.getContentText()).sub;
  cache.put(ck, sub, 300);
  return sub;
}

/* ---------- メッセージの部品 ---------- */
function pb_(label, data, displayText) { const a = { type: 'postback', label: cut_(label, 20), data: data }; if (displayText) a.displayText = displayText; return a; }
function uriAct_(label, uri) { return { type: 'uri', label: cut_(label, 20), uri: uri }; }
function msgAct_(label, text) { return { type: 'message', label: cut_(label, 20), text: text || label }; }
function withQuick_(msg, actions) { msg = toMsg_(msg); msg.quickReply = { items: actions.slice(0, 13).map(function (a) { return { type: 'action', action: a }; }) }; return msg; }
function buttons_(alt, text, actions) { return { type: 'template', altText: cut_(alt, 400), template: { type: 'buttons', text: cut_(text, 160), actions: actions.slice(0, 4) } }; }
function confirmTpl_(alt, text, a, b) { return { type: 'template', altText: cut_(alt, 400), template: { type: 'confirm', text: cut_(text, 240), actions: [a, b] } }; }

/** LIFFのURL（画面の種類を p= で指定） */
function liffUrl_(page, params) {
  const id = settings_().liffId;
  let q = 'p=' + encodeURIComponent(page);
  Object.keys(params || {}).forEach(function (k) { q += '&' + k + '=' + encodeURIComponent(params[k]); });
  return 'https://liff.line.me/' + id + '?' + q;
}

function parseQuery_(s) {
  const o = {};
  String(s || '').split('&').forEach(function (kv) { if (!kv) return; const i = kv.indexOf('='); o[decodeURIComponent(i < 0 ? kv : kv.slice(0, i))] = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1)); });
  return o;
}
