import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');

// app.js imports shared helpers from web/src (for example core/elrs_uid.ts), so the runtime tests use the
// same esbuild bundle the firmware ships, produced by the Go bundler (no node_modules needed).
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const bundlePath = path.join(os.tmpdir(), `slaprf-backpack-app-${process.pid}.js`);
execFileSync('go', ['run', './cmd/backpack-web-embed', '-web', __dirname, '-js-out', bundlePath], { cwd: repoRoot, stdio: 'inherit' });
const appBundle = fs.readFileSync(bundlePath, 'utf8');

function createMockElement(tag = 'div', id = '') {
  const classes = new Set();
  const children = [];
  const listeners = new Map();
  return {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    textContent: '',
    disabled: false,
    files: [],
    dataset: {},
    style: {},
    children,
    addEventListener(ev, fn) {
      listeners.set(ev, fn);
    },
    setAttribute(k, v) {
      this['attr:' + k] = String(v);
    },
    getAttribute(k) {
      return this['attr:' + k] ?? null;
    },
    click() {
      const fn = listeners.get('click') || this.onclick;
      if (fn) fn();
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    set className(v) {
      classes.clear();
      String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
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
      return children.find((c) => c.classList.contains(cls)) || null;
    },
    matches() {
      return false;
    },
    focus() {
      this._focused = true;
    },
  };
}

function loadPortal(fetchImpl) {
  const elements = new Map();
  for (const m of html.matchAll(/id="([^"]+)"/g)) {
    elements.set(m[1], createMockElement('div', m[1]));
  }
  const tabs = ['wifi', 'elrs', 'tools'].map((t) => {
    const b = createMockElement('button');
    b.dataset.tab = t;
    return b;
  });
  const panes = ['pane-wifi', 'pane-elrs', 'pane-tools'].map((id) => elements.get(id));

  const storage = new Map();
  const win = { __SLAPRF_TEST__: true };
  const ctx = {
    window: win,
    globalThis: win,
    document: {
      getElementById: (id) => elements.get(id) || null,
      createElement: (tag) => createMockElement(tag),
      querySelectorAll: (sel) => (sel === '.pane' ? panes : sel === '.tab' ? tabs : []),
    },
    sessionStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
    },
    fetch: fetchImpl,
    URLSearchParams,
    FormData,
    TextEncoder,
    btoa: (s) => Buffer.from(s, 'utf8').toString('base64'),
    confirm: () => true,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    location: { reload: () => {} },
  };
  vm.createContext(ctx);
  vm.runInContext(appBundle, ctx);
  const api = win.SlapRFBackpackPortal;
  assert.ok(api, 'app.js must export window.SlapRFBackpackPortal');
  api.bindEvents();
  return { api, elements, storage, tabs };
}

test('source files are properly split into index.html, styles.css, and app.js', () => {
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\.css" \/>/);
  assert.match(html, /<script src="\.\/app\.js"><\/script>/);
  assert.ok(!html.includes('<style>'), 'index.html should not inline CSS');
  assert.ok(css.includes('--accent: #d4ff3a'), 'styles.css should use SlapRF accent token');
  assert.doesNotThrow(() => new Function(appBundle));
  assert.match(appJs, /from '\.\.\/\.\.\/\.\.\/web\/src\/core\/elrs_uid'/, 'reuses the main app ELRS UID helper');
});

test('follows SlapRF design conventions: no neon-filled buttons, no red, icons only on major buttons', () => {
  assert.ok(!html.includes('btn-primary'), 'portal is not a Settings card: use .btn-armed + icon instead of .btn-primary');
  assert.ok(!/--bad|#f87171|#dc2626|#ef4444/i.test(css), 'controls must never be red (see slaprf-ui-design skill)');
  assert.match(css, /\.btn-armed svg,[\s\S]*?color: var\(--accent\)/, '.btn-armed must render its icon in the accent color');
  assert.ok(!/--bad|#f87171|#dc2626|#ef4444/i.test(html + appJs), 'no red in markup or scripts either');
  for (const m of html.matchAll(/<button[^>]*class="btn btn-armed[^"]*"[^>]*>/g)) {
    assert.match(m[0], /data-icon="[a-z]+"/, `major (.btn-armed) button missing icon: ${m[0]}`);
  }
  for (const id of ['rebootBtn', 'factoryResetBtn']) {
    const tag = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))[0];
    assert.ok(!tag.includes('data-icon'), `minor button ${id} must be text-only`);
  }
  const device = html.slice(html.indexOf('<h2>Device</h2>'));
  assert.match(device, /class="[^"]*\boption-stack\b/, 'Device options are stacked with spacing, not divider rows');
  assert.ok(!/[\u2605\u{1F512}\u26A1]/u.test(html + appJs), 'no emoji or decorative glyphs in UI');
});

