/* 見本用のにせ物のAPI（URLに ?mock=1 をつけたときだけ使う。本番では読み込まれない） */
(function () {
function init(query) {
  const params = new URLSearchParams(query);
  const role = params.get('role') || 'owner';
  const place = params.get('place') || 'in';
  const me = {
    registered: true,
    remote: params.get('remote') === '1',
    noGpsToday: params.get('wfh') === '1',
    member: { id: 'E001', name: role === 'member' ? '佐藤 花子' : '山田 太郎', dept: role === 'member' ? '営業' : '管理部', role: role === 'member' ? '一般' : '主管理者', isAdmin: role !== 'member', isOwner: role === 'owner', approver: role !== 'member' },
    today: '2026-12-04', todayText: '12/4（金）', tomorrow: '2026-12-05', now: '9:52',
    plan: { workday: true, offReason: '', start: role === 'member' ? '10:00' : '9:00', end: role === 'member' ? '18:00' : '17:00', pmStart: role === 'member' ? '14:00' : '13:00', deadline: role === 'member' ? '9:50' : '8:50' },
    deptInfo: role === 'member' ? { needOut: false, ot: false, start: '10:00', end: '18:00', pmStart: '14:00' } : { needOut: true, ot: true, start: '9:00', end: '17:00', pmStart: '13:00' },
    todayRecord: { in: '', out: '', contacts: [] },
    options: { lastMinuteDays: 7, showDistance: true, leaveTypes: ['有給（1日）', '有給（午前半休）', '有給（午後半休）', '欠勤', '慶弔休暇', 'その他'], furiHours: 5, furiMonths: 2 },
  };
  let makeup = { left: 90, leftText: '1時間30分', deadline: '2027-01-20', credit: 0, creditText: '0分', short: 0 };
  const leave = { available: 13.5, pending: 1, grants: [{ date: '2025-10-01', days: 12, expiry: '2027-09-30', remaining: 3, daysLeft: 300 }, { date: '2026-10-01', days: 14, expiry: '2028-09-30', remaining: 10.5, daysLeft: 666 }], five: { from: '2026-10-01', to: '2027-09-30', taken: 3, need: 2 }, furi: { available: 1, pending: 0, items: [{ date: '2026-11-29', days: 1, remaining: 1, expiry: '2027-01-29', daysLeft: 56 }] } };
  let contacts = [{ id: 'C1', date: '2026-12-15', dateText: '12/15（火）', type: '外回り', text: '〇〇様・現地案内・吹田市・13:00戻り', canCancel: true }];
  if (params.get('brk') === 'open') contacts.unshift({ id: 'C8', date: '2026-12-04', dateText: '12/4（金）', type: '中抜け', text: '9:52〜（中抜け中）・通院', canCancel: true, open: true, start: '9:52' });
  let reqs = [{ id: 'R1', type: '休み', from: '2026-12-24', to: '2026-12-24', fromText: '12/24（木）', toText: '', content: '有給（1日）', time: '', status: '承認待ち' }, { id: 'R2', type: '休み', from: '2026-11-27', to: '2026-11-27', fromText: '11/27（金）', toText: '', content: '有給（午前半休）', time: '', status: '承認' }, { id: 'R3', type: '打刻', from: '2026-12-02', to: '2026-12-02', fromText: '12/2（水）', toText: '', content: '出勤', time: '8:57', status: '承認' }];
  let approvals = [
    { id: 'A1', type: '休み', name: '小林 舞', dept: '管理部', fromText: '12/18（金）', toText: '', content: '有給（1日）', reason: '私用', last: false, leftText: '有給の残り：6日' },
    { id: 'A2', type: '打刻', name: '田中 優子', dept: '管理部', fromText: '12/3（木）', toText: '', content: '退勤', time: '17:05', reason: '押し忘れ', last: false },
    { id: 'A3', type: '休み', name: '中村 誠', dept: '営業', fromText: '12/7（月）', toText: '', content: '有給（1日）', reason: '私用', last: true, leftText: '有給の残り：20日' },
    { id: 'A4', type: '休日出勤', name: '田中 優子', dept: '管理部', fromText: '12/13（日）', toText: '', content: '9:00-15:00', reason: '決算の準備', last: false },
  ];
  let confirm = [
    { key: 'k1', id: 'E004', name: '田中 優子', date: '2026-12-03', dateText: '12/3（木）', code: '退勤なし', text: '退勤なし', field: '退勤' },
    { key: 'k2', id: 'E006', name: '木村 大輔', date: '2026-12-03', dateText: '12/3（木）', code: '未出勤', text: '未出勤（連絡なし）', field: '出勤' },
    { key: 'k3', id: 'E003', name: '佐藤 花子', date: '2026-11-24', dateText: '11/24（月）', code: '連絡なし遅刻', text: '連絡なし遅刻（10:04・4分）', field: '出勤' },
    { key: 'k4', id: 'E005', name: '小林 舞', date: '2026-11-26', dateText: '11/26（木）', code: '申請より長い残業', text: '申請より長い残業（申請30分→実際45分）', field: null },
  ];
  let members = [
    { id: 'E001', name: '山田 太郎', dept: '管理部', role: '主管理者', join: '2019/04/01', status: '利用中', linked: true, hours: null, leave: 12, preUsed: 3 },
    { id: 'E002', name: '中村 誠', dept: '営業', role: '部長', join: '2018/10/01', status: '利用中', linked: true, hours: null, leave: 20 },
    { id: 'E003', name: '佐藤 花子', dept: '営業', role: '一般', join: '2023/04/01', status: '利用中', linked: true, hours: null, leave: 13.5 },
    { id: 'E004', name: '田中 優子', dept: '管理部', role: '一般', join: '2022/05/01', status: '利用中', linked: true, hours: null, leave: 9.5 },
    { id: 'E005', name: '小林 舞', dept: '管理部', role: '一般', join: '2023/10/01', status: '利用中', linked: true, hours: { from: '2026/12/01', to: '2026/12/31', start: '10:00', end: '17:00' }, leave: 6 },
    { id: 'E007', name: '新人 一郎', dept: '営業', role: '一般', join: '2026/12/01', status: '招待中', linked: false, hours: null, leave: 0, preUsed: 0 },
  ];
  let depts = [
    { name: '営業', off: '火・水', start: '10:00', end: '18:00', pmStart: '14:00', deadline: '9:50', needOut: false, outReminder: false, ot: false },
    { name: '管理部', off: '水・日', start: '9:00', end: '17:00', pmStart: '13:00', deadline: '8:50', needOut: true, outReminder: true, ot: true },
  ];
  const wait = (v) => new Promise((ok) => setTimeout(() => ok(v), 250));
  window.mockPosition = () => (place === 'fail' ? Promise.reject({ code: 1 }) : { lat: 34.77, lng: 135.51, acc: 15 });
  window.mockApi = function (action, d) {
    switch (action) {
      case 'me': return wait(me);
      case 'boot': return (async () => {
        const api = window.mockApi, out = { me: await api('me') };
        if (d.page === 'clockin') out.today = { needOut: true, in: place === 'done' ? '9:52' : '', out: '', now: '9:52' };
        if (d.page === 'clockout') out.out = await api('clockout.info');
        if (d.page === 'contact' || d.page === 'leave') out.leave = await api('leave.info');
        if (d.page === 'contact' || d.page === 'leave') out.contacts = await api('contact.mine');
        if ((d.page === 'contact' || d.page === 'leave') && me.remote) out.makeup = await api('makeup.info');
        if (d.page === 'leave' || d.page === 'request') out.mine = await api('request.mine');
        if (d.page === 'record') out.record = await api('record', { which: d.which || 'cur' });
        if (d.page === 'admin-approvals') out.approvals = await api('admin.approvals');
        if (d.page === 'admin-confirm') out.confirm = await api('admin.confirm');
        if (d.page === 'admin-members') out.members = await api('admin.members');
        return out;
      })();
      case 'location.check': return wait({ inRange: place === 'in', poor: false, distance: place === 'in' ? 40 : 310, already: place === 'done' ? '9:52' : null, now: '9:52', start: me.plan.start, workday: true });
      case 'clockin': if (place === 'out') return wait(null).then(() => { throw new Error('会社に着いてから押してください'); }); return wait({ in: '9:52', lateMin: 0, lateType: '', delay: false, holidayWork: false, lateCount: 0 });
      case 'clockin.request': return wait({ approver: '管理者' });
      case 'clockout.info': return wait({ needOut: true, in: '8:55', out: place === 'outdone' ? '17:30' : '', now: '17:32' });
      case 'clockout': return wait({ in: '8:55', out: '17:32', otMin: 0 });
      case 'punch.undo': return wait({ which: d.which, was: '9:52' });
      case 'contact.submit': if (d.type === '休み') contacts = contacts.concat([{ id: 'C9', date: '2026-12-04', dateText: '12/4（金）', type: '今日の休み', text: (d.range || '1日') + '・体調不良・' + ({ 有給: '有給', 欠勤: '欠勤', 振替: '振替休日' })[d.kind], canCancel: true }]);
        if (d.type === '中抜け' && d.open) { contacts = contacts.concat([{ id: 'C8', date: '2026-12-04', dateText: '12/4（金）', type: '中抜け', text: '9:52〜（中抜け中）・' + d.detail, canCancel: true, open: true, start: '9:52' }]); return wait({ afterDeadline: false }); }
        if (d.type === '中抜け' || d.type === 'あとで働いた') {
          const min = (+d.end.split(':')[0] * 60 + +d.end.split(':')[1]) - (+d.start.split(':')[0] * 60 + +d.start.split(':')[1]);
          const left = Math.max(0, makeup.left + (d.type === '中抜け' ? min : -min));
          makeup = { left: left, leftText: Math.floor(left / 60) + '時間' + (left % 60) + '分', deadline: '2027-01-20', credit: 0, creditText: '0分', short: 0 };
          return wait({ afterDeadline: false, makeup: makeup });
        }
        return wait({ afterDeadline: false });
      case 'contact.mine': return wait(contacts);
      case 'makeup.info': return wait(makeup);
      case 'contact.return': contacts = contacts.filter((c) => c.id !== d.id); makeup = { left: 180, leftText: '3時間0分', deadline: '2027-01-20', credit: 0, creditText: '0分', short: 0 }; return wait({ start: '9:52', end: '11:22', min: 90, makeup: makeup });
      case 'contact.cancel': contacts = contacts.filter((c) => c.id !== d.id); return wait({ ok: true });
      case 'leave.info': return wait(leave);
      case 'request.mine': return wait(reqs);
      case 'request.submit': return wait({ id: 'R9', approver: d.type === '休み' && role === 'member' ? '中村 誠' : '管理者', summary: d.type === '休み' ? d.kind + '\n' + d.from : d.type + ' ' + (d.date || '') });
      case 'request.cancel': reqs = reqs.map((q) => (q.id === d.id ? Object.assign({}, q, { status: '取消' }) : q)); return wait({ ok: true });
      case 'record': return wait({ fromText: d.which === 'prev' ? '2026/10/21' : '2026/11/21', toText: d.which === 'prev' ? '2026/11/20' : '2026/12/20', showOut: me.deptInfo.needOut, showOt: me.deptInfo.ot,
        sum: { work: 10, late: 2, lateMin: 7, lateNoContact: 1, delay: 1, outside: 3, paid: 1, absent: 0, special: 0, early: 0, ot: 92, holidayWork: 0 }, leave: leave,
        days: [{ dateText: '12/4（金）', in: '9:52', out: '', note: '', flag: '' }, { dateText: '12/3（木）', in: '9:58', out: '17:05', note: '', flag: '' }, { dateText: '11/27（金）', in: '', out: '', note: '有給（午前半休）', flag: '' }, { dateText: '11/24（月）', in: '10:04', out: '17:00', note: '遅刻4分（連絡なし）', flag: '連絡なし遅刻' }] });
      case 'invite.accept': return wait({ name: '新人 一郎', dept: '営業' });
      case 'admin.approvals': return wait(approvals);
      case 'admin.decide': { const q = approvals.find((x) => x.id === d.id); approvals = approvals.filter((x) => x.id !== d.id); return wait({ status: d.v === 'ok' ? '承認' : d.v === 'alt' ? '別の日に' : '承認しない', name: q && q.name }); }
      case 'admin.confirm': return wait(confirm);
      case 'admin.fix': case 'admin.check': confirm = confirm.filter((x) => x.key !== d.key && !(x.id === d.id && x.date === d.date && x.field === d.field)); return wait({ ok: true });
      case 'admin.members': return wait({ members: members, depts: depts, isOwner: role === 'owner' });
      case 'admin.member.add': members = members.concat([{ id: 'E0' + (members.length + 2), name: d.name, dept: d.dept, role: d.role, join: d.join, status: '招待中', linked: false, hours: null, leave: 0, preUsed: Number(d.preUsed) || 0 }]); return wait({ url: 'https://liff.line.me/2000000000-abc?p=invite&c=K7Q2MZP4' });
      case 'admin.member.invite': return wait({ url: 'https://liff.line.me/2000000000-abc?p=invite&c=K7Q2MZP4' });
      case 'admin.member.edit': members = members.map((m) => (m.id === d.id ? Object.assign({}, m, { name: d.name, dept: d.dept, role: d.role, join: d.join }, d.preUsed !== undefined ? { preUsed: Number(d.preUsed) } : {}, d.hours !== undefined ? { hours: d.hours ? { from: d.hours.from.replace(/-/g, '/'), to: d.hours.to.replace(/-/g, '/'), start: d.hours.start, end: d.hours.end } : null } : {}) : m)); return wait({ ok: true });
      case 'admin.member.retire': members = members.map((m) => (m.id === d.id ? Object.assign({}, m, { status: '退職' }) : m)); return wait({ ok: true });
      case 'admin.member.undo': members = members.map((m) => (m.id === d.id ? Object.assign({}, m, { status: '利用中' }) : m)); return wait({ ok: true });
      case 'admin.member.delete': members = members.filter((m) => m.id !== d.id); return wait({ ok: true });
      case 'admin.dept.save': depts = depts.map((x) => (x.name === d.name ? Object.assign({}, x, d) : x)); return wait({ ok: true });
      case 'admin.report': return wait({ pdfUrl: '#', xlsxUrl: '#' });
    }
    return Promise.reject(new Error('見本にない操作：' + action));
  };
}
window.mockInit = init;
init(window.KINTAI_PREVIEW_QUERY || location.search);
})();
