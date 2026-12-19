/* MD NEXT勤怠：LINEの中で開く画面（LIFF） */
(function () {
  'use strict';
  const CFG = window.KINTAI_CONFIG || {};
  const PREVIEW = !!window.KINTAI_PREVIEW; // 見本ページに埋め込んだとき
  const MOCK = PREVIEW || new URLSearchParams(location.search).has('mock');
  const $app = document.getElementById('app');
  let idToken = '';
  let ME = null;

  /* ---------- 小さな部品 ---------- */
  function el(tag, attrs) {
    const n = document.createElement(tag);
    const a = attrs || {};
    Object.keys(a).forEach(function (k) {
      const v = a[k];
      if (v == null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
      else if (k === 'class') n.className = v;
      else n.setAttribute(k, v === true ? '' : v);
    });
    for (let i = 2; i < arguments.length; i++) add(n, arguments[i]);
    return n;
  }
  function add(n, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) return c.forEach(function (x) { add(n, x); });
    n.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  function render() { const nodes = []; add({ appendChild: function (x) { nodes.push(x); } }, Array.prototype.slice.call(arguments)); $app.replaceChildren.apply($app, nodes); if (PREVIEW) { const sc = document.getElementById('scr'); if (sc) sc.scrollTop = 0; } else window.scrollTo(0, 0); }
  function card() { return el('div', { class: 'card' }, Array.prototype.slice.call(arguments)); }
  function note(kind, text) { return el('div', { class: 'note ' + kind }, text); }
  function btn(label, kind, onclick) { return el('button', { class: 'btn ' + kind, type: 'button', onclick: onclick }, label); }
  function setTitle(t) { document.getElementById('title').textContent = t; document.title = t + '｜MD NEXT勤怠'; }
  let toastTimer;
  function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 3200); }
  function stateLine(kind, icon, text) { return el('div', { class: 'state' }, el('span', { class: 'badge b-' + kind }, icon), text); }
  function spinner(text) { return card(el('div', { class: 'state' }, text || '読み込んでいます…'), el('div', { class: 'spinner' })); }
  function errorCard(msg) { return card(stateLine('warn', '!', 'うまくいきませんでした'), el('p', {}, msg || 'エラーが起きました'), btn('もう一度開く', 'grey', function () { location.reload(); })); }
  function closeBtn(label) { return btn(label || '閉じる', 'grey', closeWin); }
  function closeWin() { if (MOCK) return toast('（見本なので閉じません）'); try { liff.closeWindow(); } catch (e) { history.back(); } }
  function goPage(p) { if (PREVIEW && window.KINTAI_PREVIEW_OPEN) return window.KINTAI_PREVIEW_OPEN('p=' + p); const u = new URL(location.href); u.search = '?p=' + p + (MOCK ? '&mock=1' : ''); location.href = u.toString(); }
  function tag(text, kind) { return el('span', { class: 'tag ' + kind }, text); }
  function statusTag(s) { return tag(s, s === '承認' ? 'ok' : s === '承認待ち' ? 'wait' : s === '取消' ? 'grey' : 'ng'); }

  /** 選択肢（ラジオボタン） */
  function radios(name, options, checked, two) {
    const box = el('div', { class: 'choices' + (two ? ' two' : '') });
    options.forEach(function (o) {
      const v = typeof o === 'string' ? o : o.value, l = typeof o === 'string' ? o : o.label;
      box.appendChild(el('label', { class: 'choice' }, el('input', { type: 'radio', name: name, value: v, checked: v === checked }), l));
    });
    box.value = function () { const c = box.querySelector('input:checked'); return c ? c.value : ''; };
    box.onChange = function (fn) { box.addEventListener('change', fn); };
    return box;
  }
  function field(label, input, hint) { return el('label', { class: 'f' }, el('span', {}, label, hint ? el('span', { class: 'muted' }, '　' + hint) : null), input); }
  function input(type, attrs) { return el('input', Object.assign({ type: type }, attrs || {})); }
  function select(options, value) { const s = el('select'); options.forEach(function (o) { s.appendChild(el('option', { value: o, selected: o === value }, o)); }); return s; }
  /** 選ぶ欄＋「その他」を選んだら書ける欄 */
  function selectOther(options, placeholder) {
    const list = options.indexOf('その他') >= 0 ? options : options.concat(['その他']);
    const s = select(['選んでください'].concat(list), '選んでください');
    const t = input('text', { placeholder: placeholder, class: 'hidden' });
    s.addEventListener('change', function () { t.classList.toggle('hidden', s.value !== 'その他'); if (s.value === 'その他') t.focus(); });
    const box = el('div', { class: 'stack' }, s, t);
    box.value = function () { return s.value === 'その他' ? t.value.trim() : s.value === '選んでください' ? '' : s.value; };
    box.isOther = function () { return s.value === 'その他'; };
    return box;
  }
  function tabs(list, current, onPick) {
    const box = el('div', { class: 'tabs' + (list.length === 4 ? ' four' : list.length >= 5 ? ' many' : ''), role: 'group' });
    list.forEach(function (t) { box.appendChild(el('button', { type: 'button', 'aria-pressed': String(t === current), onclick: function () { onPick(t); } }, t)); });
    return box;
  }
  function slash(k) { return k ? k.replace(/-/g, '/') : ''; }
  function times(fromMin, toMin, step) { const out = []; for (let m = fromMin; m <= toMin; m += step) out.push(Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0')); return out; }
  function hm(s) { const m = String(s || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

  /** ボタンを押している間は二重に押せないようにする */
  async function busy(button, fn) {
    if (button.disabled) return;
    const label = button.textContent;
    button.disabled = true; button.textContent = '送信中…';
    try { await fn(); } catch (e) { toast(e.message || 'エラーが起きました'); } finally { button.disabled = false; button.textContent = label; }
  }

  /** LINEの準備（ログイン）が終わるまで待つ */
  let readyOk; const READY = new Promise(function (ok) { readyOk = ok; });
  async function api(action, data) {
    if (MOCK) return window.mockApi(action, data || {});
    await READY;
    const res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: action, idToken: idToken, data: data || {} }) });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'エラーが起きました');
    return j.data;
  }

  /** トークにメッセージを送る（Botが結果を返信する。返信は無料） */
  function say(text) {
    if (MOCK) return Promise.resolve();
    try {
      const c = liff.getContext();
      if (liff.isInClient() && c && c.type === 'utou') return liff.sendMessages([{ type: 'text', text: text }]).catch(function () {});
    } catch (e) { /* トーク以外から開いたとき */ }
    return Promise.resolve();
  }

  /** 開いたときにまとめて受け取ったデータ（1回だけ使う） */
  let PRE = {};
  function pre(key, action, data) {
    if (PRE[key] != null) { const v = PRE[key]; delete PRE[key]; return Promise.resolve(v); }
    return api(action, data);
  }
  /** 位置を取る（出勤のとき） */
  function locate() {
    if (MOCK) return Promise.resolve().then(function () { return window.mockPosition(); });
    return new Promise(function (ok, ng) {
      if (!navigator.geolocation) return ng({ code: 0 });
      navigator.geolocation.getCurrentPosition(function (p) { ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); }, ng, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  }
  /**
   * 送信する前の確認画面。rows: [[項目, 内容], ...]
   * 「戻って直す」で、入力したままの画面に戻る。
   */
  function confirmSend(rows, send, title) {
    const saved = Array.prototype.slice.call($app.childNodes);
    const go = btn('送信する', 'go', function () { busy(go, send); });
    render(card(el('h2', {}, title || 'この内容でよろしいですか？'),
      el('div', { class: 'list' }, rows.filter(function (r) { return r && r[1]; }).map(function (r) {
        return el('div', { class: 'item' }, el('div', { class: 'small muted' }, r[0]), el('div', { style: 'white-space:pre-line;font-weight:700' }, r[1]));
      }))), go, btn('戻って直す', 'grey', function () { $app.replaceChildren.apply($app, saved); window.scrollTo(0, 0); }));
  }
  /** 入力のチェックをして、だめならお知らせを出す */
  function checked(fn) { return function () { try { fn(); } catch (e) { toast(e.message); } }; }

  function loadScript(src) { return new Promise(function (ok, ng) { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ng; document.head.appendChild(s); }); }

  /* ---------- 起動 ---------- */
  /* 前に開いたときの情報を覚えておき、次に開くときはすぐ表示する（そのあと新しい情報に入れかえる） */
  const CACHE = 'kintai-cache-v1';
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (e) { return null; } }
  function saveCache(c) { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch (e) { /* 保存できなくても動く */ } }
  /** 覚えている一覧から、済んだものを消す（次に開いたとき古いものが出ないように） */
  function forget(key, done) { const c = readCache(); if (c && Array.isArray(c[key])) { c[key] = c[key].filter(function (x) { return !done(x); }); saveCache(c); } }
  function jstNow() { const d = new Date(Date.now() + 9 * 3600000); return { day: d.toISOString().slice(0, 10), hm: d.getUTCHours() + ':' + String(d.getUTCMinutes()).padStart(2, '0') }; }
  const FAST = { clockin: 1, clockout: 1, contact: 1, leave: 1, request: 1, help: 1, 'admin-approvals': 1, 'admin-confirm': 1, 'admin-members': 1 };
  const KEEP = ['leave', 'mine', 'contacts', 'makeup', 'approvals', 'confirm', 'members']; // 覚えておく画面のデータ
  let GPS = null; // 出勤の位置 { at, p: Promise }

  function showPage(page, params) {
    if (page === 'help') return pageHelp();
    if (!ME || !ME.registered) { setTitle('MD NEXT勤怠'); return render(card(stateLine('info', 'i', 'まだ登録されていません'), el('p', {}, '管理者から届いた「招待リンク」を開いて登録してください。'))); }
    document.getElementById('who').textContent = ME.member.name + '（' + ME.member.dept + '）';
    (PAGES[page] || pageRecord)(params);
  }

  async function boot() {
    try {
      document.getElementById('who').textContent = '';
      PRE = {};
      const params = new URLSearchParams(PREVIEW ? (window.KINTAI_PREVIEW_QUERY || '') : location.search);
      const page = params.get('p') || 'record';
      if (MOCK && !window.mockApi) await loadScript('mock-api.js');
      // 連絡・休み申請などは、前の情報ですぐに画面を出す（入力しているあいだに新しい情報を受け取る）
      let early = false, touched = false;
      const cache = MOCK ? null : readCache();
      if (FAST[page] && cache && cache.me && cache.me.registered && cache.me.today === jstNow().day) {
        ME = cache.me; ME.now = jstNow().hm;
        KEEP.forEach(function (k) { if (cache[k] != null) PRE[k] = cache[k]; });
        $app.addEventListener('input', function () { touched = true; }, { once: true });
        $app.addEventListener('click', function () { touched = true; }, { once: true });
        PRE.early = true; showPage(page, params); delete PRE.early; early = true;
      }
      // 出勤のときは、LINEの準備と同時に位置を取りはじめる（待ち時間を短くする）
      if (page === 'clockin' && !GPS && !(cache && cache.me && (cache.me.remote || cache.me.noGpsToday))) GPS = { at: Date.now(), p: locate().then(function (p) { return { pos: p }; }, function (e) { return { err: e || {} }; }) };
      if (MOCK) idToken = 'mock';
      else {
        await liff.init({ liffId: CFG.LIFF_ID });
        if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
        idToken = liff.getIDToken();
      }
      readyOk();
      if (page === 'invite') return pageInvite(params.get('c'));
      // 自分の情報と、その画面のデータを1回で受け取る
      const req = { page: page, which: params.get('w') || 'cur' };
      const fresh = {};
      try {
        let b;
        try { b = await api('boot', req); } catch (e) { if (!/この操作はありません/.test(e.message)) throw e; b = { me: await api('me') }; }
        ME = b.me;
        ['today', 'out', 'leave', 'mine', 'contacts', 'makeup', 'record', 'approvals', 'confirm', 'members'].forEach(function (k) { if (b[k] != null) fresh[k] = b[k]; });
        if (ME && ME.registered) {
          const old = readCache() || {}, c = { me: ME };
          KEEP.forEach(function (k) { c[k] = fresh[k] != null ? fresh[k] : old[k]; });
          saveCache(c);
        }
      } catch (e) { if (page !== 'help' && !early) throw e; }
      if (early) {
        // まだ何も触っていなければ、新しい情報で出し直す
        if (!touched) { PRE = fresh; showPage(page, params); }
        return;
      }
      PRE = Object.assign(PRE, fresh);
      showPage(page, params);
    } catch (e) {
      render(errorCard(e.message));
    }
  }

  /* ---------- 出勤 ---------- */
  function pageClockin() {
    setTitle('出勤');
    let pos = null;
    function mapPic(inside) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 260 120'); svg.setAttribute('class', 'map'); svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = '<g stroke="#fff" stroke-width="8"><line x1="0" y1="40" x2="260" y2="40"/><line x1="0" y1="95" x2="260" y2="95"/><line x1="70" y1="0" x2="70" y2="120"/><line x1="190" y1="0" x2="190" y2="120"/></g>' +
        '<circle cx="' + (inside ? 130 : 110) + '" cy="62" r="48" fill="#1fae5b22" stroke="#1fae5b" stroke-width="2" stroke-dasharray="5 4"/>' +
        '<path d="M' + (inside ? 130 : 110) + ' 48c-7 0-12 5-12 12 0 9 12 20 12 20s12-11 12-20c0-7-5-12-12-12z" fill="#e8590c"/>' +
        '<circle cx="' + (inside ? 152 : 228) + '" cy="' + (inside ? 74 : 100) + '" r="7" fill="#1c7ed6" stroke="#fff" stroke-width="3"/>';
      return svg;
    }
    /** 位置は画面を開いたときから取りはじめる（2分より古ければ取り直す） */
    function freshGps() {
      if (!GPS || Date.now() - GPS.at > 120000) { const at = Date.now(); GPS = { at: at, p: locate().then(function (x) { return { pos: x }; }, function (e) { return { err: e || {} }; }) }; }
      return GPS.p;
    }
    function check() {
      if (!(ME.remote || ME.noGpsToday)) freshGps();
      const t = PRE.today; delete PRE.today;
      if (t && t.in) return render(card(stateLine('go', '✓', 'すでに出勤しています'), el('div', { class: 'big' }, t.in)), closeBtn(), undoBlock(t.in));
      const go = btn('出勤する', 'go', function () { busy(go, submit); });
      render(card(el('div', { class: 'center' }, el('div', { style: 'font-size:20px;font-weight:800' }, '出勤しますか？'), el('div', { class: 'muted' }, '今の時刻'), el('div', { class: 'big' }, (t && t.now) || jstNow().hm))),
        go, btn('やめる', 'grey', closeWin), el('p', { class: 'muted small' }, ME.remote || ME.noGpsToday ? '在宅なので、位置の確認はありません。' : '「出勤する」を押したときに、会社にいるか確認します。'));
    }
    function outside() {
      render(card(stateLine('warn', '✕', 'まだ打刻できません'), mapPic(false), el('p', {}, '会社に着いてから押してください。')),
        btn('もう一度ためす', 'grey', function () { GPS = null; check(); }),
        note('info', '遅れそうなときは、メニューの「連絡」から' + (ME.plan.deadline ? ' ' + ME.plan.deadline + ' までに' : '') + '連絡してください。'));
    }
    function poor() {
      render(card(stateLine('late', '!', '位置のずれが大きいようです'), el('p', {}, '少し待ってから、もう一度ためしてください。窓の近くだと取れやすくなります。')),
        btn('もう一度ためす', 'grey', function () { GPS = null; check(); }), requestBlock());
    }
    async function submit() {
      if (ME.remote || ME.noGpsToday) pos = {};
      else {
        const g = await freshGps();
        if (g.err) { GPS = null; return failed(g.err.code === 1); }
        pos = g.pos;
      }
      let r;
      try { r = await api('clockin', pos); } catch (e) {
        GPS = null;
        if (/会社に着いてから/.test(e.message)) return outside();
        if (/位置のずれ/.test(e.message)) return poor();
        throw e;
      }
      await say('出勤しました');
      let head, body;
      if (r.already) { head = stateLine('go', '✓', 'すでに出勤しています'); body = r.in; }
      else if (r.delay) { head = stateLine('go', '✓', '出勤しました'); body = '遅延（連絡あり）のため、遅刻にはなりません'; }
      else if (r.lateMin > 0) { head = stateLine('late', '!', '出勤しました'); body = r.lateMin + '分の遅刻です（今月' + r.lateCount + '回目）'; }
      else { head = stateLine('go', '✓', '出勤しました'); body = r.holidayWork ? '休日出勤として記録しました' : '今日もよろしくお願いします！'; }
      render(card(head, el('div', { class: 'big' }, r.in), el('p', {}, body)), closeBtn(), undoBlock(r.in));
    }
    /** 間違えて押したとき（今日の分だけ。前の日は「打刻の申請」から） */
    function undoBlock(time) {
      const b = btn('出勤を取り消す', 'outline', function () {
        if (!MOCK && !window.confirm(time + ' の出勤を取り消しますか？')) return;
        busy(b, async function () {
          await api('punch.undo', { which: '出勤' });
          render(card(stateLine('info', '↩', '出勤を取り消しました'), el('p', {}, time + ' の出勤を取り消しました。会社に着いたら、もう一度「出勤」を押してください。')), closeBtn());
        });
      });
      return el('div', { class: 'undo' }, el('p', { class: 'muted small' }, '間違えて押したときは'), b);
    }
    function requestBlock() {
      const b = btn('上司に打刻を申請する', 'amber', function () {
        busy(b, async function () {
          const r = await api('clockin.request', {});
          await say('申請しました');
          render(card(stateLine('info', '✓', '打刻を申請しました'), el('p', {}, '押した時刻で申請しました。承認されると、その時刻で出勤が確定します。'), el('p', { class: 'muted small' }, '承認者：' + r.approver)), closeBtn());
        });
      });
      return [el('div', { class: 'muted small' }, '会社にいるのに位置が取れない場合'), b, el('p', { class: 'muted small' }, '今の時刻で申請され、承認されるとその時刻で出勤が確定します。')];
    }
    function failed(denied) {
      render(card(stateLine('late', '!', '位置が取れませんでした'),
        el('ul', { class: 'small' },
          el('li', {}, denied ? 'LINEに位置情報の使用が許可されていません。' : '電波のよい場所で、もう一度お試しください。'),
          el('li', {}, 'iPhone：設定 → LINE → 位置情報 →「このAppの使用中」'),
          el('li', {}, 'Android：設定 → アプリ → LINE → 権限 → 位置情報 →「アプリの使用中のみ許可」'))),
        btn('もう一度ためす', 'grey', function () { GPS = null; check(); }), requestBlock());
    }
    check();
  }

  /* ---------- 退勤 ---------- */
  async function pageClockout() {
    setTitle('退勤');
    let s = PRE.out; delete PRE.out;
    // 前の情報ですぐ開いたとき：出勤・退勤の記録は「退勤する」を押したときに確かめる
    if (!s && PRE.early) s = { needOut: ME.deptInfo.needOut, in: null, out: '', now: jstNow().hm, guess: true };
    if (!s) { render(spinner()); try { s = await api('clockout.info'); } catch (e) { return render(errorCard(e.message)); } }
    if (!s.needOut) return render(card(stateLine('info', 'i', 'この部署は退勤の打刻はありません')), closeBtn());
    if (!s.in && !s.guess) return render(card(stateLine('late', '!', '今日の出勤の記録がありません'), el('p', {}, '先に「出勤」を押してください。押し忘れた日は「その他の申請」→「打刻の申請」から申請できます。')), closeBtn());
    if (s.out) return render(card(stateLine('go', '✓', 'すでに退勤しています'), el('div', { class: 'big' }, s.out)), closeBtn(), undoOut(s.out));
    const go = btn('退勤する', 'go', function () { busy(go, submit); });
    render(card(el('div', { class: 'center' }, el('div', { style: 'font-size:20px;font-weight:800' }, '退勤しますか？'), el('div', { class: 'muted' }, '今の時刻'), el('div', { class: 'big' }, s.now),
      s.in ? el('div', { class: 'muted small' }, '今日の出勤 ' + s.in) : null)), go, btn('やめる', 'grey', closeWin));
    async function submit() {
      let r;
      try { r = await api('clockout'); } catch (e) { return render(card(stateLine('late', '!', '退勤できませんでした'), el('p', {}, e.message)), closeBtn()); }
      await say('退勤しました');
      render(card(stateLine('go', '✓', r.already ? 'すでに退勤しています' : '退勤しました'), el('div', { class: 'big' }, r.out),
        r.already ? null : el('p', {}, r.in + ' 〜 ' + r.out + '　お疲れさまでした！')), closeBtn(), undoOut(r.out));
    }
    function undoOut(time) {
      const b = btn('退勤を取り消す', 'outline', function () {
        if (!MOCK && !window.confirm(time + ' の退勤を取り消しますか？')) return;
        busy(b, async function () {
          await api('punch.undo', { which: '退勤' });
          render(card(stateLine('info', '↩', '退勤を取り消しました'), el('p', {}, time + ' の退勤を取り消しました。仕事が終わったら、もう一度「退勤」を押してください。')), closeBtn());
        });
      });
      return el('div', { class: 'undo' }, el('p', { class: 'muted small' }, '間違えて押したときは'), b);
    }
  }

  /* ---------- 連絡 ---------- */
  function pageContact(params) {
    setTitle('連絡');
    const TABS = ME.remote ? ['遅刻・遅延', '早退します', '時間をずらす', '外出・中抜け', 'あとで働いた'] : ['遅刻・遅延', '外回り', '早退します', '中抜け'];
    let current = params.get('t') === '中抜け' && ME.remote ? '外出・中抜け' : params.get('t') === '外出・中抜け' && !ME.remote ? '中抜け' : TABS.indexOf(params.get('t')) >= 0 ? params.get('t') : TABS[0];
    let leave = null;
    pre('leave', 'leave.info').then(function (l) { leave = l; }).catch(function () {});
    // 送った連絡（間違えたときに取り消せる）。入力中の内容は消さずに、この欄だけ入れ替える
    const sentBox = el('div', {});
    function fillSent(list) {
      sentBox.innerHTML = '';
      if (!list || !list.length) return;
      sentBox.appendChild(card(el('h2', {}, '送った連絡'), el('p', { class: 'muted small' }, '間違えたときは「取り消す」を押して、正しい内容で送り直してください。'),
        el('div', { class: 'list' }, list.map(function (c) {
          const x = c.canCancel ? btn('取り消す', 'grey small', function (ev) {
            if (!MOCK && !window.confirm(c.dateText + ' の「' + c.type + '」の連絡を取り消しますか？')) return;
            busy(ev.currentTarget, async function () {
              await api('contact.cancel', { id: c.id });
              forget('contacts', function (y) { return y.id === c.id; });
              toast('取り消しました');
              const l2 = await api('contact.mine'); fillOpen(l2); fillSent(l2.filter(function (y) { return y.type !== '今日の休み'; }));
            });
          }) : el('p', { class: 'muted small' }, '早退の取り消しは管理者に伝えてください');
          return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, c.dateText), tag(c.type, 'grey')), el('div', { class: 'small' }, c.text), x);
        }))));
    }
    pre('contacts', 'contact.mine').then(function (l) { fillOpen(l); fillSent((l || []).filter(function (c) { return c.type !== '今日の休み'; })); }).catch(function () {});
    // 中抜け中のときは、いちばん上に「戻りました」を出す
    const openBox = el('div', {});
    function fillOpen(list) {
      openBox.innerHTML = '';
      const o = (list || []).find(function (c) { return c.open; });
      if (!o) return;
      const b = btn('戻りました', 'go', function () {
        busy(b, async function () {
          const r = await api('contact.return', { id: o.id });
          forget('contacts', function () { return true; });
          if (r.makeup) PRE.makeup = r.makeup;
          say('戻りました');
          render(card(stateLine('go', '✓', '戻りました'), el('div', { class: 'big' }, r.start + '〜' + r.end), el('p', {}, '中抜けした時間：' + dur(r.min)),
            r.makeup && r.makeup.left > 0 ? note('info', 'あと ' + r.makeup.leftText + ' 働く分があります（期限 ' + slash(r.makeup.deadline) + '）。働いたら「あとで働いた」で送ってください。') : null), closeBtn());
        });
      });
      openBox.appendChild(card(stateLine('late', '⏸', '中抜け中です（' + o.start + '〜）'), el('p', { class: 'small' }, o.text), b, el('p', { class: 'muted small' }, '仕事に戻ったら押してください。押した時刻が戻りの時刻になります。')));
    }
    function deadlineNote() {
      if (!ME.plan.workday) return note('info', '今日はお休みの日です（' + ME.plan.offReason + '）');
      const late = hm(ME.now) > hm(ME.plan.deadline);
      return note(late ? 'late' : 'info', late ? '⏰ 連絡の期限（' + ME.plan.deadline + '）を過ぎています。送ることはできます（連絡ありとして記録します）' : '⏰ 連絡は ' + ME.plan.deadline + ' までにお願いします');
    }
    function draw() {
      const form = ({ '遅刻・遅延': formLate, '外回り': formOutside, '早退します': formEarly, '時間をずらす': formShift, '外出・中抜け': formBreak, '中抜け': formBreak, 'あとで働いた': formMakeup })[current]();
      const top = (current === '外出・中抜け' || current === 'あとで働いた') && ME.remote ? makeupBox : current === '遅刻・遅延' || current === '外回り' ? deadlineNote() : null;
      render(openBox, tabs(TABS, current, function (t) { current = t; draw(); }), top, form, sentBox);
    }
    function done(text, extra) {
      say('連絡しました');
      forget('contacts', function () { return true; }); // 次に開いたとき、新しい一覧を受け取る
      render(card(stateLine('go', '✓', '連絡しました'), el('p', {}, text), extra || null, el('p', { class: 'muted small' }, '間違えたときは、もう一度「連絡」を開くと取り消せます。')), closeBtn());
    }
    function formLate() {
      const day = radios('day', [{ value: ME.today, label: '今日' }, { value: ME.tomorrow, label: '明日（' + slash(ME.tomorrow).slice(5) + '）' }], ME.today, true);
      const reason = radios('reason', ['電車・バスの遅延', '車の渋滞', '寝坊・体調・私用など'], '');
      const detail = input('text', { placeholder: '例：寝坊、通院など（なくてもOK）' });
      const st = hm(ME.plan.start) || hm(ME.deptInfo.start) || 600;
      const eta = select(times(st, st + 180, 5), times(st + 15, st + 15, 5)[0]);
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!reason.value()) throw new Error('理由を選んでください');
        const tmr = day.value() === ME.tomorrow;
        confirmSend([['連絡', '遅刻・遅延'], ['日にち', tmr ? '明日（' + slash(ME.tomorrow) + '）' : '今日'], ['理由', reason.value()], ['詳しい内容', detail.value.trim()], ['到着予定', eta.value]], async function () {
          const r = await api('contact.submit', { type: '遅刻・遅延', date: day.value(), reason: reason.value(), detail: detail.value, eta: eta.value });
          done((tmr ? '明日 ' : '') + (reason.value() === '寝坊・体調・私用など' ? '遅刻' : '遅延（' + reason.value() + '）') + '・' + eta.value + '着予定', r.afterDeadline ? note('late', '期限を過ぎていましたが、連絡ありとして記録しました') : null);
        });
      }));
      return card(el('div', { class: 'stack' }, field('日にち', day, '前の日から送れます'), field('理由', reason), field('理由の詳しい内容', detail, 'なくてもOK'), field('到着予定', eta), b));
    }
    /** 在宅の人だけ：中抜けした時間と、あとで働いた時間の残り */
    const makeupBox = el('div', {});
    function fillMakeup(v) {
      makeupBox.innerHTML = '';
      if (!v) return;
      const head = v.left > 0 ? 'この時間を、あとで働いてください' : '働く分の残りはありません';
      makeupBox.appendChild(card(el('h2', {}, 'あとで働く時間（抜けた分）'),
        el('div', { class: 'big' + (v.left > 0 ? '' : ' muted') }, v.left > 0 ? v.leftText : '0分'),
        el('p', {}, head),
        v.left > 0 && v.deadline ? el('p', { class: 'muted small' }, '期限：' + slash(v.deadline) + '（次の月の締めまで）') : null,
        v.credit > 0 ? el('p', { class: 'muted small' }, '先に働いた分：' + v.creditText + '（次の中抜けから引きます）') : null,
        v.short > 0 ? note('late', '期限までに働けなかった時間があります。和田さんに伝えてください') : null));
    }
    if (ME.remote) pre('makeup', 'makeup.info').then(fillMakeup).catch(function () {});
    function timeForm(kind, opt) {
      const day = input('date', opt.date);
      const s = select(times(opt.from, opt.to - 15, 15), opt.s);
      const e = select(times(opt.from + 15, opt.to, 15), opt.e);
      const detail = input('text', { placeholder: opt.ph });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!day.value) throw new Error('日にちを選んでください');
        if (hm(e.value) <= hm(s.value)) throw new Error('終わりの時刻は、始まりより後にしてください');
        if (opt.needReason && !detail.value.trim()) throw new Error('理由を書いてください');
        confirmSend([['連絡', kind === '中抜け' && ME.remote ? '外出・中抜け' : kind], ['日にち', slash(day.value)], ['時間', s.value + ' 〜 ' + e.value + '（' + dur(hm(e.value) - hm(s.value)) + '）'], [opt.detailLabel, detail.value.trim()]], async function () {
          const r = await api('contact.submit', { type: kind, date: day.value, start: s.value, end: e.value, detail: detail.value.trim() });
          if (r.makeup) PRE.makeup = r.makeup;
          done(slash(day.value).slice(5) + ' ' + (kind === '中抜け' && ME.remote ? '外出・中抜け' : kind) + '・' + s.value + '〜' + e.value,
            r.makeup ? note(r.makeup.left > 0 ? 'info' : 'ok', r.makeup.left > 0 ? 'あと ' + r.makeup.leftText + ' 働く分が残っています（期限 ' + slash(r.makeup.deadline) + '）' : '働く分の残りはありません。おつかれさまでした！') : null);
        });
      }));
      return card(el('div', { class: 'stack' }, opt.info, field('日にち', day, opt.dayHint), el('div', { class: 'row' }, field('始まり', s), el('span', {}, '〜'), field('終わり', e)), field(opt.detailLabel, detail, opt.needReason ? '' : 'なくてもOK'), b));
    }
    function dur(min) { const h = Math.floor(min / 60), m = min % 60; return (h ? h + '時間' : '') + (m || !h ? m + '分' : ''); }
    function formBreak() {
      const mode = radios('bmode', [{ value: 'now', label: '今から抜ける' }, { value: 'plan', label: ME.remote ? '時間を決めて送る（朝からも）' : '時間を決めて送る' }], breakMode, true);
      mode.onChange(function () { breakMode = mode.value(); draw(); });
      return el('div', {}, card(field('どちら？', mode, breakMode === 'now' ? '戻ったら「戻りました」を押します' : ME.remote ? '9:00〜11:00の外出や、先の日の予定など' : '病院の予約など、先の日の予定')), breakMode === 'now' ? formBreakNow() : formBreakPlan());
    }
    let breakMode = 'now';
    function formBreakNow() {
      const detail = input('text', { placeholder: '例：通院、役所' });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!detail.value.trim()) throw new Error('理由を書いてください');
        confirmSend([['連絡', (ME.remote ? '外出・中抜け' : '中抜け') + '（今から）'], ['抜ける時刻', '今（' + jstNow().hm + '）'], ['理由', detail.value.trim()]], async function () {
          await api('contact.submit', { type: '中抜け', open: true, date: ME.today, detail: detail.value.trim() });
          say('中抜けします');
          forget('contacts', function () { return true; });
          render(card(stateLine('late', '⏸', (ME.remote ? '外出・中抜け' : '中抜け') + 'を送りました'), el('p', {}, '戻ったら、もう一度「連絡」を開いて「戻りました」を押してください。')), closeBtn());
        });
      }));
      return card(el('div', { class: 'stack' }, el('div', { class: 'note info' }, el('b', {}, '今から少し抜けるとき'), el('div', { class: 'small' }, '戻ったら「連絡」を開くと「戻りました」ボタンが出ます。' + (ME.remote ? '抜けた時間は、次の月の締めまでに夜などに働いて取り返してください。' : '抜けた時間は記録されます。'))),
        field('理由', detail), b));
    }
    function formBreakPlan() {
      const ahead = new Date(Date.parse(ME.today) + 60 * 86400000).toISOString().slice(0, 10);
      const now = hm(ME.now), st = Math.max(6 * 60, Math.ceil(now / 15) * 15);
      return timeForm('中抜け', {
        date: { min: ME.today, max: ahead, value: ME.today }, dayHint: '先の日も選べます', from: 6 * 60, to: 23 * 60 + 45,
        s: times(st, st, 15)[0], e: times(st + 60, st + 60, 15)[0], ph: '例：通院、役所', needReason: true, detailLabel: '理由',
        info: ME.remote ? el('div', { class: 'note info' }, el('b', {}, '外出・中抜けの予定を送るとき'), el('div', { class: 'small' }, '朝からの外出（例：9:00〜11:00）も、途中で抜けるときもこれで送ってください。抜けた時間は、次の月の締めまでに夜などに働いて取り返してください。始業にかかっても遅刻にはなりません。'))
          : el('div', { class: 'note info' }, el('b', {}, '中抜けの予定を送るとき'), el('div', { class: 'small' }, '病院の予約など、前から決まっている中抜けを送ってください。抜けた時間は記録されます。')),
      });
    }
    function formMakeup() {
      const back = new Date(Date.parse(ME.today) - 7 * 86400000).toISOString().slice(0, 10);
      return timeForm('あとで働いた', {
        date: { min: back, max: ME.today, value: ME.today }, dayHint: '7日前の分まで送れます', from: 0, to: 24 * 60,
        s: '19:00', e: '20:00', ph: '例：資料の作成（なくてもOK）', needReason: false, detailLabel: '内容',
        info: el('div', { class: 'note info' }, el('b', {}, '抜けた分を働いたとき'), el('div', { class: 'small' }, '働き終わってから送ってください。抜けた時間から、古い分から引いていきます。')),
      });
    }
    /** 在宅の人だけ：その日の働く時間をずらす（遅刻にならない） */
    function formShift() {
      const ahead = new Date(Date.parse(ME.today) + 60 * 86400000).toISOString().slice(0, 10);
      const day = input('date', { min: ME.today, max: ahead, value: ME.today });
      const st = hm(ME.deptInfo.start) || 9 * 60, en = hm(ME.deptInfo.end) || 18 * 60;
      const s = select(times(6 * 60, 22 * 60, 15), times(st, st, 15)[0]);
      const e = select(times(6 * 60 + 15, 23 * 60 + 45, 15), times(en, en, 15)[0]);
      const detail = input('text', { placeholder: '例：通院（なくてもOK）' });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!day.value) throw new Error('日にちを選んでください');
        if (hm(e.value) <= hm(s.value)) throw new Error('終わる時刻は、始める時刻より後にしてください');
        confirmSend([['連絡', '時間をずらす'], ['日にち', slash(day.value)], ['働く時間', s.value + ' 〜 ' + e.value], ['理由', detail.value.trim()]], async function () {
          await api('contact.submit', { type: '時間をずらす', date: day.value, start: s.value, end: e.value, detail: detail.value.trim() });
          const when = day.value === ME.today ? '今日' : slash(day.value).slice(5);
          done(when + 'は ' + s.value + '〜' + e.value + ' で働きます', note('info', 'この日だけ、この時間が始業・終業になります。遅刻にはなりません。'));
        });
      }));
      return card(el('div', { class: 'stack' },
        el('div', { class: 'note info' }, el('b', {}, '働く時間をずらすとき'), el('div', { class: 'small' }, '病院などで、その日だけ働く時間を変えるときに送ってください。いつもは ' + (ME.deptInfo.start || '') + '〜' + (ME.deptInfo.end || '') + ' です。')),
        field('日にち', day, '先の日も選べます'), el('div', { class: 'row' }, field('始める', s), el('span', {}, '〜'), field('終わる', e)), field('理由', detail, 'なくてもOK'), b));
    }
    function formOutside() {
      const ahead = new Date(Date.parse(ME.today) + 60 * 86400000).toISOString().slice(0, 10);
      const day = input('date', { min: ME.today, max: ahead, value: ME.today });
      const customer = input('text', { placeholder: '例：〇〇様（なければ空欄）' });
      const purpose = input('text', { placeholder: '例：現地案内、契約、市役所' });
      const area = input('text', { placeholder: '例：箕面市' });
      const retKind = radios('ret', [{ value: 'time', label: '時刻を選ぶ' }, { value: 'none', label: '戻らない' }], 'time', true);
      const end = hm(ME.deptInfo.end) || 18 * 60;
      const ret = select(times(hm(ME.deptInfo.start) || 600, end, 30), '13:00');
      retKind.onChange(function () { ret.disabled = retKind.value() === 'none'; });
      const b = btn('確認へ進む', 'go', checked(function () {
        const cu = customer.value.trim(), pu = purpose.value.trim(), ar = area.value.trim();
        const back = retKind.value() === 'none' ? '戻らない' : ret.value + ' ごろ戻る';
        if (!day.value) throw new Error('日にちを選んでください');
        if (!pu) throw new Error('用件を書いてください');
        if (!ar) throw new Error('エリア（場所）を書いてください');
        confirmSend([['連絡', '外回り'], ['日にち', slash(day.value)], ['お客様名', cu], ['用件', pu], ['エリア', ar], ['戻り', back]], async function () {
          await api('contact.submit', { type: '外回り', date: day.value, customer: cu, purpose: pu, area: ar, ret: retKind.value() === 'none' ? '今日は戻らない' : ret.value });
          const when = day.value === ME.today ? '' : slash(day.value).slice(5) + ' ';
          done(when + '外回り・' + [cu, pu, ar].filter(Boolean).join('・') + '・' + (retKind.value() === 'none' ? '戻らない' : ret.value + '戻り'),
            note('info', retKind.value() === 'none' ? '始業時刻に出勤したことになります。' : '戻ったら、会社で「出勤」を押してください。'));
        });
      }));
      return card(el('div', { class: 'stack' }, field('日にち', day, '先の日も選べます'), field('お客様名', customer, 'なくてもOK'), field('用件', purpose, '自分で書いてください'), field('エリア', area, '自分で書いてください'), field('戻り', el('div', { class: 'stack' }, retKind, ret)), b));
    }
    function formEarly() {
      const pm = ME.deptInfo.pmStart || '14:00';
      const before = hm(ME.now) < hm(pm);
      const reason = radios('reason', ['体調不良', '私用', 'その他'], '', false);
      const detail = input('text', { placeholder: 'その他の理由', class: 'hidden' });
      reason.onChange(function () { detail.classList.toggle('hidden', reason.value() !== 'その他'); });
      const paid = before ? radios('paid', [{ value: '1', label: '午後を有給にする（0.5日）' }, { value: '0', label: '有給を使わない（欠勤）' }], '') : null;
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!reason.value()) throw new Error('理由を選んでください');
        if (reason.value() === 'その他' && !detail.value.trim()) throw new Error('その他の理由を書いてください');
        if (paid && !paid.value()) throw new Error('有給を使うか選んでください');
        confirmSend([['連絡', '早退します（送信した時刻で記録）'], ['理由', reason.value() === 'その他' ? detail.value.trim() : reason.value()], paid ? ['午後', paid.value() === '1' ? '有給にする（0.5日）' : '有給を使わない（欠勤）'] : null], async function () {
          const now = new Date(), t = now.getHours() + ':' + String(now.getMinutes()).padStart(2, '0');
          await api('contact.submit', { type: '早退', reason: reason.value(), detail: detail.value, paid: paid ? paid.value() === '1' : false });
          done('早退 ' + (MOCK ? ME.now : t), note('ok', 'お大事にしてください。'));
        });
      }));
      return card(el('div', { class: 'stack' },
        note('info', '押した時刻（今：' + ME.now + '）で早退として記録します。' + (ME.deptInfo.needOut ? '退勤も同じ時刻で記録します。' : '')),
        field('理由', el('div', { class: 'stack' }, reason, detail)), paid ? field(pm + 'より前なので、午後の扱い', paid) : null, b));
    }
    draw();
  }

  /* ---------- 休み申請（今日の体調不良もここから） ---------- */
  /** 在宅の人の休み申請：休む時間を選ぶ（その時間が「あとで働く時間」に足される） */
  async function pageLeaveRemote() {
    render(spinner());
    let mine = [], sent = [], mk = null;
    try { mine = ((await pre('mine', 'request.mine')) || []).filter(function (q) { return q.type === '休み（時間）' || q.type === '休み'; }); } catch (e) { return render(errorCard(e.message)); }
    try { sent = ((await pre('contacts', 'contact.mine')) || []).filter(function (c) { return /^休み /.test(c.text); }); } catch (e) { /* 一覧なしで続ける */ }
    try { mk = await pre('makeup', 'makeup.info'); } catch (e) { /* 残りが取れなくても申請はできる */ }
    const ahead = new Date(Date.parse(ME.today) + 60 * 86400000).toISOString().slice(0, 10);
    const st = hm(ME.deptInfo.start) || 9 * 60, en = hm(ME.deptInfo.end) || 17 * 60;
    const day = input('date', { min: ME.today, max: ahead, value: ME.today });
    const s = select(times(6 * 60, 23 * 60 + 30, 15), times(st, st, 15)[0]);
    const e = select(times(6 * 60 + 15, 23 * 60 + 45, 15), times(en, en, 15)[0]);
    const reasonBox = el('div', {}), detail = input('text', { placeholder: 'その他の理由', class: 'hidden' });
    const todayNote = el('div', {});
    let reason = null;
    function dur(min) { const h = Math.floor(min / 60), m = min % 60; return (h ? h + '時間' : '') + (m || !h ? m + '分' : ''); }
    // 昼休み（12:00〜13:00）にかかった分は、働く時間に足さない
    function owed(a, b) { return Math.max(0, (b - a) - Math.max(0, Math.min(b, 13 * 60) - Math.max(a, 12 * 60))); }
    const owedText = el('p', { class: 'small' });
    function build() {
      const today = day.value === ME.today, keep = reason ? reason.value() : '';
      const rs = today ? ['体調不良'] : ['体調不良', '私用', 'その他'];
      reason = radios('reason', rs, today ? '体調不良' : rs.indexOf(keep) >= 0 ? keep : '');
      reason.onChange(function () { detail.classList.toggle('hidden', reason.value() !== 'その他'); });
      detail.classList.toggle('hidden', reason.value() !== 'その他');
      reasonBox.replaceChildren(reason, detail);
      todayNote.replaceChildren(today ? note('info', '今日の休みは「体調不良」のときだけ、承認なしですぐ決まります。私用などは前もって申請してください。') : note('info', '前もって休むときは、和田さんの承認が必要です。承認されたら「あとで働く時間」に足されます。'));
      calc();
    }
    function calc() { const a = hm(s.value), b = hm(e.value); owedText.textContent = b > a ? 'あとで働く時間に足される分：' + dur(owed(a, b)) + (a < 13 * 60 && b > 12 * 60 ? '（昼休みの分は引いています）' : '') : ''; }
    day.addEventListener('change', build); s.addEventListener('change', calc); e.addEventListener('change', calc);
    build();
    const b = btn('確認へ進む', 'go', checked(function () {
      if (!day.value) throw new Error('休む日を選んでください');
      const a = hm(s.value), z = hm(e.value);
      if (z <= a) throw new Error('終わりの時刻は、始まりより後にしてください');
      if (!reason.value()) throw new Error('理由を選んでください');
      if (reason.value() === 'その他' && !detail.value.trim()) throw new Error('理由を書いてください');
      const why = reason.value() === 'その他' ? detail.value.trim() : reason.value();
      const today = day.value === ME.today;
      confirmSend([['休む日', today ? '今日（' + slash(ME.today) + '）' : slash(day.value)], ['休む時間', s.value + ' 〜 ' + e.value], ['あとで働く時間', dur(owed(a, z))], ['理由', why]], async function () {
        if (today) {
          const r = await api('contact.submit', { type: '中抜け', leave: true, date: ME.today, start: s.value, end: e.value, detail: why });
          forget('contacts', function () { return true; });
          if (r.makeup) PRE.makeup = r.makeup;
          await say('今日の休みを送りました');
          render(card(stateLine('go', '✓', '今日の休みを送りました'), el('p', {}, s.value + '〜' + e.value + '・' + why), note('ok', '承認なしで決まりました。お大事にしてください。'),
            r.makeup ? note('info', 'あとで働く時間：' + r.makeup.leftText + '（期限 ' + slash(r.makeup.deadline) + '）') : null,
            el('p', { class: 'muted small' }, '間違えたときは、もう一度「休み申請」を開くと取り消せます。')), closeBtn());
          return;
        }
        const r = await api('request.submit', { type: '休み（時間）', date: day.value, start: s.value, end: e.value, reason: why });
        forget('mine', function () { return true; });
        await say('申請しました');
        render(card(stateLine('go', '✓', '申請しました'), el('p', {}, r.summary), el('p', { class: 'muted small' }, '承認者：' + r.approver + '。結果はLINEでお知らせします。')), btn('申請の一覧を見る', 'grey', function () { pageLeave(); }), closeBtn());
      }, today ? '今日の休みを送りますか？' : 'この内容で申請しますか？');
    }));
    const top = card(el('h2', {}, 'あとで働く時間（今の残り）'),
      mk ? el('div', { class: 'big' + (mk.left > 0 ? '' : ' muted') }, mk.left > 0 ? mk.leftText : '0分') : null,
      mk && mk.left > 0 && mk.deadline ? el('p', { class: 'muted small' }, '期限：' + slash(mk.deadline) + '（次の月の締めまで）') : null,
      el('p', { class: 'muted small' }, '休んだ時間はここに足されます。土日や夜などに働いたら「連絡」→「あとで働いた」で送ってください。'));
    const form = card(el('h2', {}, '休みを申請する'), el('div', { class: 'stack' },
      field('休む日', day, '今日も選べます'), todayNote,
      el('div', { class: 'row' }, field('始まり', s), el('span', {}, '〜'), field('終わり', e)), owedText,
      field('理由', reasonBox), b));
    const rows = sent.map(function (c) {
      const x = c.canCancel ? btn('取り消す', 'grey small', function (ev) { busy(ev.currentTarget, async function () { await api('contact.cancel', { id: c.id }); forget('contacts', function (y) { return y.id === c.id; }); toast('取り消しました'); pageLeave(); }); }) : null;
      return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, c.dateText), tag('今日の休み', 'ok')), el('div', { class: 'small' }, c.text.replace(/^休み /, '')), x);
    }).concat(mine.map(function (q) {
      const c = q.status === '承認待ち' ? btn('取り消す', 'grey small', function (ev) { busy(ev.currentTarget, async function () { await api('request.cancel', { id: q.id }); forget('mine', function (x) { return x.id === q.id; }); toast('取り消しました'); pageLeave(); }); }) : null;
      return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, q.fromText), statusTag(q.status)), el('div', { class: 'small' }, q.type === '休み（時間）' ? q.content.replace('-', '〜') : q.content), c);
    }));
    const list = card(el('h2', {}, '申請の状況'), rows.length ? el('div', { class: 'list' }, rows) : el('p', { class: 'muted' }, 'まだ申請はありません'));
    render(top, form, list);
  }

  async function pageLeave() {
    setTitle('休み申請');
    if (ME.remote) return pageLeaveRemote();
    render(spinner());
    let info, mine, sent = [];
    try { info = await pre('leave', 'leave.info'); mine = (await pre('mine', 'request.mine')).filter(function (q) { return q.type === '休み'; }); } catch (e) { return render(errorCard(e.message)); }
    try { sent = ((await pre('contacts', 'contact.mine')) || []).filter(function (c) { return c.type === '今日の休み'; }); } catch (e) { /* 一覧なしで続ける */ }
    const furi = info.furi || { available: 0, pending: 0, items: [] };
    const bal = card(el('h2', {}, '有給の残り'), el('div', { class: 'row between' }, el('div', { class: 'big' }, info.available + '日'), info.pending ? tag('うち申請中 ' + info.pending + '日', 'wait') : null),
      el('div', { class: 'list' }, info.grants.map(function (g) {
        return el('div', { class: 'item' }, el('div', { class: 'small' }, slash(g.date) + 'にもらった分　残り ', el('b', {}, g.remaining + '日')),
          el('div', { class: 'small', style: g.daysLeft <= 90 && g.remaining > 0 ? 'color:#c92a2a;font-weight:700' : 'color:#5d6773' }, (g.daysLeft <= 90 && g.remaining > 0 ? '⚠️ ' : '') + slash(g.expiry) + 'に消えます（あと' + g.daysLeft + '日）'));
      })),
      info.five ? note(info.five.need > 0 ? 'late' : 'ok', '今年の取得 ' + info.five.taken + '日／5日' + (info.five.need > 0 ? '（あと' + info.five.need + '日・期限 ' + slash(info.five.to) + '）' : '（達成）')) : null);
    const furiLeft = furi.available - furi.pending; // まだ申請していない振替休日
    const furiCard = furi.available > 0 || furi.pending > 0 ? card(el('h2', {}, '🔔 休日出勤した分が残っています'),
      el('div', { class: 'row between' }, el('div', { class: 'big' }, '振替休日 ' + furi.available + '日'), furi.pending ? tag('うち申請中 ' + furi.pending + '日', 'wait') : null),
      el('div', { class: 'list' }, furi.items.map(function (g) {
        return el('div', { class: 'item' }, el('div', { class: 'small' }, slash(g.date) + 'の休日出勤の分　残り ', el('b', {}, g.remaining + '日')),
          el('div', { class: 'small', style: g.daysLeft <= 14 ? 'color:#c92a2a;font-weight:700' : 'color:#5d6773' }, (g.daysLeft <= 14 ? '⚠️ ' : '') + slash(g.expiry) + 'まで使えます（あと' + g.daysLeft + '日）'));
      })),
      furiLeft > 0 ? note('info', '休むときは、有給より先に振替休日から使います。') : null) : null;

    const pm = ME.deptInfo.pmStart || '14:00';
    const from = input('date', { min: ME.today, value: '' });
    const to = input('date', { min: ME.today, value: '' });
    const toField = field('連休のときの最後の日', to, '1日だけなら空欄');
    const range = radios('range', [{ value: '1日', label: '1日' }, { value: '午前', label: '午前半休（' + pm + 'から出勤）' }, { value: '午後', label: '午後半休（' + pm + 'で帰る）' }], '1日');
    const kindBox = el('div', { class: 'stack' });
    const other = input('text', { placeholder: '例：子どもの学校行事、特別休暇など', class: 'hidden' });
    const reasonBox = el('div', { class: 'stack' });
    const detail = input('text', { placeholder: 'その他の理由', class: 'hidden' });
    const todayNote = note('info', '今日の休みは「体調不良」のときだけ、承認なしですぐ決まります。私用などは前もって申請してください。');
    const lastNote = note('late', '⚠️ ' + ME.options.lastMinuteDays + '日前を過ぎた直前の申請です。');
    const furiNote = note('info', '振替休日が残っているので、振替休日から使います（なくなったら有給・欠勤も選べます）。');
    let kind = null, reason = null;
    function isToday() { return from.value === ME.today; }
    function build() {
      const today = isToday(), half = range.value() !== '1日';
      const keepK = kind ? kind.value() : '', keepR = reason ? reason.value() : '';
      // 振替休日が足りるあいだは、有給・欠勤より先に振替休日を使う
      const furiOnly = !ME.remote && furiLeft >= (half ? 0.5 : 1);
      const ks = ME.remote ? [{ value: '欠勤', label: '休み（あとで働く時間に足す）' }] : furiOnly ? [{ value: '振替', label: '振替休日（残り' + furiLeft + '日）' }]
        : [{ value: '有給', label: '有給を使う（残り' + info.available + '日）' }, { value: '欠勤', label: '欠勤（有給を使わない）' }].concat(furiLeft > 0 ? [{ value: '振替', label: '振替休日（残り' + furiLeft + '日）' }] : []);
      if (!today && !half && !ME.remote) ks.push({ value: '慶弔', label: '慶弔休暇' }, { value: 'その他', label: 'その他' });
      kind = radios('kind', ks, ks.some(function (k) { return k.value === keepK; }) ? keepK : furiOnly ? '振替' : ME.remote ? '欠勤' : '');
      furiNote.classList.toggle('hidden', !furiOnly);
      kind.onChange(function () { other.classList.toggle('hidden', kind.value() !== 'その他'); if (kind.value() === 'その他') other.focus(); });
      other.classList.toggle('hidden', kind.value() !== 'その他');
      kindBox.replaceChildren(furiNote, kind, other);
      const rs = today ? ['体調不良'] : ['体調不良', '私用', 'その他'];
      reason = radios('reason', rs, today ? '体調不良' : (rs.indexOf(keepR) >= 0 ? keepR : ''), false);
      reason.onChange(function () { detail.classList.toggle('hidden', reason.value() !== 'その他'); });
      detail.classList.toggle('hidden', reason.value() !== 'その他');
      reasonBox.replaceChildren(reason, detail);
      todayNote.classList.toggle('hidden', !today);
      toField.classList.toggle('hidden', today || half);
      if (today || half) to.value = '';
      lastNote.classList.toggle('hidden', !from.value || today || daysBetween(ME.today, from.value) >= ME.options.lastMinuteDays);
    }
    from.addEventListener('change', function () { if (from.value && from.value < ME.today) from.value = ME.today; to.min = from.value || ME.today; build(); });
    range.onChange(build);
    build();
    const LABEL = {
      '有給': { '1日': '有給（1日）', '午前': '有給（午前半休）', '午後': '有給（午後半休）' },
      '欠勤': { '1日': '欠勤', '午前': '欠勤（午前半休）', '午後': '欠勤（午後半休）' },
      '振替': { '1日': '振替休日（1日）', '午前': '振替休日（午前半休）', '午後': '振替休日（午後半休）' },
      '慶弔': { '1日': '慶弔休暇' }, 'その他': { '1日': 'その他' },
    };
    const b = btn('確認へ進む', 'go', checked(function () {
      if (!from.value) throw new Error('休む日を選んでください');
      if (to.value && to.value < from.value) throw new Error('最後の日は、休む日より後にしてください');
      if (!kind.value()) throw new Error('休みの種類を選んでください');
      if (kind.value() === 'その他' && !other.value.trim()) throw new Error('「その他」の内容を書いてください');
      if (!reason.value()) throw new Error('理由を選んでください');
      if (reason.value() === 'その他' && !detail.value.trim()) throw new Error('その他の理由を書いてください');
      const why = reason.value() === 'その他' ? detail.value.trim() : reason.value();
      const kindText = kind.value() === 'その他' ? 'その他（' + other.value.trim() + '）' : (LABEL[kind.value()] || {})[range.value()];
      if (!kindText) throw new Error('この種類は1日単位です');
      if (isToday()) {
        confirmSend([['休む日', '今日（' + slash(ME.today) + '）'], ['範囲', range.value() === '1日' ? '1日' : range.value() + '半休'], ['種類', kindText], ['理由', why]], async function () {
          const rr = await api('contact.submit', { type: '休み', range: range.value(), reason: '体調不良', kind: kind.value() });
          forget('contacts', function () { return true; });
          if (rr && rr.makeup) PRE.makeup = rr.makeup;
          await say('今日の休みを送りました');
          render(card(stateLine('go', '✓', '今日の休みを送りました'), el('p', {}, (ME.remote ? '休み（' + (range.value() === '1日' ? '1日' : range.value() + '半休') + '）' : kindText) + '・体調不良'), note('ok', '承認なしで決まりました。お大事にしてください。'),
            rr && rr.makeup ? note('info', 'あとで働く時間：' + rr.makeup.leftText + '（期限 ' + slash(rr.makeup.deadline) + '）') : null,
            el('p', { class: 'muted small' }, '間違えたときは、もう一度「休み申請」を開くと取り消せます。')), closeBtn());
        }, '今日の休みを送りますか？');
        return;
      }
      const days = to.value && to.value !== from.value ? slash(from.value) + ' 〜 ' + slash(to.value) : slash(from.value);
      confirmSend([['休む日', days], ['種類', kindText], ['理由', why]], async function () {
        const r = await api('request.submit', { type: '休み', kind: kind.value() === 'その他' ? 'その他' : kindText, other: other.value.trim(), from: from.value, to: to.value || from.value, reason: why });
        await say('申請しました');
        render(card(stateLine('go', '✓', '申請しました'), el('p', {}, r.summary), el('p', { class: 'muted small' }, '承認者：' + r.approver + '。結果はLINEでお知らせします。')), btn('申請の一覧を見る', 'grey', function () { forget('mine', function () { return true; }); pageLeave(); }), closeBtn());
      }, 'この内容で申請しますか？');
    }));
    const form = card(el('h2', {}, '休みを申請する'), el('div', { class: 'stack' },
      field('休む日', from, '今日も選べます'), todayNote, field('範囲', range), toField, field('種類', kindBox), field('理由', reasonBox), lastNote,
      el('p', { class: 'muted small' }, '前もって休むときは、原則' + ME.options.lastMinuteDays + '日前までに申請してください（上司の承認が必要）。'), b));
    const rows = sent.map(function (c) {
      const x = c.canCancel ? btn('取り消す', 'grey small', function (ev) {
        if (!MOCK && !window.confirm(c.dateText + ' の休みを取り消しますか？')) return;
        busy(ev.currentTarget, async function () { await api('contact.cancel', { id: c.id }); forget('contacts', function (y) { return y.id === c.id; }); toast('取り消しました'); pageLeave(); });
      }) : null;
      return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, c.dateText), tag('今日の休み', 'ok')), el('div', { class: 'small' }, c.text), x);
    }).concat(mine.map(function (q) {
      const c = q.status === '承認待ち' ? btn('取り消す', 'grey small', function (ev) { busy(ev.currentTarget, async function () { await api('request.cancel', { id: q.id }); forget('mine', function (x) { return x.id === q.id; }); toast('取り消しました'); pageLeave(); }); }) : null;
      return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, q.fromText + (q.toText ? '〜' + q.toText : '')), statusTag(q.status)), el('div', { class: 'small' }, q.content), c);
    }));
    const list = card(el('h2', {}, '申請の状況'), rows.length ? el('div', { class: 'list' }, rows) : el('p', { class: 'muted' }, 'まだ申請はありません'));
    render(furiCard, bal, form, list);
  }

  /* ---------- その他の申請（打刻・休日出勤・残業） ---------- */
  async function pageRequest(params) {
    setTitle('その他の申請（打刻忘れ・休日出勤など）');
    const TABS = ['打刻の申請', '休日出勤'].concat(ME.deptInfo.ot ? ['残業申請'] : []).concat(ME.remote ? [] : ['在宅勤務']);
    let current = TABS.indexOf(params.get('t')) >= 0 ? params.get('t') : TABS[0];
    let mine = [];
    try { mine = await pre('mine', 'request.mine'); } catch (e) { /* 一覧なしで続ける */ }
    function draw() {
      const type = current === '打刻の申請' ? '打刻' : current === '休日出勤' ? '休日出勤' : current === '在宅勤務' ? '在宅勤務' : '残業';
      const list = mine.filter(function (q) { return q.type === type; });
      render(tabs(TABS, current, function (t) { current = t; draw(); }), type === '打刻' ? formPunch() : type === '休日出勤' ? formHoliday() : type === '在宅勤務' ? formWfh() : formOt(),
        card(el('h2', {}, '申請の状況'), list.length ? el('div', { class: 'list' }, list.map(function (q) {
          const c = q.status === '承認待ち' ? btn('取り消す', 'grey small', function (ev) { busy(ev.currentTarget, async function () { await api('request.cancel', { id: q.id }); forget('mine', function (x) { return x.id === q.id; }); toast('取り消しました'); mine = await api('request.mine'); draw(); }); }) : null;
          return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, q.fromText), statusTag(q.status)), el('div', { class: 'small' }, type === '打刻' ? q.content + ' ' + q.time : type === '在宅勤務' ? '在宅勤務' : q.content.replace('-', '〜')), c);
        })) : el('p', { class: 'muted' }, 'まだ申請はありません')));
    }
    function sent(r) {
      say('申請しました');
      render(card(stateLine('go', '✓', '申請しました'), el('p', {}, r.summary), el('p', { class: 'muted small' }, '承認者：' + r.approver + '。結果はLINEでお知らせします。')), closeBtn());
    }
    function formWfh() {
      const ahead = new Date(Date.parse(ME.today) + 60 * 86400000).toISOString().slice(0, 10);
      const date = input('date', { min: ME.today, max: ahead, value: '' });
      const reason = input('text', { placeholder: '例：子どもの用事、荷物の受け取り（なくてもOK）' });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!date.value) throw new Error('日にちを選んでください');
        confirmSend([['申請', '在宅勤務'], ['日にち', slash(date.value)], ['理由', reason.value.trim()]], async function () {
          sent(await api('request.submit', { type: '在宅勤務', date: date.value, reason: reason.value.trim() }));
        }, 'この内容で申請しますか？');
      }));
      return card(el('div', { class: 'stack' },
        el('div', { class: 'note info' }, el('b', {}, '家で仕事をしたい日'), el('div', { class: 'small' }, '前もって申請してください。承認された日は、家から「出勤」を押せます（位置情報は使いません）。時間や遅刻のルールはいつもと同じです。')),
        field('日にち', date), field('理由', reason, 'なくてもOK'), b));
    }
    function formPunch() {
      const date = input('date', { max: ME.today, value: ME.today });
      const which = radios('which', ['出勤'].concat(ME.deptInfo.needOut ? ['退勤'] : []), '出勤', true);
      const time = input('time', { value: '' });
      const reason = input('text', { placeholder: '例：押し忘れ' });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!date.value) throw new Error('日付を選んでください');
        if (!time.value) throw new Error('時刻を入れてください');
        confirmSend([['申請', '打刻の申請'], ['日付', slash(date.value)], ['どれ', which.value()], ['正しい時刻', time.value], ['理由', reason.value.trim()]], async function () {
          sent(await api('request.submit', { type: '打刻', date: date.value, which: which.value(), time: time.value, reason: reason.value }));
        }, 'この内容で申請しますか？');
      }));
      return card(el('div', { class: 'stack' },
        el('div', { class: 'note info' }, el('b', {}, '打刻を忘れたとき・打刻できなかったとき'), el('div', { class: 'small' }, '「出勤」や「退勤」を押し忘れた日、電波や位置の問題で押せなかった日は、ここから正しい時刻を申請します。承認されると記録が直ります。')),
        field('日付', date), field('どれ', which), field('正しい時刻', time), field('理由', reason), b));
    }
    function formHoliday() {
      const ahead = new Date(Date.parse(ME.today) + 60 * 86400000).toISOString().slice(0, 10);
      const back = new Date(Date.parse(ME.today) - 7 * 86400000).toISOString().slice(0, 10);
      const date = input('date', { min: back, max: ahead, value: '' });
      const st = hm(ME.deptInfo.start) || 9 * 60, en = hm(ME.deptInfo.end) || 17 * 60;
      const s = select(times(6 * 60, 22 * 60, 30), times(st, st, 30)[0]);
      const e = select(times(6 * 60 + 30, 23 * 60, 30), times(en, en, 30)[0]);
      const reason = input('text', { placeholder: '例：決算の準備、イベントの手伝い' });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!date.value) throw new Error('日にちを選んでください');
        if (hm(e.value) <= hm(s.value)) throw new Error('終わりの時刻は、始まりより後にしてください');
        if (!reason.value.trim()) throw new Error('内容（何の仕事か）を書いてください');
        confirmSend([['申請', '休日出勤'], ['日にち', slash(date.value)], ['時間', s.value + ' 〜 ' + e.value], ['内容', reason.value.trim()]], async function () {
          sent(await api('request.submit', { type: '休日出勤', date: date.value, start: s.value, end: e.value, reason: reason.value.trim() }));
        }, 'この内容で申請しますか？');
      }));
      const h = ME.options.furiHours || 5, mo = ME.options.furiMonths || 2;
      return card(el('div', { class: 'stack' },
        el('div', { class: 'note info' }, el('b', {}, 'お休みの日に出勤するとき'), el('div', { class: 'small' }, '前もって申請してください。承認されると、その日は「出勤」ボタンで出勤できます。出勤したら振替休日がもらえて、「休み申請」で使えます（' + h + '時間以上で1日、短いときは半日・' + mo + 'か月以内）。')),
        field('日にち', date, 'お休みの日だけ'), el('div', { class: 'row' }, field('始まり', s), el('span', {}, '〜'), field('終わり', e)), field('内容', reason), b));
    }
    function formOt() {
      const end = hm(ME.deptInfo.end) || 17 * 60;
      const date = input('date', { value: ME.today });
      const s = select(times(end, 23 * 60 + 45, 15), times(end, end, 15)[0]);
      const e = select(times(end + 15, 24 * 60, 15), times(end + 30, end + 30, 15)[0]);
      const reason = input('text', { placeholder: '例：月末の請求書作成' });
      const b = btn('確認へ進む', 'go', checked(function () {
        if (!date.value) throw new Error('日付を選んでください');
        confirmSend([['申請', '残業申請'], ['日付', slash(date.value)], ['時間', s.value + ' 〜 ' + e.value], ['内容', reason.value.trim()]], async function () {
          sent(await api('request.submit', { type: '残業', date: date.value, start: s.value, end: e.value, reason: reason.value }));
        }, 'この内容で申請しますか？');
      }));
      return card(el('div', { class: 'stack' }, note('info', '上司と口頭で相談してから申請してください。長くなりそうなときは、もう一度口頭で相談すればOKです（申請し直しは不要）。'),
        field('日付', date), el('div', { class: 'row' }, field('開始', s), el('span', {}, '〜'), field('終了', e)), field('内容', reason), b));
    }
    draw();
  }

  /* ---------- 自分の記録 ---------- */
  async function pageRecord(params) {
    setTitle('自分の記録');
    let which = params && params.get ? (params.get('w') || 'cur') : 'cur';
    async function draw() {
      render(tabs(['今の期間', '前の期間'], which === 'cur' ? '今の期間' : '前の期間', function (t) { which = t === '今の期間' ? 'cur' : 'prev'; draw(); }), spinner());
      let r;
      try { r = await pre('record', 'record', { which: which }); } catch (e) { return render(errorCard(e.message)); }
      const s = r.sum;
      const tiles = [['出勤', s.work + '日'], ['遅刻', s.late + '回'], ['遅刻の合計', s.lateMin + '分'], ['遅延', s.delay + '回'], ['有給', s.paid + '日'], ['欠勤', s.absent + '日'], ['外回り', s.outside + '回'], ['早退', s.early + '回']];
      if (r.showOt) tiles.push(['残業', Math.floor(s.ot / 60) + ':' + String(s.ot % 60).padStart(2, '0')]);
      const near = r.leave.grants.filter(function (g) { return g.remaining > 0 && g.daysLeft <= 90; })[0];
      render(tabs(['今の期間', '前の期間'], which === 'cur' ? '今の期間' : '前の期間', function (t) { which = t === '今の期間' ? 'cur' : 'prev'; draw(); }),
        card(el('h2', {}, r.fromText + '〜' + r.toText), el('div', { class: 'tiles' }, tiles.map(function (t) { return el('div', { class: 'tile' }, el('b', {}, t[1]), el('span', {}, t[0])); }))),
        card(el('div', { class: 'row between' }, el('span', {}, '有給の残り'), el('b', { style: 'font-size:20px' }, r.leave.available + '日')),
          near ? note('warn', '⚠️ ' + near.remaining + '日が' + slash(near.expiry) + 'に消えます') : null,
          btn('休み申請・有給の詳しい内訳', 'grey small', function () { goPage('leave'); })),
        card(el('h2', {}, '日ごとの記録'), r.days.length ? el('div', { class: 'list' }, r.days.map(function (d) {
          return el('div', { class: 'item' }, el('div', { class: 'row between' }, el('span', { class: 't' }, d.dateText), d.flag ? tag(d.flag, 'ng') : null),
            el('div', { class: 'small' }, d.in ? '出勤 ' + d.in + (r.showOut && d.out ? '　退勤 ' + d.out : '') : ''), d.note ? el('div', { class: 'small muted' }, d.note) : null);
        })) : el('p', { class: 'muted' }, 'まだ記録はありません')));
    }
    draw();
  }

  /* ---------- 使い方 ---------- */
  const FAQ = [
    ['位置が取れない', 'スマホの設定で、LINEの位置情報を「アプリの使用中は許可」にしてください。\niPhone：設定 → LINE → 位置情報\nAndroid：設定 → アプリ → LINE → 権限 → 位置情報\nそれでもダメなら、出勤画面の「上司に打刻を申請する」を押してください。押した時刻で申請されます。'],
    ['出勤・退勤を押し忘れた', 'メニューの「その他の申請」→「打刻の申請」から、日付と正しい時刻を入れて申請してください。承認されると直ります。'],
    ['出勤・退勤を間違えて押した', 'その日のうちなら取り消せます。\n出勤：もう一度「出勤」を開くと「出勤を取り消す」があります。\n退勤：もう一度「退勤」を開くと「退勤を取り消す」があります。\n前の日の分は「その他の申請」→「打刻の申請」から直してください。'],
    ['連絡を間違えて送った', 'もう一度「連絡」を開くと、下に「送った連絡」が出ます。「取り消す」を押してから、正しい内容で送り直してください（今日から先の分だけ）。\n前の日の分と早退は、管理者に伝えてください。'],
    ['今日、体調が悪くて休みたい', 'メニューの「休み申請」で、休む日に今日を選び、理由「体調不良」で送ってください。承認なしですぐ決まります。半休も選べます。'],
    ['休みの申請を取り消したい', '承認される前なら、「休み申請」の画面の下にある「申請の状況」から取り消せます。今日の休みも同じところから取り消せます。承認された後は管理者に連絡してください。'],
    ['休みの日に出勤する（休日出勤）', 'メニューの「その他の申請」→「休日出勤」から、日にちと時間を入れて前もって申請してください。承認されるとその日は出勤ボタンが使えます。出勤した分は振替休日になり、「休み申請」の種類「振替休日」で使えます。'],
    ['有給があと何日あるか見たい', '「自分の記録」か「休み申請」で見られます。いつ何日消えるかも出ています。'],
    ['会社の外から出勤できない', '出勤は会社に着いてから押します。外回りの日は「連絡」→「外回り」で先に連絡し、戻ったら会社で出勤を押してください。'],
    ['LINEが動かない・打刻できない', 'いつものグループLINEに「出勤しました」と送ってください。あとで管理者が記録を直します。'],
    ['途中で抜けたい（病院など）', 'メニューの「連絡」→「中抜け」で、「今から抜ける」を選んで理由を送ってください。戻ったら、同じ画面の「戻りました」を押します。\n抜ける時間が決まっているときは「時間を決めて送る」で、前もって送れます。', 'staff'],
    ['家で働きたい（在宅勤務）', 'メニューの「その他の申請」→「在宅勤務」から、日にちと理由を入れて申請してください。承認されると、その日は会社にいなくても出勤を押せます（位置の確認なし）。', 'staff'],
    ['途中で抜けたい（病院など）', 'メニューの「連絡」→「外出・中抜け」で、「今から抜ける」を選んで理由を送ってください。戻ったら、同じ画面の「戻りました」を押します。\n「9:00〜11:00に病院」のように決まっているときは「時間を決めて送る」で、前もって送れます。\n抜けた時間は「あとで働く時間」に足されます。', 'remote'],
    ['休みたい（時間を選ぶ）', 'メニューの「休み申請」で、日にちと休む時間を選んで送ってください。今日の体調不良は承認なしですぐ決まります。先の日は承認が必要です。\n休んだ時間は「あとで働く時間」に足されます（お昼12:00〜13:00は数えません）。', 'remote'],
    ['抜けた分・休んだ分を働いたとき', 'メニューの「連絡」→「あとで働いた」で、働いた日と時間を送ってください。夜や土日に働いた分もここから送れます（7日前の分まで）。\n「あとで働く時間」の残りと期限（次の月の締め日）は、「連絡」と「休み申請」の画面の上に出ています。', 'remote'],
    ['1日だけ始まる時間が変わる', 'メニューの「連絡」→「時間をずらす」で、その日の始まりと終わりの時間を送ってください。遅刻にはなりません。', 'remote'],
  ];
  function pageHelp() {
    setTitle('使い方');
    const dl = ME && ME.plan ? ME.plan.deadline : '';
    const needOut = ME && ME.deptInfo && ME.deptInfo.needOut;
    const search = input('text', { placeholder: '🔍 困っていることを入力（例：有給）' });
    function step(n, text) { return el('div', { class: 'step' }, el('span', { class: 'n' }, n), el('div', {}, text)); }
    /** 見出しを押すと開く（同じ見出しは1回だけ） */
    function section(icon, bg, title, sub, body) {
      return el('details', { class: 'card help' }, el('summary', {}, el('span', { class: 'ic', style: 'background:' + bg }, icon), el('span', {}, el('b', {}, title), el('div', { class: 'muted small' }, sub))),
        el('div', { class: 'stack small', style: 'margin-top:10px' }, body));
    }
    const remote = !!(ME && ME.remote);
    const NOT_REMOTE = ['会社の外から出勤できない', '位置が取れない', '休みの日に出勤する（休日出勤）', '有給があと何日あるか見たい'];
    const faqs = FAQ.filter(function (f) { return remote ? f[2] !== 'staff' && NOT_REMOTE.indexOf(f[0]) < 0 : f[2] !== 'remote'; }).map(function (f) { return el('details', { class: 'faq' }, el('summary', {}, f[0]), el('div', { style: 'white-space:pre-line' }, f[1])); });
    const sections = [
      remote ? null : section('🔰', '#e6fcf5', 'はじめに', '位置情報の許可（iPhone・Android）',
        el('p', {}, '最初の出勤のとき、「LINEに位置情報の使用を許可しますか？」と出たら「アプリの使用中は許可」を選んでください。位置を確認するのは「出勤」の画面を開いたときだけです。')),
      section('🕘', '#e7f5ff', '毎日の使い方', remote ? '出勤・退勤・連絡（遅刻・時間をずらす・早退）' : '出勤・退勤・連絡（遅刻・外回り・早退）', [
        step('1', remote ? '働き始めるときに、メニューの「出勤」を押す（位置の確認はありません）' : '会社に着いたら、メニューの「出勤」を押す'),
        step('2', '「出勤しますか？」と出たら「出勤する」を押す'),
        step('3', 'LINEに「✅ 出勤しました」と届けば完了'),
        needOut ? step('4', '帰るときはメニューの「退勤」→「退勤しますか？」で「退勤する」を押す') : null,
        note('info', (remote ? '遅れそうなとき・1日だけ時間が変わるとき・早退は「連絡」から' : '遅れそうなとき・外回り・早退は「連絡」から') + (dl ? '（期限 ' + dl + '）' : '') + '。送る前に「この内容でよろしいですか？」と出ます。期限を過ぎても送れます。')]),
      remote ? section('⏸', '#fff9db', '外出・中抜けと、あとで働く', '病院などで抜けるとき、休むとき、その分を働くとき', [
        step('1', '抜けるとき：「連絡」→「外出・中抜け」→「今から抜ける」で理由を送る'),
        step('2', '戻ったら：同じ画面の「戻りました」を押す'),
        step('3', '時間が決まっているとき（9:00〜11:00に病院など）は「時間を決めて送る」で前もって送る'),
        step('4', '休むとき：「休み申請」で休む時間を選ぶ（今日の体調不良は承認なし、先の日は承認が必要）'),
        step('5', '抜けた・休んだ分を働いたら：「連絡」→「あとで働いた」で送る（夜や土日もOK、7日前の分まで）'),
        note('info', '抜けた・休んだ時間は「あとで働く時間」に足されます（お昼12:00〜13:00は数えません）。残りと期限（次の月の締め日まで）は「連絡」と「休み申請」の画面の上に出ています。')])
      : section('🏃', '#fff9db', '中抜け・在宅勤務', '途中で抜けるとき、家で働くとき', [
        step('1', '途中で抜けるとき：「連絡」→「中抜け」→「今から抜ける」で理由を送る'),
        step('2', '戻ったら：同じ画面の「戻りました」を押す'),
        step('3', '抜ける時間が決まっているときは「時間を決めて送る」で前もって送る'),
        step('4', '家で働きたいとき：「その他の申請」→「在宅勤務」で申請する。承認されると、その日は位置の確認なしで出勤できます')]),
      remote ? null : section('🌴', '#f3f0ff', '休みと有給', '休み申請、有給の残りと消える日',
        el('p', {}, '休みはすべて「休み申請」から。前もって決める休みは原則1週間前までに申請します（上司の承認が必要）。今日の体調不良は、休む日に今日を選ぶと承認なしですぐ決まります。半休もここから選べます。休日出勤は「その他の申請」→「休日出勤」から申請し、出勤した分は振替休日として「休み申請」で使えます。有給の残りと消える日は「自分の記録」でも見られます。')),
      section('🆘', '#fff4e6', '困ったとき', 'よくある質問（押し忘れ・押し間違いなど）', faqs),
    ].filter(Boolean);
    search.addEventListener('input', function () {
      const q = search.value.trim();
      faqs.forEach(function (f) { const hit = !q || f.textContent.indexOf(q) >= 0; f.classList.toggle('hidden', !hit); if (q && hit) f.open = true; });
      sections.forEach(function (s) { const hit = !q || s.textContent.indexOf(q) >= 0; s.classList.toggle('hidden', !hit); s.open = !!q && hit; });
    });
    render(search, sections,
      el('div', { class: 'card', style: 'background:#1f2b36;color:#fff' }, 'それでも分からないときは、管理者にLINEか口頭で聞いてください。'));
  }

  /* ---------- 招待リンクから登録 ---------- */
  // 友だち追加していないと、メニューもお知らせも届かない。なので「友だち追加 → 登録」の順にする
  const OA_ID = CFG.OA_ID || '@853ccjcy';
  async function isFriend() {
    if (MOCK) return !/(^|&)friend=0/.test(window.KINTAI_PREVIEW_QUERY || location.search.slice(1)) || window.KINTAI_MOCK_ADDED === true;
    // true＝友だち／false＝まだ／null＝確認できない（LINEの設定によっては確認できない）
    try { return liff.getFriendship ? !!(await liff.getFriendship()).friendFlag : null; } catch (e) { return null; }
  }
  function openAddFriend() {
    if (MOCK) { window.KINTAI_MOCK_ADDED = true; return; }
    const url = 'https://line.me/R/ti/p/' + encodeURIComponent(OA_ID);
    try { liff.openWindow({ url: url, external: false }); } catch (e) { location.href = url; }
  }
  async function pageInvite(code) {
    setTitle('登録');
    // 先に登録して、そのあと友だち追加をしてもらう
    return acceptInvite(code);
  }
  async function acceptInvite(code) {
    render(spinner('登録しています…'));
    try {
      const r = await api('invite.accept', { code: code });
      // 登録のあと、友だち追加をしてもらう（友だちだと確かめられたら出さない）
      const friend = await isFriend();
      let addBox = null;
      if (friend !== true) {
        addBox = card(el('h2', {}, '📱 最後に、友だち追加'),
          el('p', {}, '「MD NEXT勤怠」を友だち追加してください。トーク画面の下にメニューが出て、使えるようになります。'),
          el('p', { class: 'small muted' }, '友だち追加の画面が自動で開きます。開かないときは下のボタンを押してください。'),
          btn('友だち追加する', 'go', function () { openAddFriend(); }));
        // 友だち追加から戻ってきたら「できました」に変える
        const back = async function () {
          if (document.visibilityState !== 'visible') return;
          if ((await isFriend()) === true) {
            document.removeEventListener('visibilitychange', back);
            addBox.replaceChildren(stateLine('go', '✓', '友だち追加できました'), el('p', { class: 'small muted' }, 'トーク画面を開くと、下にメニューが出ています。'));
          }
        };
        document.addEventListener('visibilitychange', back);
        // 登録できたら、そのまま友だち追加の画面を開く（開かなかったときはボタンで）
        setTimeout(function () { try { openAddFriend(); } catch (e) { /* ボタンで追加できる */ } }, 1200);
      }
      if (r.already) return render(card(stateLine('go', '✓', 'すでに登録されています'), el('p', {}, r.name + 'さんとして登録済みです。トーク画面を開き直すと、メニューが表示されます。')), addBox, closeBtn());
      render(card(stateLine('go', '✓', '登録が完了しました'), el('p', {}, r.name + 'さん（' + r.dept + '）、よろしくお願いします。')), addBox,
        card(el('h2', {}, '🔰 はじめに、これだけ'), el('ul', { class: 'small' }, el('li', {}, '出勤は会社に着いてから押す'), el('li', {}, '遅れるときは期限までに「連絡」'), el('li', {}, '最初の出勤で位置情報を「アプリの使用中は許可」に'))),
        btn('使い方を見る', 'grey', function () { goPage('help'); }), closeBtn());
    } catch (e) { render(errorCard(e.message)); }
  }

  /* ---------- 管理者：承認待ち ---------- */
  async function pageApprovals() {
    setTitle('承認待ち');
    render(spinner());
    let list;
    try { list = await pre('approvals', 'admin.approvals'); } catch (e) { return render(errorCard(e.message)); }
    if (!list.length) return render(card(stateLine('go', '✓', '承認待ちはありません')), closeBtn());
    render(note('info', '承認待ち ' + list.length + '件'), list.map(function (q) {
      const box = card(el('div', { class: 'row between' }, el('b', {}, q.name + '（' + q.dept + '）'), tag(q.type, 'info')),
        el('div', {}, q.type === '休み' ? q.content : q.type === '打刻' ? q.content + ' ' + q.time : q.type === '在宅勤務' ? '在宅勤務' : (q.type === '休日出勤' ? '休日出勤 ' : q.type === '残業' ? '残業 ' : q.type + ' ') + q.content.replace('-', '〜')),
        el('div', { class: 'small' }, q.fromText + (q.toText ? '〜' + q.toText : '')),
        q.last ? tag('⚠️ 直前の申請', 'ng') : null, q.reason ? el('div', { class: 'small muted' }, '理由：' + q.reason) : null,
        q.leftText ? el('div', { class: 'small muted' }, q.leftText) : null);
      const act = function (v, label) {
        return btn(label, v === 'ok' ? 'go small' : 'grey small', function (ev) {
          busy(ev.currentTarget, async function () { const r = await api('admin.decide', { id: q.id, v: v }); forget('approvals', function (x) { return x.id === q.id; }); box.replaceChildren(el('div', {}, q.name + 'さんの申請を「' + r.status + '」にしました')); toast('本人にお知らせしました'); });
        });
      };
      box.appendChild(el('div', { class: 'row', style: 'margin-top:8px' }, act('ok', '承認'), q.type === '休み' ? act('alt', '別の日にしてほしい') : act('ng', '承認しない')));
      return box;
    }));
  }

  /* ---------- 管理者：確認が必要 ---------- */
  async function pageConfirm() {
    setTitle('確認が必要');
    render(spinner());
    let items;
    try { items = await pre('confirm', 'admin.confirm'); } catch (e) { return render(errorCard(e.message)); }
    const report = btn('報告書を今すぐ作る（前の期間）', 'grey small', function (ev) {
      busy(ev.currentTarget, async function () {
        const r = await api('admin.report', { which: 'prev' });
        render(card(stateLine('go', '✓', '報告書を作りました'), el('a', { href: r.pdfUrl, class: 'btn grey', target: '_blank' }, 'PDFを開く'), el('a', { href: r.xlsxUrl, class: 'btn grey', target: '_blank', style: 'margin-top:8px' }, 'Excelを開く')), btn('戻る', 'grey', pageConfirm));
      });
    });
    const head = note(items.length ? 'late' : 'ok', items.length ? 'まだ見ていないもの ' + items.length + '件。ここで直したりチェックしたりすると、スプレッドシートにも反映されます。' : '確認が必要なものはありません 🎉');
    render(head, items.map(function (it) {
      const box = card(el('div', { class: 'row between' }, el('b', {}, it.dateText + '　' + it.name), tag(it.code, 'ng')), el('div', { class: 'small' }, it.text));
      const row = el('div', { class: 'row', style: 'margin-top:8px' });
      if (it.field) {
        const t = input('time', { 'aria-label': '正しい' + it.field + 'の時刻', style: 'width:8em' });
        row.appendChild(el('span', { class: 'small' }, it.field));
        row.appendChild(t);
        row.appendChild(btn('直す', 'go small', function (ev) {
          busy(ev.currentTarget, async function () { if (!t.value) throw new Error('時刻を入れてください'); await api('admin.fix', { id: it.id, date: it.date, field: it.field, value: t.value }); forget('confirm', function (x) { return x.key === it.key; }); toast(it.name + 'さんの' + it.field + 'を直しました'); pageConfirm(); });
        }));
      }
      row.appendChild(btn('☑ 確認済み', 'grey small', function (ev) {
        busy(ev.currentTarget, async function () { await api('admin.check', { key: it.key, text: it.dateText + ' ' + it.name + ' ' + it.text }); forget('confirm', function (x) { return x.key === it.key; }); box.remove(); toast('確認済みにしました'); });
      }));
      box.appendChild(row);
      return box;
    }), report);
  }

  /* ---------- 管理者：メンバー管理 ---------- */
  async function pageMembers(params) {
    setTitle('メンバー管理');
    let current = (params && params.get && params.get('t')) || 'メンバー一覧';
    let data;
    async function load() { data = await pre('members', 'admin.members'); }
    try { render(spinner()); await load(); } catch (e) { return render(errorCard(e.message)); }
    const TABS = ['メンバー一覧', '新しく登録', '部署の設定'];
    function shell() { return tabs(TABS, current, function (t) { current = t; draw(); }); }
    function draw() { ({ 'メンバー一覧': list, '新しく登録': addForm, '部署の設定': depts })[current](); }

    function list() {
      render(shell(), data.members.map(function (m) {
        const retired = m.status === '退職', invited = m.status === '招待中';
        const box = card(el('div', { class: 'row between' }, el('b', {}, m.name), tag(m.status, retired ? 'grey' : invited ? 'wait' : 'ok')),
          el('div', { class: 'small muted' }, m.dept + '・' + m.role + (m.join ? '・入社 ' + m.join : '') + '・有給 ' + m.leave + '日'),
          m.hours ? el('div', { class: 'small' }, '🕘 個別の勤務時間：' + m.hours.from + '〜' + m.hours.to + '　' + m.hours.start + '〜' + m.hours.end) : null);
        const row = el('div', { class: 'row', style: 'margin-top:8px' });
        if (!retired) row.appendChild(btn('編集', 'go small', function () { edit(m); }));
        if (invited) {
          row.appendChild(btn('招待リンク', 'grey small', function (ev) { busy(ev.currentTarget, async function () { showInvite(m.name, (await api('admin.member.invite', { id: m.id })).url); }); }));
          row.appendChild(btn('登録を取り消す', 'grey small', function (ev) { busy(ev.currentTarget, async function () { await api('admin.member.delete', { id: m.id }); await load(); toast('取り消しました'); list(); }); }));
        } else if (retired) {
          row.appendChild(btn('元に戻す', 'grey small', function (ev) { busy(ev.currentTarget, async function () { await api('admin.member.undo', { id: m.id }); await load(); toast('元に戻しました'); list(); }); }));
        } else if (m.role !== '主管理者') {
          row.appendChild(btn('退職にする', 'grey small', function () {
            row.replaceChildren(el('div', { class: 'small', style: 'width:100%' }, m.name + 'さんを退職にしますか？LINEで使えなくなります。記録は残ります。'),
              btn('退職にする', 'red small', function (ev) { busy(ev.currentTarget, async function () { await api('admin.member.retire', { id: m.id }); await load(); toast('退職にしました'); list(); }); }),
              btn('やめる', 'grey small', list));
          }));
        }
        box.appendChild(row);
        return box;
      }));
    }

    function edit(m) {
      const name = input('text', { value: m.name });
      const dept = select(data.depts.map(function (d) { return d.name; }), m.dept);
      const roles = ['一般', '管理者'].concat(m.role === '部長' ? ['部長'] : [], data.isOwner || m.role === '主管理者' ? ['主管理者'] : []);
      const role = select(roles, m.role);
      const join = input('text', { value: m.join, placeholder: '2024/4/1' });
      const used = input('number', { value: m.preUsed != null ? m.preUsed : '', min: 0, step: 0.5, inputmode: 'decimal', style: 'width:7em;flex:none' });
      const parts = [field('名前', name), field('部署', dept), field('権限', role), field('入社日', join, '有給の計算に使います'),
        el('div', { class: 'card', style: 'background:#f6f8fa' }, el('h2', {}, '🌴 有給の最初の設定'),
          el('p', { class: 'muted small' }, 'このシステムを使う前に使った有給の日数を入れてください（今も残っている分から使った日数）。入社日から、法律どおりにもらえる日数は自動で計算します。'),
          field('これまでに使った有給', el('div', { class: 'row', style: 'flex-wrap:nowrap;align-items:center' }, used, el('span', { style: 'flex:none' }, '日')), '0.5日単位'),
          el('div', { class: 'small' }, '今の残り：', el('b', {}, m.leave + '日')))];
      let hf, ht, hs, he, clear = false;
      if (data.isOwner) {
        const h = m.hours || {};
        hf = input('date', { value: h.from ? h.from.replace(/\//g, '-') : '' }); ht = input('date', { value: h.to ? h.to.replace(/\//g, '-') : '' });
        hs = input('time', { value: h.start ? h.start.padStart(5, '0') : '' }); he = input('time', { value: h.end ? h.end.padStart(5, '0') : '' });
        parts.push(el('div', { class: 'card', style: 'background:#f6f8fa' }, el('h2', {}, '🕘 勤務時間を変える（期間つき）'), el('p', { class: 'muted small' }, 'あなただけが設定できます。理由は書きません。空欄なら部署の勤務時間です。'),
          el('div', { class: 'stack' }, el('div', { class: 'row' }, field('開始日', hf), field('終了日', ht)), el('div', { class: 'row' }, field('始業', hs), field('終業', he)),
            m.hours ? btn('部署の勤務時間に戻す', 'grey small', function () { hf.value = ht.value = hs.value = he.value = ''; clear = true; toast('保存すると元に戻ります'); }) : null)));
      }
      const save = btn('保存する', 'go', function () {
        busy(save, async function () {
          const d = { id: m.id, name: name.value, dept: dept.value, role: role.value, join: join.value };
          if (!join.value.trim() && Number(used.value) > 0) throw new Error('有給を計算するには、入社日を入れてください');
          if (join.value.trim()) d.preUsed = used.value;
          if (data.isOwner) {
            const any = hf.value || ht.value || hs.value || he.value;
            d.hours = any ? { from: hf.value, to: ht.value, start: hs.value, end: he.value } : (clear || m.hours ? null : undefined);
          }
          await api('admin.member.edit', d);
          await load(); toast('保存しました（スプレッドシートにも反映）'); list();
        });
      });
      render(shell(), card(el('h2', {}, '✏️ ' + m.name + 'さんを編集'), el('div', { class: 'stack' }, parts)), save, btn('やめる', 'grey', list));
    }

    function addForm() {
      const name = input('text', { placeholder: '山田 太郎' });
      const dept = select(data.depts.map(function (d) { return d.name; }), data.depts[0] ? data.depts[0].name : '');
      const role = select(['一般', '管理者'], '一般');
      const join = input('text', { placeholder: '2024/4/1' });
      const used = input('number', { placeholder: '0', min: 0, step: 0.5, inputmode: 'decimal', style: 'width:7em;flex:none' });
      const b = btn('登録して招待リンクを作る', 'go', function () {
        busy(b, async function () {
          if (used.value !== '' && Number(used.value) > 0 && !join.value.trim()) throw new Error('有給を計算するには、入社日を入れてください');
          const r = await api('admin.member.add', { name: name.value, dept: dept.value, role: role.value, join: join.value, preUsed: used.value === '' ? 0 : used.value });
          await load();
          showInvite(name.value, r.url);
        });
      });
      render(shell(), card(el('div', { class: 'stack' }, field('名前', name), field('部署', dept), field('権限', role), field('入社日', join, '有給の計算に使います'),
        el('div', { class: 'card', style: 'background:#f6f8fa' }, el('h2', {}, '🌴 有給の最初の設定'),
          el('p', { class: 'muted small' }, '入社日から、法律どおりにもらえる有給を自動で計算します。このシステムを使う前に使った日数があれば入れてください（あとで「編集」からも直せます）。'),
          field('これまでに使った有給', el('div', { class: 'row', style: 'flex-wrap:nowrap;align-items:center' }, used, el('span', { style: 'flex:none' }, '日')), '0.5日単位')), b)));
    }

    function showInvite(name, url) {
      const qr = el('div', { class: 'qr' });
      const share = btn('LINEで本人に送る', 'go', async function () {
        const text = '【MD NEXT勤怠】\n' + name + 'さんの登録用リンクです。スマホで開いてください。\n' + url;
        try { if (!MOCK && liff.isApiAvailable('shareTargetPicker')) await liff.shareTargetPicker([{ type: 'text', text: text }]); else toast('（見本では送れません）'); } catch (e) { toast('送れませんでした。リンクをコピーして送ってください'); }
      });
      const copy = btn('リンクをコピー', 'grey', async function () { try { await navigator.clipboard.writeText(url); toast('コピーしました'); } catch (e) { toast('コピーできませんでした。リンクを長押ししてください'); } });
      render(shell(), card(stateLine('go', '✓', name + 'さんの招待リンク'), el('p', { class: 'small', style: 'word-break:break-all;color:#1864ab' }, url), qr,
        el('p', { class: 'muted small' }, '本人が開くと「MD NEXT勤怠」が友だち追加され、自動でつながります。つながると、あなたにお知らせが届きます。')), share, copy, btn('一覧に戻る', 'grey', function () { current = 'メンバー一覧'; draw(); }));
      loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js').then(function () { new window.QRCode(qr, { text: url, width: 180, height: 180 }); }).catch(function () {});
    }

    function depts() {
      render(shell(), note('info', '部署ごとの設定です。変えるとすぐにメンバーのLINEのメニューが切り替わり、スプレッドシートの「部署」シートも変わります。'),
        data.depts.map(function (d) {
          const toggle = function (label, key, value) {
            return el('div', { class: 'row between', style: 'margin-top:8px' }, el('span', {}, label), el('span', { class: 'row' },
              btn('する', value ? 'go small' : 'grey small', function (ev) { if (!value) saveDept(ev.currentTarget, d.name, key, true); }),
              btn('しない', value ? 'grey small' : 'go small', function (ev) { if (value) saveDept(ev.currentTarget, d.name, key, false); })));
          };
          return card(el('b', {}, d.name), el('div', { class: 'small muted' }, d.start + '〜' + d.end + '・休み ' + d.off + '・連絡期限 ' + d.deadline),
            toggle('退勤の打刻', 'needOut', d.needOut), d.needOut ? toggle('退勤押し忘れのお知らせ', 'outReminder', d.outReminder) : null,
            el('div', { class: 'small muted', style: 'margin-top:6px' }, 'メンバーのメニュー：' + (d.needOut ? '6つのボタン（退勤あり）' : '5つのボタン（退勤なし）')));
        }));
    }
    function saveDept(button, name, key, value) {
      busy(button, async function () { const d = { name: name }; d[key] = value; await api('admin.dept.save', d); await load(); toast(name + 'の設定を変えました'); depts(); });
    }
    draw();
  }

  const PAGES = { clockin: pageClockin, clockout: pageClockout, contact: pageContact, leave: pageLeave, request: pageRequest, record: pageRecord, help: pageHelp, 'admin-approvals': pageApprovals, 'admin-confirm': pageConfirm, 'admin-members': pageMembers };
  window.KINTAI_BOOT = boot;
  boot();
})();