test('applies learned conventions: title bars, inline eye/clear, auto-commit, no single-value Save', () => {
  assert.match(css, /\.card-head \{[\s\S]*?background: var\(--surface-2\);[\s\S]*?border-bottom: 1px solid var\(--border\);/, 'card title bar is a --surface-2 band');
  for (const m of html.matchAll(/<header class="card-head">([\s\S]*?)<\/header>/g)) {
    const actions = (m[1].match(/<button/g) || []).length;
    assert.ok(actions <= 2, `title bar has ${actions} buttons (max 2)`);
    assert.ok(!m[1].includes('<p'), 'descriptions live in the card body, not the title bar');
  }
  for (const id of ['wPass', 'aPass', 'phraseIn', 'keyIn']) {
    const tag = html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))[0];
    assert.ok(tag.includes('data-revealable') && tag.includes('data-clearable'), `${id} needs inline eye + clear X`);
  }
  assert.ok(!html.includes('applyPhraseBtn'), 'binding phrase auto-commits; no Apply button');
  assert.ok(!html.includes('clearAuthBtn'), 'no separate Clear button next to inputs');
  assert.match(css, /@media \(max-width: 1260px\)[\s\S]*?\.see-more-text/, 'long descriptions collapse with (see more)');
});

test('consistency: title-bar actions share one style; status uses LEDs and pills, not bare words', () => {
  const headBtns = [...html.matchAll(/<header class="card-head">([\s\S]*?)<\/header>/g)]
    .flatMap((m) => [...m[1].matchAll(/<button[^>]*>/g)].map((b) => b[0]));
  assert.ok(headBtns.length >= 2);
  for (const tag of headBtns) {
    assert.match(tag, /class="btn btn-sm"/, `title-bar action must be .btn.btn-sm: ${tag}`);
    assert.match(tag, /data-icon="[a-z]+"/, `title-bar action must have an icon: ${tag}`);
  }
  assert.ok(!/'Connected'|'Offline'|'Synced from radio'|'Secured ·/.test(appJs), 'no bare status words');
  assert.ok(!appJs.includes("makeBtn('btn btn-sm btn-ghost', '', 'Forget'"), 'Join and Forget are peers with one style');
});

test('consistency: every card footer primary action uses the same armed + icon style', () => {
  const actionGroups = [...html.matchAll(/<div class="actions">([\s\S]*?)<\/div>/g)];
  assert.ok(actionGroups.length >= 5);
  for (const m of actionGroups) {
    const btns = [...m[1].matchAll(/<button[^>]*>/g)].map((b) => b[0]);
    assert.ok(btns.length >= 1);
    const primary = btns[btns.length - 1];
    assert.match(primary, /class="btn btn-armed"/, `footer primary action must be .btn.btn-armed: ${primary}`);
    assert.match(primary, /data-icon="[a-z]+"/, `footer primary action must have an icon: ${primary}`);
    for (const sec of btns.slice(0, -1)) {
      assert.ok(!sec.includes('data-icon'), `secondary footer button next to primary must be text-only: ${sec}`);
    }
  }
});

test('saved networks: connected row shows a live LED, Join and Forget share one style', async () => {
  const { api, elements } = loadPortal(async () => ({
    status: 200,
    json: async () => ({ networks: [{ ssid: 'SlapRF-Field', active: true }, { ssid: 'Home-2.4G', active: false }] }),
  }));
  await api.loadSaved();
  const [cur, other] = elements.get('savedList').children;
  assert.equal(cur.querySelector('.dot').className, 'dot is-live tone-good');
  assert.equal(other.querySelector('.dot').className, 'dot is-dim');
  const [join, forget] = other.querySelector('.acts').children;
  assert.equal(join.className, forget.className);
});

test('Wi-Fi uses one combobox + password card, like the flasher (no separate nearby list)', () => {
  assert.ok(!/\.card \{[^}]*overflow: hidden/.test(css), 'cards must not clip dropdown popovers');
  assert.ok(!html.includes('Nearby networks'), 'nearby list is merged into the combobox menu');
  assert.ok(!html.includes('Join a network'), 'single Wi-Fi network card');
  assert.match(html, /<input[^>]*id="wSsid"[^>]*data-combobox/, 'SSID field is a combobox (type or pick)');
  assert.match(html, /id="wifiMenu"[^>]*role="listbox"[^>]*hidden/, 'menu starts closed');
  assert.ok(!/Rescan|combo-menu-foot/.test(html), 'scan is an icon button inside the field, not a row in the dropdown');
  assert.match(appJs, /scan\.innerHTML = iconSvg\('search'/, 'inline scan button uses the magnifier icon');
});

test('trash icon is reserved for irreversible deletion; reversible clears have no trash icon', () => {
  assert.ok(!/data-icon="trash"/.test(html), 'Clear synced UID is reversible (retype the phrase): no trash icon');
  assert.match(html, /id="resetUidBtn"[^>]*>Clear synced UID<\/button>/);
  assert.match(html, /id="syncUidBtn"[^>]*data-icon="reset"/);
});

test('icon-only buttons use the largest icon that fits their box', () => {
  assert.match(css, /\.inline-btn svg \{[\s\S]*?width: 18px;[\s\S]*?height: 18px;/);
  assert.ok(!/iconSvg\('(close|search|chevronDown)', 1[0-6]\)|'eyeOff', 1[0-6]\)/.test(appJs), 'inline icons must not be small');
});

test('lock card never exposes a real UID and follows the card conventions', () => {
  const key = html.match(/<input[^>]*id="keyIn"[^>]*>/)[0];
  assert.ok(!/placeholder="[0-9A-F]{12}"/i.test(key), 'placeholder must not look like (or be) a real UID key');
  assert.match(html, /<section class="card lock-card" id="lockBar">\s*<header class="card-head">/, 'lock prompt is a card with a title band');
  assert.ok(!/>Locked</.test(html), 'no redundant Locked label; the card only shows while locked');
  assert.ok(!/12-hex/.test(html), 'no jargon in copy');
});

test('pills only use the SlapRF palette: gray, green, sky blue, indigo', () => {
  assert.ok(!/badge-warn|badge-accent|badge-bad/.test(html + appJs + css), 'no amber, volt, or red pills');
});

test('one LED per status: header pill only; stat tiles carry plain facts', () => {
  assert.ok(!/setStatusSub|stSrvSub[^\n]*statusDot|stUidSub[^\n]*statusDot/.test(appJs), 'no LEDs in stat tiles');
  assert.ok(!/id="stUid">Locked/.test(html), 'UID tile never says Locked');
});

test('placeholders in half-width fields with inline icons stay short enough to fit', () => {
  for (const id of ['wSsid', 'wPass', 'aUser', 'aPass']) {
    const ph = (html.match(new RegExp(`<input[^>]*id="${id}"[^>]*placeholder="([^"]*)"`)) || [])[1] || '';
    assert.ok(ph.length <= 24, `${id} placeholder "${ph}" is too long for a half-width field`);
  }
});

test('password inputs enlarge masked dots when non-empty while keeping placeholders at 12.5px', () => {
  assert.match(css, /\.input\[type="password"\]:not\(:placeholder-shown\)\s*\{[^}]*font-family:\s*var\(--font-mono\)[^}]*font-size:\s*1[78]px[^}]*font-weight:\s*[67]00/);
  for (const id of ['keyIn', 'wPass', 'phraseIn', 'aPass']) {
    assert.match(html, new RegExp(`<input[^>]*id="${id}"[^>]*placeholder="[^"]+"`), `${id} needs a placeholder for :not(:placeholder-shown)`);
  }
});

