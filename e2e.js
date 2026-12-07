// End-to-end smoke: REAL server + shell (control.js + app.js) + admin.js running against a fake DOM and fake MQTT.
const fs = require('fs'), os = require('os'), path = require('path');
const OUT = '/mnt/user-data/outputs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
Object.assign(process.env, { DATA_DIR: tmp, ADMIN_EMAIL: 'admin@bome.ir', ADMIN_PASSWORD: 'Admin12345', JWT_SECRET: 'a', VAULT_KEY: 'b', BROKER_URL: 'ws://broker.test:1', MQTT_HOOK_KEY: 'k' });
process.chdir(OUT + '/bome-server'); const S = require(OUT + '/bome-server/server.js');
let ok = 0, bad = 0; const t = (c, m) => { if(c) ok++; else { bad++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function makeDom(base, onCreate){
  const byId = {}, made = [];
  function stub(tag){ const props = { tag, children: [], textContent: '', className: '', value: '', checked: false, dataset: {}, style: {}, cls: {} };
    const cl = { toggle(c, on){ props.cls[c] = on === undefined ? !props.cls[c] : !!on; }, add(c){ props.cls[c] = true; }, remove(c){ props.cls[c] = false; }, contains(c){ return !!props.cls[c]; } };
    const p = new Proxy(function(){}, { get(_, k){ if(k === 'props') return props; if(k === 'classList') return cl; if(k in props) return props[k]; if(k === 'querySelectorAll') return () => []; if(k === 'append') return (...a) => { a.forEach(c => { props.children.push(c); if(c && c.props && c.props.tag === '#text') props.textContent += c.props.textContent; }); }; if(k === 'prepend') return (...a) => { props.children.unshift(...a); }; if(k === 'setAttribute') return (n, v) => { props[n] = v; }; if(k === 'play') return () => Promise.resolve(); if(k === 'scrollIntoView') return () => {}; return () => stub('f'); }, set(_, k, v){ props[k] = v; if(k === 'textContent' && v === '') props.children.length = 0; return true; }, apply(){ return stub('r'); } });
    made.push(p); if(onCreate) onCreate(p); return p; }
  const doc = { getElementById: id => byId[id] || (byId[id] = stub('#' + id)), createElement: t => stub(t), createTextNode: x => { const n = stub('#text'); n.props.textContent = x; return n; }, querySelector: s => /bome-api/.test(s) ? { content: base } : stub('q'), querySelectorAll: () => [], addEventListener(){}, head: stub('head') };
  return { byId, made, doc };
}
(async () => {
  const srv = await S.start(0), base = 'http://127.0.0.1:' + srv.address().port;
  const jf = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
  const adm = (await jf('POST', '/api/auth/login', { email: 'admin@bome.ir', password: 'Admin12345' })).access;
  await jf('POST', '/api/admin/news', { kind: 'banner', title: 'خوش آمدید به bome', body: 'نسخه جدید', pinned: true }, adm);
  await jf('POST', '/api/admin/products', { title: 'تایمر هوشمند bome', descr: 'تک رله', price: 450000, image: '⏱' }, adm);
  // ---------- user shell ----------
  const D = makeDom(base); const mem = { bome_store_seen: '1' };   // returning user: new products count as new
  Object.assign(global, { window: global, document: D.doc, localStorage: { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } }, location: { hash: '' }, history: { pushState(){} }, confirm: () => true, prompt: () => 'x', scrollTo(){} });
  Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true }); global.addEventListener = () => {};
  const handlers = {}, sent = [], conns = []; let connected = false;
  global.mqtt = { connect: (url, o) => { conns.push([url, o.username]); return { get connected(){ return connected; }, on(e, f){ handlers[e] = f; }, subscribe(x){ sent.push(['sub', x]); }, unsubscribe(){}, publish(tp, p){ sent.push(['pub', tp, p]); } }; } };
  eval(fs.readFileSync(OUT + '/bome-app/control.js', 'utf8')); eval(fs.readFileSync(OUT + '/bome-app/app.js', 'utf8'));
  await sleep(600); const B = new Proxy({}, { get: (_, k) => D.doc.getElementById(String(k)) });
  t(B.newsBox.props.children.length === 1 && B.newsBox.props.cls.hide === false, 'home shows the admin banner');
  t(B.stBox.props.children.length === 1, 'store lists the product'); t(B['dot-store'].props.cls.hide === false, 'store dot shows for a new product');
  B['nv-store'].props.onclick(); await sleep(100); t(B['pg-store'].props.cls.hide === false && B['pg-home'].props.cls.hide === true, 'bottom bar: store page opens');
  t(B['dot-store'].props.cls.hide === true, 'store dot clears after visiting'); t(B.stBox.props.children[0].props.children.some(c => c.props && c.props.textContent === 'جدید'), 'product tagged "new"');
  for (const p of ['profile', 'settings', 'support', 'home']) { B['nv-' + p].props.onclick(); t(B['pg-' + p].props.cls.hide === false, 'page ' + p); }
  // sign up
  B.tSignup.props.onclick(); B.pEmail.props.value = 'e2e@bome.ir'; B.pPass.props.value = 'weakpass'; await B.pGo.props.onclick(); await sleep(300); t(/۸|حرف و عدد/.test(B.pMsg2.props.textContent), 'weak password message shown under the field');
  B.pPass.props.value = 'Passw0rd123'; B.pName.props.value = 'علی'; await B.pGo.props.onclick(); await sleep(800);
  t(B.accBox.props.cls.hide === false && B.authBox.props.cls.hide === true, 'signed in: account box visible'); t(conns.length === 1 && conns[0][0] === 'ws://broker.test:1' && /^u\d+$/.test(conns[0][1]), 'broker credentials fetched only after login');
  connected = true; handlers.connect();
  // add device through the UI (verify via fake MQTT)
  B.addOpen.props.onclick(); B.aId.props.value = 'bm-e2e01'; B.aPass.props.value = 'Zz9pass1'; B.aName.props.value = 'پمپ'; B.aGrp.props.value = '';
  B.aGo.props.onclick(); await sleep(500); handlers.message('tele/BM-E2E01/LWT', 'Online'); await sleep(900);
  const me = await jf('POST', '/api/auth/login', { email: 'e2e@bome.ir', password: 'Passw0rd123' }); const dev = await jf('GET', '/api/devices', null, me.access);
  t(dev.devices.length === 1 && dev.devices[0].id === 'BM-E2E01' && dev.devices[0].pass === 'Zz9pass1', 'device saved to the account on the server');
  t(B.groups.props.children.length >= 2, 'home lists the device card');
  // QR payload formats
  // support ticket + order
  B.tkSub.props.value = 'مشکل در اتصال'; B.tkBody.props.value = 'دستگاه آفلاین است'; await B.tkSend.props.onclick(); await sleep(400);
  t((await jf('GET', '/api/tickets', null, me.access)).tickets.length === 1, 'ticket created from the app');
  B.stBox.props.children[0].props.onclick(); B.oPhone.props.value = '09120000000'; B.oQty.props.value = '2'; await B.oGo.props.onclick(); await sleep(400);
  t((await jf('GET', '/api/orders', null, me.access)).orders.length === 1, 'purchase request sent to the admin');
  t(/ثبت شد/.test(B.oMsg.props.textContent), 'order success message under the form');
  // admin replies -> user sees badge
  const tk = (await jf('GET', '/api/admin/tickets', null, adm)).tickets[0]; await jf('POST', `/api/admin/tickets/${tk.id}/messages`, { body: 'سلام، ریست کنید' }, adm);
  B['nv-support'].props.onclick(); await sleep(300); const items = B.tkList.props.children; t(items.length === 1, 'ticket list shows the ticket'); items[0].props.onclick(); await sleep(400); t(B.tkMsgs.props.children.length === 2, 'conversation shows the admin reply');
  // logout
  B['nv-profile'].props.onclick(); B.accOut.props.onclick(); await sleep(200); t(!mem.bome_rt && B.authBox.props.cls.hide === false, 'logout clears the session');
  // ---------- admin panel ----------
  const A = makeDom(base); const made = A.made; const AB = new Proxy({}, { get: (_, k) => A.doc.getElementById(String(k)) }); global.document = A.doc; global.sessionStorage = { getItem: k => mem['s_' + k] ?? null, setItem: (k, v) => { mem['s_' + k] = String(v); }, removeItem: k => { delete mem['s_' + k]; } };
  eval(fs.readFileSync(OUT + '/bome-admin/admin.js', 'utf8'));
  AB.lEmail.props.value = 'admin@bome.ir'; AB.lPass.props.value = 'Admin12345'; await AB.lGo.props.onclick(); await sleep(500);
  t(AB.app.props.cls.hide === false, 'admin login'); const names = ['داشبورد', 'اخبار و بنر', 'فروشگاه و سفارش‌ها', 'پشتیبانی', 'کاربران', 'انواع دستگاه', 'برچسب QR', 'تنظیمات', 'گزارش'];
  for (const n of names) { const b = made.find(m => m.props.tag === 'button' && m.props.textContent === n && m.props.onclick); t(!!b, 'tab button ' + n); if(b){ const before = made.length; await b.props.onclick(); await sleep(350); const errs = made.slice(before).filter(m => /^✕/.test(m.props.textContent || '')); t(errs.length === 0, 'tab ' + n + ' renders without errors ' + (errs[0] ? errs[0].props.textContent : '')); } }
  console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
