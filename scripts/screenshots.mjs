// سكرين شوتس حقيقية من الشاشات على عرض موبايل، عن طريق Chrome headless وCDP.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = process.env.BASE || 'http://localhost:3111';
const OUT = process.env.OUT || '/downloads/sheikh-shots';
const PORT = Number(process.env.CDP_PORT || 9222);
mkdirSync(OUT, { recursive: true });

const form = (o) => new URLSearchParams(o).toString();

async function http(path, { cookie, method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(cookie ? { cookie } : {}) },
    body,
  });
  const set = res.headers.getSetCookie?.() || [];
  const token = set.find((c) => c.startsWith('so_session='))?.split(';')[0];
  return { status: res.status, location: res.headers.get('location'), text: res.status < 300 ? await res.text() : '', token };
}

async function login(username, password) {
  const r = await http('/login', { method: 'POST', body: form({ username, password }) });
  if (!r.token) throw new Error('login failed for ' + username);
  return r.token.split('=')[1];
}

// ------------------------------------------------------------------ CDP
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data);
      if (d.id && this.pending.has(d.id)) { const { resolve, reject } = this.pending.get(d.id); this.pending.delete(d.id);
        d.error ? reject(new Error(JSON.stringify(d.error))) : resolve(d.result); }
      else this.events.push(d); };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  }
  async waitEvent(method, timeout = 8000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const i = this.events.findIndex((e) => e.method === method);
      if (i > -1) return this.events.splice(i, 1)[0];
      await sleep(50);
    }
    return null;
  }
}