test('trace log renders as a fixed-height scrollable console and updates status on refresh', async () => {
  assert.match(css, /\.log\s*\{[^}]*height:\s*220px[^}]*overflow-y:\s*auto[^}]*background:\s*var\(--bg\)/);
  assert.match(css, /\.btn\.is-spinning\s+svg/);
  const { api, elements } = loadPortal(async (url) => {
    assert.equal(url, './trace');
    return { status: 200, text: async () => '#1 @2s BOOT\n#2 @14s BEGIN NETGEAR38\n' };
  });
  await api.loadTrace(false);
  assert.equal(elements.get('traceBox').textContent, '#1 @2s BOOT\n#2 @14s BEGIN NETGEAR38');
  assert.match(elements.get('traceMeta').textContent, /^2 entries · Updated /);
});

test('unlock accepts the binding phrase or the UID in any common format', async () => {
  for (const input of ['oneeyefpv', '44F381E29B0D', '44:f3:81:e2:9b:0d']) {
    const keys = [];
    const { api, elements } = loadPortal(async (url, opts = {}) => {
      keys.push((opts.headers || {})['X-Backpack-Key']);
      return { status: 200, json: async () => ({ adminUnlocked: true, uid: '44F381E29B0D', ip: '10.0.0.1' }) };
    });
    elements.get('keyIn').value = input;
    await api.saveKey();
    assert.ok(keys.includes('44F381E29B0D'), `"${input}" should unlock with key 44F381E29B0D`);
  }
});

