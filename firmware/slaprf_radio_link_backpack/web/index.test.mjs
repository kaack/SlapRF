import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

function createMockElement(tag = 'div', id = '') {
  const classes = new Set();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    textContent: '',
    disabled: false,
    files: [],
    style: {},
    children,
    classList: {
      add: (...cs) => cs.forEach(c => classes.add(c)),
      remove: (...cs) => cs.forEach(c => classes.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: c => classes.has(c),
    },
    set className(v) {
      classes.clear();
      String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get className() {
      return [...classes].join(' ');
    },
    set innerHTML(v) {
      children.length = 0;
      if (v === '<div class="nm"></div><div class="meta"></div>') {
        const nm = createMockElement('div');
        nm.className = 'nm';
        const meta = createMockElement('div');
        meta.className = 'meta';
        children.push(nm, meta);
      } else {
        this._rawHtml = v;
      }
    },
    get innerHTML() {
      return this._rawHtml || '';
    },
    appendChild(c) {
      children.push(c);
      return c;
    },
    append(...cs) {
      children.push(...cs);
    },
    querySelector(sel) {
      const cls = sel.replace(/^\./, '');
      return children.find(c => c.classList.contains(cls)) || null;
    },
    matches() {
      return false;
    },
    focus() {
      this._focused = true;
    },
  };
  return el;
}

function loadPortal(fetchImpl) {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'index.html must contain an inline <script>');

  const elements = new Map();
  for (const m of html.matchAll(/id="([^"]+)"/g)) {
    elements.set(m[1], createMockElement('div', m[1]));
  }
  const tabs = [createMockElement('button'), createMockElement('button'), createMockElement('button')];
  const panes = ['pane-wifi', 'pane-elrs', 'pane-tools'].map(id => elements.get(id));

  const storage = new Map();
  const ctx = {
    window: { __SLAPRF_TEST__: true },
    document: {
      getElementById: id => elements.get(id) || null,
      createElement: tag => createMockElement(tag),
      querySelectorAll: sel => (sel === '.pane' ? panes : sel === '.tab' ? tabs : []),
    },
    sessionStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
    },
    fetch: fetchImpl,
    URLSearchParams,
    FormData,
    btoa: s => Buffer.from(s, 'utf8').toString('base64'),
    confirm: () => true,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    location: { reload: () => {} },
  };
  vm.createContext(ctx);
  vm.runInContext(scriptMatch[1], ctx);
  return { ctx, elements, storage, tabs };
}

test('HTML structure has all required tabs, inputs, and valid JS', () => {
  assert.match(html, /<title>SlapRF Radio Link<\/title>/);
  for (const id of ['ver', 'linkPill', 'lockBar', 'keyIn', 'stWifi', 'stSrv', 'stUid', 'scanList', 'savedList', 'phraseIn', 'sHost', 'sPort', 'otaFile', 'traceBox']) {
    assert.ok(html.includes(`id="${id}"`), `missing element #${id}`);
  }
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);
  assert.doesNotThrow(() => new Function(scriptMatch[1]));
});

test('refreshStatus renders SoftAP mode and unlocked UID cleanly', async () => {
  const { ctx, elements } = loadPortal(async () => ({
    status: 200,
    json: async () => ({
      version: 'SlapRF-Link 1.10',
      uid: '44F381E29B0D',
      uidSynced: true,
      adminUnlocked: true,
      apActive: true,
      apSsid: 'SlapRF Link B607',
      hasAuth: false,
      ssid: '',
      savedCount: 1,
      ip: '10.0.0.1',
      rssi: 0,
      configuredHost: '',
      configuredPort: 8090,
      discoveredIp: '0.0.0.0',
      serverPort: 8090,
      connected: false,
      mode: 'practice',
      freeHeap: 40960,
    }),
  }));

  await ctx.refreshStatus();
  assert.equal(elements.get('linkPill').textContent, 'SOFTAP MODE');
  assert.equal(elements.get('stWifi').textContent, 'SlapRF Link B607');
  assert.equal(elements.get('stUid').textContent, '44:F3:81:E2:9B:0D');
  assert.equal(elements.get('lockBar').classList.contains('on'), false);
});

test('LAN locked state shows lockBar and saveKey sends X-Backpack-Key header', async () => {
  const calls = [];
  const { ctx, elements } = loadPortal(async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {} });
    const unlocked = (opts.headers || {})['X-Backpack-Key'] === '44F381E29B0D';
    if (url === '/status') {
      return {
        status: 200,
        json: async () => ({
          version: 'SlapRF-Link 1.10',
          uid: unlocked ? '44F381E29B0D' : undefined,
          uidSynced: true,
          adminUnlocked: unlocked,
          apActive: false,
          ssid: 'VenueWiFi',
          ip: '192.168.1.28',
          rssi: -68,
          connected: true,
          discoveredIp: '192.168.1.26',
          serverPort: 8090,
          mode: 'race',
          freeHeap: 42000,
          savedCount: 2,
        }),
      };
    }
    return { status: 200, json: async () => ({ scanning: false, networks: [] }) };
  });

  await ctx.refreshStatus();
  assert.equal(elements.get('lockBar').classList.contains('on'), true);
  assert.equal(elements.get('stUid').textContent, 'Locked');

  elements.get('keyIn').value = '44:f3:81:e2:9b:0d';
  await ctx.saveKey();
  assert.equal(elements.get('lockBar').classList.contains('on'), false);
  assert.equal(elements.get('stUid').textContent, '44:F3:81:E2:9B:0D');
  assert.ok(calls.some(c => c.headers['X-Backpack-Key'] === '44F381E29B0D'));
});

test('Wi-Fi scan renders rows and clicking fills SSID', async () => {
  const { ctx, elements } = loadPortal(async url => {
    assert.equal(url, '/wifi/scan?trigger=1');
    return {
      status: 200,
      json: async () => ({
        scanning: false,
        networks: [{ ssid: 'SlapRF-Field', rssi: -55, secured: true, saved: true }],
      }),
    };
  });

  await ctx.scanWifi(true);
  const rows = elements.get('scanList').children;
  assert.equal(rows.length, 1);
  assert.match(rows[0].querySelector('.nm').textContent, /SlapRF-Field/);
  rows[0].onclick();
  assert.equal(elements.get('wSsid').value, 'SlapRF-Field');
  assert.equal(elements.get('wPass')._focused, true);
});

test('applyPhrase posts phrase and updates cached X-Backpack-Key', async () => {
  const posted = [];
  const { ctx, elements, storage } = loadPortal(async (url, opts = {}) => {
    posted.push({ url, method: opts.method, body: opts.body ? opts.body.toString() : '' });
    return {
      status: 200,
      json: async () => ({
        version: 'SlapRF-Link 1.10',
        uid: '44F381E29B0D',
        uidSynced: true,
        adminUnlocked: true,
        ip: '10.0.0.1',
      }),
    };
  });

  elements.get('phraseIn').value = 'oneeyefpv';
  await ctx.applyPhrase();
  assert.equal(posted[0].url, '/set-phrase');
  assert.equal(posted[0].body, 'phrase=oneeyefpv');
  assert.equal(storage.get('bpKey'), '44F381E29B0D');
});