async function main() {
  const chrome = spawn('google-chrome-stable', [
    '--headless=new', `--remote-debugging-port=${PORT}`, '--no-sandbox', '--disable-gpu',
    '--hide-scrollbars', '--force-device-scale-factor=2', '--user-data-dir=/tmp/chrome-shots-' + Date.now(), 'about:blank',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 40 && !version; i++) {
    await sleep(250);
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {}
  }
  if (!version) throw new Error('chrome did not start');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const cdp = new Cdp(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: cdpSession } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, cdpSession);
  await cdp.send('Network.enable', {}, cdpSession);

  async function shot(name, path, { token, width = 390, height = 844 } = {}) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 500 }, cdpSession);
    await cdp.send('Network.clearBrowserCookies', {}, cdpSession);
    if (token) {
      await cdp.send('Network.setCookie', { name: 'so_session', value: token, domain: 'localhost', path: '/', httpOnly: true }, cdpSession);
    }
    await cdp.send('Page.navigate', { url: BASE + path }, cdpSession);
    await sleep(700);
    const h = await cdp.send('Runtime.evaluate', { expression: 'Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)', returnByValue: true }, cdpSession);
    const full = Math.min(4200, Number(h.result.value) || height);
    // بنمدد الـviewport نفسه لطول الصفحة، عشان العناصر الثابتة (التاب بار) تفضل في مكانها الصح
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: full, deviceScaleFactor: 2, mobile: width < 500 }, cdpSession);
    await sleep(350);
    const img = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, cdpSession);
    writeFileSync(`${OUT}/${name}.png`, Buffer.from(img.data, 'base64'));
    console.log(`✓ ${name}.png  ${width}×${full}`);
  }

  // ------------------------------------------------------------ حالة العرض
  const khaled = await login('khaled', 'Sheikh@1234');
  const home = await http('/sheikh', { cookie: 'so_session=' + khaled });
  const sessionId = home.text.match(/\/sessions\/([0-9a-f-]{36})/)[1];
  const sess = await http(`/sessions/${sessionId}`, { cookie: 'so_session=' + khaled });
  const students = [...new Set([...sess.text.matchAll(/name="att_([0-9a-f-]{36})"/g)].map((m) => m[1]))];
  const list = (await http('/students', { cookie: 'so_session=' + khaled })).text;
  const pairs = [...list.matchAll(/href="\/students\/([0-9a-f-]{36})"[\s\S]{0,200}?<div class="title">([^<]+)<\/div>/g)];
  const omar = pairs.find((p) => p[2].includes('عمر'))?.[1] || pairs[0][1];

  const att = {};
  students.forEach((id, i) => { att['att_' + id] = i === 1 ? 'late' : (i === 4 ? 'absent' : 'present'); });
  await http(`/sessions/${sessionId}/attendance`, { method: 'POST', cookie: 'so_session=' + khaled, body: form(att) });

  const recPage = await http(`/sessions/${sessionId}/students/${omar}?page=560`, { cookie: 'so_session=' + khaled });
  const wordIds = [...recPage.text.matchAll(/data-word="([^"]+)"/g)].map((m) => m[1]);
  // آخر كلمة في سورة التحريم (٦٦:١٢) عشان اعتماد النطاق يكمّل الجزء ٢٨ وينقل المستوى
  const p561 = await http(`/sessions/${sessionId}/students/${omar}?page=561`, { cookie: 'so_session=' + khaled });
  const tahrim = [...p561.text.matchAll(/data-word="(66:12:\d+)"/g)].map((m) => m[1]);
  const scopeEnd = tahrim[tahrim.length - 1] || wordIds[wordIds.length - 1];
  const errors = [
    { wordId: wordIds[3], type: 'tajweed' },
    { wordId: wordIds[9], type: 'hifz' },
    { wordId: wordIds[22], type: 'tashkeel' },
    { wordId: wordIds[31], type: 'hesitation' },
  ];
  await http(`/sessions/${sessionId}/students/${omar}/recitation`, {
    method: 'POST', cookie: 'so_session=' + khaled,
    body: form({ scope_start: wordIds[0], scope_end: scopeEnd, errors: JSON.stringify(errors),
      type: 'new_memorization', score: '88', result: 'mastered', note: 'تسميع سورة التحريم، محتاج تثبيت آخر آيتين.', action: 'save' }),
  });

  // ------------------------------------------------------------ اللقطات
  await shot('01-login', '/login');
  await shot('02-sheikh-home', '/sheikh', { token: khaled });
  await shot('03-session-attendance', `/sessions/${sessionId}`, { token: khaled });
  await shot('04-recitation-mushaf', `/sessions/${sessionId}/students/${omar}?page=560`, { token: khaled });
  await shot('05-approve', `/sessions/${sessionId}/approve`, { token: khaled });

  // الاعتماد الفعلي، وبعدها شاشة الطالب
  const appr = await http(`/sessions/${sessionId}/approve`, { cookie: 'so_session=' + khaled });
  const ids = [...appr.text.matchAll(/name="ids" value="([^"]+)"/g)].map((m) => m[1]);
  await http(`/sessions/${sessionId}/approve`, { method: 'POST', cookie: 'so_session=' + khaled, body: ids.map((i) => `ids=${i}`).join('&') });
  await shot('06-student-file', `/students/${omar}`, { token: khaled });

  // بوابة ولي الأمر
  const g = await fetch(BASE + '/guardian', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ code: 'GRD-4821' }) });
  const gcode = (g.headers.getSetCookie?.() || []).find((c) => c.startsWith('so_guardian='))?.split(';')[0];
  // الكوكي بتاعت ولي الأمر لازم تتحط لوحدها
  await cdp.send('Network.setCookie', { name: 'so_guardian', value: gcode.split('=')[1], domain: 'localhost', path: '/' }, cdpSession);
  await cdp.send('Page.navigate', { url: BASE + '/guardian/child' }, cdpSession);
  await sleep(600);
  const hh = await cdp.send('Runtime.evaluate', { expression: 'document.body.scrollHeight', returnByValue: true }, cdpSession);
  const gfull = Math.min(4200, Number(hh.result.value) || 844);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: gfull, deviceScaleFactor: 2, mobile: true }, cdpSession);
  await sleep(350);
  const img = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, cdpSession);
  writeFileSync(`${OUT}/07-guardian-portal.png`, Buffer.from(img.data, 'base64'));
  console.log('✓ 07-guardian-portal.png (بكود ولي الأمر)');

  const admin = await login('manager', 'Manager@1234');
  await shot('08-admin', '/admin', { token: admin, width: 390 });
  await shot('09-audit-log', '/admin/audit', { token: admin, width: 390 });
  await shot('10-admin-desktop', '/admin', { token: admin, width: 1280, height: 900 });

  ws.close();
  chrome.kill('SIGKILL');
}

main().catch((e) => { console.error(e); process.exit(1); });