test('binding phrase auto-commit only posts when the value changed', async () => {
  const posts = [];
  const { api, elements } = loadPortal(async (url, opts = {}) => {
    if (url === './set-phrase') posts.push(opts.body.toString());
    return { status: 200, json: async () => ({ uid: '44F381E29B0D', uidSynced: true, adminUnlocked: true, ip: '10.0.0.1' }) };
  });
  elements.get('phraseIn').value = 'oneeyefpv';
  assert.equal(await api.applyPhrase(), true);
  assert.equal(await api.applyPhrase(), false, 'unchanged value must not re-post on the next blur');
  elements.get('phraseIn').value = '   ';
  assert.equal(await api.applyPhrase(), false, 'empty value is ignored');
  assert.deepEqual(posts, ['phrase=oneeyefpv']);
});

test('saving an empty login removes it instead of needing a Clear button', async () => {
  const urls = [];
  const { api, elements } = loadPortal(async (url) => {
    urls.push(url);
    return { status: 200, json: async () => ({ adminUnlocked: true, ip: '10.0.0.1' }) };
  });
  elements.get('aUser').value = '';
  elements.get('aPass').value = '';
  await api.saveAuth();
  assert.ok(urls.includes('./slaprf?auth=clear'));
});

test('refreshStatus renders SoftAP mode and unlocked UID cleanly', async () => {
  const { api, elements } = loadPortal(async (url) => {
    assert.equal(url, './status');
    return {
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
    };
  });

  await api.refreshStatus();
  assert.equal(elements.get('linkPill').textContent, 'Hotspot');
  assert.equal(elements.get('stWifi').textContent, 'SlapRF Link B607');
  assert.equal(elements.get('stUid').textContent, '••••••••••••', 'unlocked UID stays masked until revealed');
  assert.equal(elements.get('uidToggleBtn').hidden, false, 'reveal eye is visible when unlocked');
  api.toggleUidReveal();
  assert.equal(elements.get('stUid').textContent, '44:F3:81:E2:9B:0D', 'eye toggle reveals formatted UID');
  api.toggleUidReveal();
  assert.equal(elements.get('stUid').textContent, '••••••••••••', 'second toggle masks UID again');
  assert.equal(elements.get('lockBar').classList.contains('is-visible'), false);
  assert.equal(elements.get('adminArea').hidden, false, 'admin controls are visible when unlocked');
});

test('LAN locked state shows lockBar and saveKey sends X-Backpack-Key header', async () => {
  const calls = [];
  const { api, elements } = loadPortal(async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {} });
    const unlocked = (opts.headers || {})['X-Backpack-Key'] === '44F381E29B0D';
    if (url === './status') {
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

  await api.refreshStatus();
  assert.equal(elements.get('lockBar').classList.contains('is-visible'), true);
  assert.equal(elements.get('adminArea').hidden, true, 'admin tabs and controls stay hidden while locked');
  assert.equal(elements.get('stUid').textContent, '••••••••••••', 'hidden UID is masked, not the word Locked');
  assert.equal(elements.get('uidToggleBtn').hidden, true, 'eye toggle stays hidden while locked');

  elements.get('keyIn').value = '44:f3:81:e2:9b:0d';
  await api.saveKey();
  assert.equal(elements.get('lockBar').classList.contains('is-visible'), false);
  assert.equal(elements.get('adminArea').hidden, false, 'admin tabs and controls appear after unlocking');
  assert.equal(elements.get('stUid').textContent, '••••••••••••', 'UID remains masked after unlocking until toggled');
  assert.equal(elements.get('uidToggleBtn').hidden, false, 'eye toggle appears once unlocked');
  api.toggleUidReveal();
  assert.equal(elements.get('stUid').textContent, '44:F3:81:E2:9B:0D');
  assert.ok(calls.some((c) => c.headers['X-Backpack-Key'] === '44F381E29B0D'));
});

