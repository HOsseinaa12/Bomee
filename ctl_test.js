// Smoke test of control.js with a fake DOM + fake MQTT: feeds real-looking device messages and checks state/UI reactions.
const fs = require('fs');
const made = []; 
function stub(tag){ const props = { tag, children: [], textContent: '', className: '', value: '', checked: false, dataset: {}, style: {} };
  const cl = { toggle(c, on){ props.cls = props.cls || {}; props.cls[c] = on === undefined ? !props.cls[c] : !!on; }, add(c){ (props.cls = props.cls || {})[c] = true; }, remove(c){ (props.cls = props.cls || {})[c] = false; }, contains(c){ return !!(props.cls && props.cls[c]); } };
  const p = new Proxy(function(){}, { get(t, k){ if(k === 'props') return props; if(k === 'classList') return cl; if(k in props) return props[k]; if(k === 'querySelectorAll') return () => []; if(k === 'append') return (...a) => { props.children.push(...a); }; if(k === 'querySelector' || k === 'closest') return () => stub('q'); if(k === 'forEach') return undefined; return () => stub('f'); }, set(t, k, v){ props[k] = v; return true; }, apply(){ return stub('r'); } });
  made.push(p); return p; }
const byId = {}; global.document = { getElementById: id => byId[id] || (byId[id] = stub('#' + id)), createElement: t => stub(t), querySelectorAll: () => [], addEventListener(){} };
global.window = global; global.localStorage = { getItem: () => null, setItem(){} }; global.confirm = () => true; global.fetch = () => Promise.reject(new Error('no net'));
const handlers = {}, sent = []; let connected = false;
const opts = {}; global.mqtt = { connect: (u, o) => ({ options: Object.assign(opts, o), get connected(){ return connected; }, on(e, f){ handlers[e] = f; }, subscribe(t){ sent.push(['sub', t]); }, unsubscribe(){}, publish(t, p){ sent.push(['pub', t, p]); } }) };
eval(fs.readFileSync('control.js', 'utf8'));
let ok = 0, bad = 0; const t = (c, m) => { if(c) ok++; else { bad++; console.log('FAIL', m); } };
const statuses = {}; BomeControl.onStatus = (id, s) => { statuses[id] = s; };
BomeControl.setBroker({ url: 'ws://x', username: 'u', password: 'p' });
const types = JSON.parse(fs.readFileSync('../bome-server/types.default.json', 'utf8'));
BomeControl.setTypes(types);
BomeControl.mount(stub('root'));
BomeControl.setBroker({ url: 'ws://x', username: 'u7', password: 'tokenB' }); t(opts.password === 'tokenB' && opts.username === 'u7', 'setBroker refreshes the token on the live connection'); handlers.reconnect && handlers.reconnect(); t(opts.password === 'tokenB', 'reconnect uses the latest token');
BomeControl.track([{ id: 'BM-TEST01', pass: 'Kx9mQ2pL', name: 'تایمر' }, { id: 'AQ-FISH1', pass: 'n/a', name: 'آکواریوم' }, { id: 'ST-OUT4', pass: 'n/a', name: 'پریز' }, { id: 'PIR-HALL', pass: 'n/a', name: 'حرکت' }]);
connected = true; handlers.connect();
t(sent.some(x => x[0] === 'sub' && x[1][0] === 'tele/BM-TEST01/#'), 'bome topic = id only (no secret in topic)');
t(sent.some(x => x[0] === 'sub' && x[1][0] === 'tele/AQ-FISH1/#'), 'tasmota topic = id only');
t(sent.some(x => x[0] === 'pub' && x[1] === 'cmnd/AQ-FISH1/Status' && x[2] === '8'), 'tasmota poll "Status 8" sent as cmd+arg');
t(sent.some(x => x[0] === 'pub' && x[1] === 'cmnd/BM-TEST01/AllTimers'), 'bome polls timers');
const msg = (topic, obj) => handlers.message(topic, typeof obj === 'string' ? obj : JSON.stringify(obj));
msg('tele/BM-TEST01/LWT', 'Online'); t(statuses['BM-TEST01'].online === true, 'LWT online');
msg('stat/BM-TEST01/RESULT', { Time: '2026-10-30T12:00:00', POWER: 'ON', AP: 'OFF', Name: 'BM-TEST01', Ssid: 'home', AB: 0, ABm: 10 }); t(statuses['BM-TEST01'].power === true, 'bome power on');
for (let i = 1; i <= 16; i++) msg('stat/BM-TEST01/RESULT', { ['Timer' + i]: { Enable: i === 1 ? 1 : 0, Mode: 0, Time: i === 1 ? '18:00' : i === 2 ? '23:00' : '00:00', Window: 0, Days: i <= 2 ? '1111111' : '0000000', Repeat: 1, Output: 1, Action: i % 2, Pm: 0, Op: 600, Cl: 300, Lop: 0, Rt: 0 } });
msg('tele/AQ-FISH1/LWT', 'Online'); msg('stat/AQ-FISH1/RESULT', { POWER1: 'ON', POWER2: 'OFF' }); t(statuses['AQ-FISH1'].power === true, 'aquarium: any channel on');
msg('tele/AQ-FISH1/SENSOR', { Time: '2026-10-30T12:00:01', DS18B20: { Id: 'x', Temperature: 25.4 }, TempUnit: 'C' });
msg('tele/ST-OUT4/LWT', 'Online'); msg('stat/ST-OUT4/RESULT', { POWER1: 'OFF', POWER2: 'OFF', POWER3: 'ON', POWER4: 'OFF' }); t(statuses['ST-OUT4'].power === true, 'socket 4 channels');
msg('tele/PIR-HALL/LWT', 'Online'); msg('stat/PIR-HALL/RESULT', { POWER: 'ON' });
// open each device type and make sure rendering code runs without exceptions
for (const id of ['BM-TEST01', 'AQ-FISH1', 'ST-OUT4', 'PIR-HALL']) { try { t(BomeControl.open(id) === true, 'open ' + id); } catch (e) { t(false, 'open ' + id + ' threw ' + e.message); } }
const texts = made.map(m => m.props && m.props.textContent).filter(Boolean);
BomeControl.open('AQ-FISH1');
t(made.some(m => m.props.tag === 'button' && m.props.textContent === 'بخاری'), 'aquarium has heater switch button');
t(made.some(m => m.props.tag === 'button' && m.props.textContent === 'نور'), 'aquarium has light switch button');
msg('stat/AQ-FISH1/RESULT', { POWER1: 'OFF' });
t(texts.concat(made.map(m => m.props.textContent)).some(x => /۲۵\.۴ °C/.test(String(x))), 'aquarium water temperature widget formatted');
BomeControl.open('PIR-HALL'); msg('stat/PIR-HALL/RESULT', { POWER: 'ON' }); t(made.some(m => m.props.textContent === 'حرکت تشخیص داده شد'), 'PIR value mapped to Persian text');
BomeControl.open('BM-TEST01'); msg('stat/BM-TEST01/RESULT', { POWER: 'OFF' }); t(statuses['BM-TEST01'].power === false, 'power toggled off');
// verify() flow for add-device
let res; BomeControl.verify({ id: 'BM-NEW01', pass: 'abcd1234' }, r => { res = r; }); msg('tele/BM-NEW01/LWT', 'Online');
setTimeout(() => { t(res && res.ok, 'verify succeeds when device answers'); let r2; BomeControl.verify({ id: 'BM-GHOST', pass: 'zzzz' }, r => { r2 = r; }); setTimeout(() => { t(r2 && !r2.ok && r2.reason === 'noreply', 'verify reports wrong credentials / offline'); console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0); }, 7800); }, 1200);