test('Wi-Fi combobox lists nearby networks; picking one fills the field and gates the password', async () => {
  const { api, elements } = loadPortal(async (url) => {
    if (url === './wifi/saved') {
      return {
        status: 200,
        json: async () => ({
          networks: [{ ssid: 'SlapRF-Field', pass: 'slaprf123', active: true }],
        }),
      };
    }
    assert.equal(url, './wifi/scan?trigger=1');
    return {
      status: 200,
      json: async () => ({
        scanning: false,
        networks: [
          { ssid: 'SlapRF-Field', rssi: -55, secured: true, saved: true },
          { ssid: 'TrackGuest', rssi: -78, secured: false, saved: false },
        ],
      }),
    };
  });

  await api.loadSaved();
  await api.scanWifi(true);
  const items = elements.get('wifiMenuList').children;
  assert.equal(items.length, 2);
  assert.equal(items[0].querySelector('.wifi-ssid').textContent, 'SlapRF-Field');
  assert.equal(items[0].querySelector('.meta').textContent, '-55 dBm');
  assert.equal(items[0].querySelector('.net-icon').title, 'Secured', 'security is a lock icon, not a word');
  assert.equal(items[0].querySelector('.badge').textContent, 'Saved', 'saved state is a pill, not bare text');
  assert.ok(items[0].querySelector('.dot'), 'each network starts with an LED dot');

  items[1].onclick();
  assert.equal(elements.get('wSsid').value, 'TrackGuest');
  assert.equal(elements.get('wPass').disabled, true, 'open network: password disabled');
  assert.equal(elements.get('wPass').value, '', 'open network clears password');
  assert.equal(elements.get('wPass').placeholder, 'Open network');
  assert.equal(elements.get('wifiMenu').hidden, true, 'menu closes after picking');

  items[0].onclick();
  assert.equal(elements.get('wPass').disabled, false, 'secured network: password enabled');
  assert.equal(elements.get('wPass').value, 'slaprf123', 'saved secured network populates its saved password');
  assert.equal(elements.get('wPass').placeholder, 'Saved');
  assert.equal(elements.get('wPass')._focused, true);

  elements.get('wSsid').value = 'HiddenNet';
  api.updatePasswordState();
  assert.equal(elements.get('wPass').disabled, false, 'typed (hidden) SSID: password enabled');
  assert.equal(elements.get('wPass').value, '', 'switching to an unsaved SSID clears autofilled saved password');
  assert.equal(elements.get('wPass').placeholder, 'Password');
});

test('applyPhrase posts phrase and updates cached X-Backpack-Key', async () => {
  const posted = [];
  const { api, elements, storage } = loadPortal(async (url, opts = {}) => {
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
  await api.applyPhrase();
  assert.equal(posted[0].url, './set-phrase');
  assert.equal(posted[0].body, 'phrase=oneeyefpv');
  assert.equal(storage.get('bpKey'), '44F381E29B0D');
});

test('unsynced backpack opens full admin UI without login and disables Clear synced UID', async () => {
  const { api, elements } = loadPortal(async () => ({
    status: 200,
    json: async () => ({
      version: 'SlapRF-Link 1.10',
      uid: '4CEBD6CBB607',
      uidSynced: false,
      adminUnlocked: true,
      apActive: false,
      ssid: 'NETGEAR38',
      ip: '192.168.1.28',
      rssi: -58,
      connected: true,
      discoveredIp: '192.168.1.26',
      serverPort: 8090,
      freeHeap: 40960,
      savedCount: 1,
    }),
  }));

  await api.refreshStatus();
  assert.equal(elements.get('lockBar').classList.contains('is-visible'), false);
  assert.equal(elements.get('adminArea').hidden, false);
  assert.equal(elements.get('uidPill').textContent, 'Not synced');
  assert.equal(elements.get('resetUidBtn').disabled, true);
});

test('syncUidFromRadio posts to ./sync-uid and caches synced UID as X-Backpack-Key', async () => {
  const calls = [];
  const { api, elements, storage } = loadPortal(async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET' });
    if (url === './sync-uid') {
      return {
        status: 200,
        json: async () => ({
          status: 'ok',
          uid: '44F381E29B0D',
          uidSynced: true,
          bindSeq: 1,
          adminUnlocked: true,
        }),
      };
    }
    return {
      status: 200,
      json: async () => ({
        version: 'SlapRF-Link 1.10',
        uid: '44F381E29B0D',
        uidSynced: true,
        bindSeq: 1,
        adminUnlocked: true,
        ip: '192.168.1.28',
      }),
    };
  });

  await api.syncUidFromRadio();
  assert.equal(calls[0].url, './sync-uid');
  assert.equal(calls[0].method, 'POST');
  assert.equal(storage.get('bpKey'), '44F381E29B0D');
  assert.equal(elements.get('resetUidBtn').disabled, false);
  assert.match(elements.get('toast').textContent, /44:F3:81:E2:9B:0D/);
});
