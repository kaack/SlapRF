// Shared with the main SlapRF web app: the same ELRS UID / binding-phrase helpers (bundled by internal/backpackweb).
import { formatElrsUidColon, parseOrDeriveElrsUid } from '../../../web/src/core/elrs_uid';

(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // Stroke SVG bodies copied verbatim from web/src/core/icons.ts (keep in sync).
  const ICONS = {
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
    wifi: '<path d="M5 12.85a11 11 0 0 1 14 0"/><path d="M1.8 9.2a16 16 0 0 1 20.4 0"/><path d="M8.5 16.4a6 6 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor" stroke="none"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    // Diagonal mirrored to rise left-to-right like the checkmark (web icons.ts ban uses the opposite slash).
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 18.3 12.6-12.6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16.5 16.5 0 0 1-3.2 4.3"/><path d="M6.6 6.7C3.8 8.5 2 12 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="m2 2 20 20"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  };

  function iconSvg(name, size = 14) {
    const body = ICONS[name];
    if (!body) return '';
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function makeBtn(cls, icon, label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.innerHTML = iconSvg(icon) + '<span></span>';
    const sp = b.querySelector && b.querySelector('span');
    if (sp) sp.textContent = label;
    else b.textContent = label;
    b.onclick = onClick;
    return b;
  }

  function setBtnLabel(btn, label) {
    const sp = btn && btn.querySelector ? btn.querySelector('span') : null;
    if (sp) sp.textContent = label;
    else if (btn) btn.textContent = label;
  }

  let bpKey = '';
  try {
    bpKey = sessionStorage.getItem('bpKey') || '';
  } catch (_) {}

  function hdrs() {
    return bpKey ? { 'X-Backpack-Key': bpKey } : {};
  }

  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('is-visible');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('is-visible'), 2800);
  }

  function fmtUid(u) {
    return formatElrsUidColon(u) || MASKED_UID;
  }

  function emptyRow(msg) {
    return '<div class="empty"><div class="empty-body">' + msg + '</div></div>';
  }

  let lastStatus = null;
  let uidRevealed = false;
  const MASKED_UID = '••••••••••••';

  function renderUidTile() {
    const uid = lastStatus && lastStatus.uid ? lastStatus.uid : '';
    if (!uid) uidRevealed = false;
    $('stUid').textContent = uid && uidRevealed ? fmtUid(uid) : MASKED_UID;
    const btn = $('uidToggleBtn');
    if (!btn) return;
    btn.hidden = !uid;
    if (uid) {
      btn.innerHTML = iconSvg(uidRevealed ? 'eyeOff' : 'eye', 18);
      btn.title = uidRevealed ? 'Hide ELRS UID' : 'Show ELRS UID';
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', String(uidRevealed));
    }
  }

  function toggleUidReveal() {
    if (!lastStatus || !lastStatus.uid) return;
    uidRevealed = !uidRevealed;
    renderUidTile();
  }

  // Status is shown with LED dots or tone-matched pills, never bare words (design skill 1.7).
  function statusDot(tone) {
    const dot = document.createElement('span');
    dot.className = tone ? 'dot is-live tone-' + tone : 'dot is-dim';
    return dot;
  }

  function badge(text, tone) {
    const b = document.createElement('span');
    b.className = 'badge' + (tone ? ' badge-' + tone : '');
    b.textContent = text;
    return b;
  }


  function setTab(name, btn) {
    document.querySelectorAll('.pane').forEach((p) => p.classList.remove('is-active'));
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('is-active'));
    const pane = $('pane-' + name);
    if (pane) pane.classList.add('is-active');
    if (btn) btn.classList.add('is-active');
    if (name === 'tools') loadTrace();
    if (name === 'wifi') loadSaved();
  }

  // Accepts a 12-hex UID (any common format) or the ELRS binding phrase, which is hashed to the UID.
  function saveKey() {
    bpKey = parseOrDeriveElrsUid($('keyIn')?.value || '').uid;
    try {
      sessionStorage.setItem('bpKey', bpKey);
    } catch (_) {}
    return refreshAll();
  }

  async function api(url, opt = {}) {
    opt.headers = Object.assign({}, hdrs(), opt.headers || {});
    const r = await fetch(url, opt);
    if (r.status === 401) {
      $('lockBar')?.classList.add('is-visible');
      const admin = $('adminArea');
      if (admin) admin.hidden = true;
      toast('Enter the ELRS UID or enable Backpack WiFi to make changes.');
      throw new Error('401');
    }
    return r;
  }

  function setLinkPill(label, tone) {
    $('linkPill').textContent = label;
    const dot = $('linkDot');
    dot.className = 'dot' + (tone ? ' is-live tone-' + tone : '');
    $('linkPillWrap').className = 'pill' + (tone === 'good' ? ' is-up' : '');
  }

  async function refreshStatus() {
    const r = await fetch('./status', { headers: hdrs() });
    const d = await r.json();
    lastStatus = d;
    $('ver').textContent = d.version + (d.apActive ? ' · Hotspot' : ' · Station');
    if (d.connected) setLinkPill('Online', 'good');
    else if (d.apActive) setLinkPill('Hotspot', 'accent');
    else setLinkPill('No server', 'warn');

    $('lockBar').classList.toggle('is-visible', !d.adminUnlocked);
    const admin = $('adminArea');
    if (admin) admin.hidden = !d.adminUnlocked;
    // Re-measure (see more) now that the lock card or admin panels may have just become visible.
    if (typeof window !== 'undefined' && window.dispatchEvent && typeof Event === 'function') {
      window.dispatchEvent(new Event('resize'));
    }
    if (!d.adminUnlocked) {
      $('savedList').innerHTML = emptyRow('Unlock to view saved networks.');
      $('wifiMenuList').innerHTML = '<div class="combo-menu-empty">Unlock to scan for networks.</div>';
    }
    $('stWifi').textContent = d.ssid || (d.apActive ? (d.apSsid || 'SlapRF Link') : 'Not connected');
    $('stWifiSub').textContent = d.ip + (d.rssi ? ' · ' + d.rssi + ' dBm' : '');
    $('stSrv').textContent = d.connected
      ? d.discoveredIp + ':' + d.serverPort
      : (d.configuredHost || 'Searching…');
    $('stSrvSub').textContent = d.mode === 'race' ? 'Race mode' : 'Practice mode';
    // ELRS UID stays masked even when unlocked until the user toggles the eye button.
    renderUidTile();
    $('stUidSub').textContent = d.uidSynced ? 'From radio' : 'From backpack MAC';
    const up = $('uidPill');
    up.textContent = d.uidSynced ? 'Synced' : 'Not synced';
    up.className = 'badge' + (d.uidSynced ? ' badge-good' : '');
    const resetBtn = $('resetUidBtn');
    if (resetBtn) resetBtn.disabled = !d.uidSynced;
    $('stHeap').textContent = Math.round((d.freeHeap || 0) / 1024) + ' KB';
    $('stSaved').textContent = (d.savedCount || 0) + ' saved network' + (d.savedCount === 1 ? '' : 's');
    const ap = $('authPill');
    ap.textContent = d.hasAuth ? 'Configured' : 'None';
    ap.className = 'badge' + (d.hasAuth ? ' badge-info' : '');
    if (!$('sHost').matches(':focus')) $('sHost').value = d.configuredHost || '';
    if (!$('sPort').matches(':focus')) $('sPort').value = d.configuredPort || 8090;
    return d;
  }

  let lastNets = [];
  let savedPasses = new Map();

  // Password is only enabled for networks that need one, and auto-populates for saved networks.
  function updatePasswordState(forceFill = false) {
    const ssid = $('wSsid').value.trim();
    const pass = $('wPass');
    const net = lastNets.find((n) => n.ssid === ssid);
    const open = Boolean(net && !net.secured);
    const hasSavedPass = savedPasses.has(ssid);
    const savedPass = hasSavedPass ? (savedPasses.get(ssid) || '') : '';
    pass.disabled = open;
    if (open) {
      pass.value = '';
      if (pass.dataset) delete pass.dataset.autofilledFrom;
    } else if (hasSavedPass && savedPass) {
      const prevAuto = pass.dataset ? pass.dataset.autofilledFrom : '';
      if (forceFill || !pass.value || (prevAuto && prevAuto !== ssid)) {
        pass.value = savedPass;
        if (pass.dataset) pass.dataset.autofilledFrom = ssid;
      }
    } else if (pass.dataset && pass.dataset.autofilledFrom) {
      pass.value = '';
      delete pass.dataset.autofilledFrom;
    }
    pass.placeholder = open ? 'Open network' : (net && net.saved) || hasSavedPass ? 'Saved' : 'Password';
    if (pass._eyeBtn) pass._eyeBtn.hidden = open;
    syncFieldActions(pass);
  }

  function setMenuOpen(open) {
    const menu = $('wifiMenu');
    if (!menu) return;
    menu.hidden = !open;
    const chev = $('wSsid')._chevBtn;
    if (chev) chev.setAttribute('aria-expanded', String(open));
    if (open && !lastNets.length) scanWifi(true);
  }

  function pickNetwork(ssid) {
    const input = $('wSsid');
    input.value = ssid;
    syncFieldActions(input);
    setMenuOpen(false);
    updatePasswordState(true);
    renderScan(lastNets);
    const pass = $('wPass');
    if (!pass.disabled) pass.focus();
  }

  function renderScan(nets) {
    lastNets = nets;
    const el = $('wifiMenuList');
    if (!nets.length) {
      el.innerHTML = '<div class="combo-menu-empty">No 2.4 GHz networks found. Type the network name instead.</div>';
      return;
    }
    el.innerHTML = '';
    const chosen = $('wSsid').value.trim();
    nets.forEach((n) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'combo-item' + (n.ssid === chosen ? ' is-selected' : '');
      d.setAttribute('role', 'option');
      d.setAttribute('aria-selected', String(n.ssid === chosen));
      d.onclick = () => pickNetwork(n.ssid);
      const isCurrent = Boolean(lastStatus && !lastStatus.apActive && lastStatus.ssid === n.ssid);
      const nm = document.createElement('span');
      nm.className = 'wifi-ssid';
      nm.textContent = n.ssid;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = n.rssi + ' dBm';
      // Security is an icon, not a word (design skill 1.8). Empty slot keeps the dBm column aligned.
      const sec = document.createElement('span');
      sec.className = 'net-icon';
      if (n.secured) {
        sec.innerHTML = iconSvg('lock', 13);
        sec.title = 'Secured';
        sec.setAttribute('aria-label', 'Secured');
      }
      d.append(statusDot(isCurrent ? 'good' : ''), nm);
      if (n.saved) d.append(badge('Saved', ''));
      d.append(sec, meta);
      el.appendChild(d);
    });
  }

  function setScanBusy(busy) {
    const btn = $('scanBtn');
    if (!btn) return;
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
    btn.title = busy ? 'Scanning…' : 'Scan for networks';
  }

  async function scanWifi(trigger) {
    setScanBusy(true);
    try {
      const r = await api('./wifi/scan' + (trigger ? '?trigger=1' : ''));
      const d = await r.json();
      renderScan(d.networks || []);
      updatePasswordState();
      if (d.scanning) {
        setTimeout(() => scanWifi(false), 1800);
        return;
      }
    } catch (_) {}
    setScanBusy(false);
  }

  async function loadSaved() {
    try {
      const r = await api('./wifi/saved');
      const d = await r.json();
      const el = $('savedList');
      savedPasses = new Map();
      (d.networks || []).forEach((n) => {
        if (n.ssid && typeof n.pass === 'string') savedPasses.set(n.ssid, n.pass);
      });
      updatePasswordState(false);
      el.innerHTML = '';
      if (!(d.networks || []).length) {
        el.innerHTML = emptyRow('No saved networks yet.');
        return;
      }
      d.networks.forEach((n) => {
        const row = document.createElement('div');
        row.className = 'net is-static';
        const left = document.createElement('div');
        left.className = 'nm';
        left.textContent = n.ssid;
        const acts = document.createElement('div');
        acts.className = 'acts';
        // Join and Forget are peers: identical style (design skill 1.6).
        const jb = makeBtn('btn btn-sm', '', 'Join', () => connectSaved(n.ssid));
        jb.hidden = Boolean(n.active);
        const fb = makeBtn('btn btn-sm', '', 'Forget', () => forgetWifi(n.ssid));
        acts.append(jb, fb);
        row.append(statusDot(n.active ? 'good' : ''), left, acts);
        el.appendChild(row);
      });
    } catch (_) {}
  }

  async function joinWifi() {
    const ssid = $('wSsid').value.trim();
    const pass = $('wPass').value;
    if (!ssid) {
      toast('Enter an SSID first.');
      return;
    }
    await api('./wifi/connect', { method: 'POST', body: new URLSearchParams({ ssid, pass }) });
    toast('Connecting to ' + ssid + '…');
    setTimeout(refreshAll, 3500);
  }

  async function connectSaved(ssid) {
    await api('./wifi/connect', { method: 'POST', body: new URLSearchParams({ ssid, useSaved: '1' }) });
    toast('Switching to ' + ssid + '…');
    setTimeout(refreshAll, 3500);
  }

  async function forgetWifi(ssid) {
    await api('./wifi/forget', { method: 'POST', body: new URLSearchParams({ ssid }) });
    toast('Forgot ' + ssid + '.');
    loadSaved();
    refreshStatus();
  }

  async function applyPhrase() {
    const input = $('phraseIn');
    const phrase = input.value.trim();
    if (!phrase || phrase === input.dataset.originalValue) return false;
    const r = await api('./set-phrase', { method: 'POST', body: new URLSearchParams({ phrase }) });
    const d = await r.json();
    input.dataset.originalValue = phrase;
    if (d.uid) {
      bpKey = d.uid;
      try {
        sessionStorage.setItem('bpKey', bpKey);
      } catch (_) {}
      $('keyIn').value = bpKey;
    }
    toast('UID set to ' + fmtUid(d.uid) + '.');
    refreshStatus();
    return true;
  }

  async function resetUid() {
    if (!confirm('Clear the synced ELRS UID?')) return;
    await api('./reset-uid', { method: 'POST' });
    toast('UID cleared.');
    refreshStatus();
  }

  let syncPollTimer = null;

  function stopSyncUi() {
    if (syncPollTimer) {
      clearTimeout(syncPollTimer);
      syncPollTimer = null;
    }
    const btn = $('syncUidBtn');
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('is-spinning');
      setBtnLabel(btn, 'Sync from radio');
    }
  }

  async function syncUidFromRadio() {
    const btn = $('syncUidBtn');
    stopSyncUi();
    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-spinning');
      setBtnLabel(btn, 'Syncing…');
    }
    try {
      const r = await api('./sync-uid', { method: 'POST' });
      const d = await r.json();
      if (d.status === 'ok' && d.uid) {
        bpKey = d.uid;
        try {
          sessionStorage.setItem('bpKey', bpKey);
        } catch (_) {}
        if ($('keyIn')) $('keyIn').value = bpKey;
        stopSyncUi();
        toast('UID synced: ' + fmtUid(d.uid) + '.');
        await refreshStatus();
        return d;
      }
      const startSeq = Number(d.bindSeq || 0);
      const deadline = Date.now() + 30000;
      toast('Waiting for radio… Open SlapRF on the radio or tap Bind in ExpressLRS.');
      const poll = async () => {
        try {
          const st = await refreshStatus();
          if (st && Number(st.bindSeq || 0) > startSeq && st.uid) {
            bpKey = st.uid;
            try {
              sessionStorage.setItem('bpKey', bpKey);
            } catch (_) {}
            if ($('keyIn')) $('keyIn').value = bpKey;
            stopSyncUi();
            toast('UID synced: ' + fmtUid(st.uid) + '.');
            return;
          }
        } catch (_) {}
        if (Date.now() >= deadline) {
          stopSyncUi();
          toast('No radio bind received. Open SlapRF on the radio or tap Bind in ExpressLRS.');
          return;
        }
        syncPollTimer = setTimeout(poll, 750);
      };
      syncPollTimer = setTimeout(poll, 750);
      return d;
    } catch (e) {
      stopSyncUi();
      throw e;
    }
  }

  async function saveServer() {
    const q = new URLSearchParams({ host: $('sHost').value.trim(), port: $('sPort').value || '8090' });
    await api('./slaprf?' + q.toString());
    toast('Server settings saved.');
    refreshStatus();
  }

  async function saveAuth() {
    const u = $('aUser').value.trim();
    const p = $('aPass').value;
    if (!u && !p) {
      await clearAuth();
      return;
    }
    if (!u) {
      toast('Enter a username, or clear both fields to remove the login.');
      return;
    }
    const b64 = btoa(u + ':' + p);
    await api('./slaprf?' + new URLSearchParams({ auth: b64 }).toString());
    $('aPass').value = '';
    syncFieldActions($('aPass'));
    toast('Login saved.');
    refreshStatus();
  }

  async function clearAuth() {
    await api('./slaprf?auth=clear');
    toast('Login cleared.');
    refreshStatus();
  }

  async function loadTrace(manual = false) {
    const btn = $('refreshTraceBtn');
    const startedAt = Date.now();
    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-spinning');
    }
    try {
      const r = await api('./trace');
      const txt = (await r.text()).trim();
      const box = $('traceBox');
      box.textContent = txt || 'No entries yet.';
      box.scrollTop = box.scrollHeight || 0;
      const lines = txt && txt !== '(no traces yet)' ? txt.split('\n').filter(Boolean).length : 0;
      const meta = $('traceMeta');
      if (meta) {
        const ts = new Date().toLocaleTimeString([], { hour12: false });
        meta.textContent = lines + (lines === 1 ? ' entry' : ' entries') + ' · Updated ' + ts;
      }
    } catch (_) {
    } finally {
      const wait = manual ? Math.max(0, 280 - (Date.now() - startedAt)) : 0;
      const done = () => {
        if (!btn) return;
        btn.disabled = false;
        btn.classList.remove('is-spinning');
      };
      if (wait > 0) setTimeout(done, wait);
      else done();
    }
  }

  function onFilePicked() {
    const f = $('otaFile').files[0];
    $('otaFileName').textContent = f ? f.name : 'Choose firmware file';
    $('otaMsg').textContent = f ? Math.round(f.size / 1024) + ' KB' : 'No file selected';
  }

  function uploadOta() {
    const f = $('otaFile').files[0];
    if (!f) {
      toast('Choose a .bin or .bin.gz file.');
      return;
    }
    const fd = new FormData();
    fd.append('update', f, f.name);
    const xhr = new XMLHttpRequest();
    $('otaProg').style.display = 'block';
    $('otaBtn').disabled = true;
    $('otaMsg').textContent = 'Uploading…';
    xhr.open('POST', './update');
    if (bpKey) xhr.setRequestHeader('X-Backpack-Key', bpKey);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const p = Math.round((e.loaded / e.total) * 100);
        $('otaBar').style.width = p + '%';
        $('otaMsg').textContent = 'Uploading ' + p + '%';
      }
    };
    xhr.onload = () => {
      $('otaBtn').disabled = false;
      if (xhr.status === 200) {
        $('otaBar').style.width = '100%';
        $('otaMsg').textContent = 'Flashed. Rebooting…';
        toast('Flashed. Rebooting…');
        setTimeout(() => location.reload(), 8000);
      } else {
        $('otaMsg').textContent = 'Failed (' + xhr.status + '): ' + xhr.responseText;
        toast('Update failed.');
      }
    };
    xhr.onerror = () => {
      $('otaBtn').disabled = false;
      $('otaMsg').textContent = 'Network error during upload';
    };
    xhr.send(fd);
  }

  async function rebootBp() {
    if (!confirm('Reboot the backpack now?')) return;
    await api('./reboot', { method: 'POST' });
    toast('Rebooting…');
    setTimeout(() => location.reload(), 6000);
  }

  async function factoryReset() {
    if (!confirm('Erase saved Wi-Fi, server settings and the ELRS UID?')) return;
    await api('./factory-reset', { method: 'POST' });
    toast('Reset. Rebooting…');
    setTimeout(() => location.reload(), 6000);
  }

  async function refreshAll() {
    const d = await refreshStatus();
    if (d && d.adminUnlocked) {
      loadSaved();
      scanWifi(false);
    }
  }

  // Inline field actions: clear X (only when the field has a value) + reveal eye, inside the input.
  function syncFieldActions(input) {
    if (!input || !input._clearBtn) return;
    input._clearBtn.hidden = !input.value;
  }

  function enhanceField(input) {
    const wrap = input.parentElement;
    if (!wrap || !wrap.classList || !wrap.classList.contains('field-wrap') || input._enhanced) return;
    input._enhanced = true;
    const actions = document.createElement('div');
    actions.className = 'field-actions';
    let count = 0;
    if (input.hasAttribute('data-clearable')) {
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'inline-btn';
      clr.title = 'Clear';
      clr.setAttribute('aria-label', 'Clear');
      clr.innerHTML = iconSvg('close', 18);
      clr.addEventListener('click', () => {
        input.value = '';
        syncFieldActions(input);
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      input._clearBtn = clr;
      actions.appendChild(clr);
      count++;
    }
    if (input.hasAttribute('data-revealable')) {
      const masked = input.type === 'password';
      if (!masked) input.type = 'password';
      const eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'inline-btn';
      const setEye = () => {
        const hidden = input.type === 'password';
        eye.innerHTML = iconSvg(hidden ? 'eye' : 'eyeOff', 18);
        eye.title = hidden ? 'Show' : 'Hide';
        eye.setAttribute('aria-label', eye.title);
      };
      eye.addEventListener('click', () => {
        input.type = input.type === 'password' ? 'text' : 'password';
        setEye();
      });
      setEye();
      input._eyeBtn = eye;
      actions.appendChild(eye);
      count++;
    }
    if (input.hasAttribute('data-combobox')) {
      // Scan lives inside the field as an icon button, not as a row inside the dropdown.
      const scan = document.createElement('button');
      scan.type = 'button';
      scan.id = 'scanBtn';
      scan.className = 'inline-btn';
      scan.title = 'Scan for networks';
      scan.setAttribute('aria-label', 'Scan for networks');
      scan.innerHTML = iconSvg('search', 18);
      scan.addEventListener('click', () => {
        setMenuOpen(true);
        scanWifi(true);
      });
      actions.appendChild(scan);
      count++;
      const chev = document.createElement('button');
      chev.type = 'button';
      chev.className = 'inline-btn';
      chev.title = 'Choose a nearby network';
      chev.setAttribute('aria-label', 'Choose a nearby network');
      chev.setAttribute('aria-expanded', 'false');
      chev.innerHTML = iconSvg('chevronDown', 18);
      chev.addEventListener('click', () => setMenuOpen($('wifiMenu').hidden));
      input._chevBtn = chev;
      actions.appendChild(chev);
      count++;
    }
    if (!count) return;
    wrap.classList.add(count >= 3 ? 'has-three-actions' : count === 2 ? 'has-two-actions' : 'has-one-action');
    wrap.appendChild(actions);
    input.addEventListener('input', () => syncFieldActions(input));
    syncFieldActions(input);
  }

  // (see more) / (see less) for long descriptions on narrow layouts (mirrors web settings_intro.ts).
  const SEE_MORE_KEY = 'slaprf.link.desc_expanded.v1';
  function loadExpanded() {
    try {
      return new Set(JSON.parse(localStorage.getItem(SEE_MORE_KEY) || '[]'));
    } catch (_) {
      return new Set();
    }
  }

  function setupSeeMore() {
    const expanded = loadExpanded();
    const descs = [];
    document.querySelectorAll('.card-desc').forEach((p, i) => {
      const key = (p.closest('.card')?.querySelector('h2')?.textContent || 'desc') + ':' + i;
      const text = document.createElement('span');
      text.className = 'see-more-text';
      while (p.firstChild) text.appendChild(p.firstChild);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'see-more-toggle';
      p.append(text, btn);
      p.classList.add('is-collapsible');
      const render = () => {
        const open = expanded.has(key);
        p.classList.toggle('is-expanded', open);
        btn.textContent = open ? '(see less)' : '(see more)';
        p.classList.toggle('has-overflow', open || text.scrollWidth > text.clientWidth + 1);
      };
      btn.addEventListener('click', () => {
        if (expanded.has(key)) expanded.delete(key);
        else expanded.add(key);
        try {
          localStorage.setItem(SEE_MORE_KEY, JSON.stringify([...expanded]));
        } catch (_) {}
        render();
      });
      descs.push(render);
      render();
    });
    const rerender = () => descs.forEach((fn) => fn());
    window.addEventListener('resize', rerender);
    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => requestAnimationFrame(rerender)));
  }

  // Auto-commit: binding phrase applies on focusout or Enter, only when changed (web TimingRulesEditor pattern).
  function bindPhraseAutoCommit() {
    const input = $('phraseIn');
    if (!input || !input.addEventListener) return;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      }
    });
    input.addEventListener('focusout', () => {
      applyPhrase().catch(() => {});
    });
  }

  function bindEvents() {
    if (bpKey && $('keyIn')) $('keyIn').value = bpKey;
    document.querySelectorAll('[data-icon]').forEach((btn) => {
      if (btn.insertAdjacentHTML) btn.insertAdjacentHTML('afterbegin', iconSvg(btn.dataset.icon));
    });
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.tab, btn));
    });
    const map = {
      unlockBtn: saveKey,
      uidToggleBtn: toggleUidReveal,
      joinWifiBtn: joinWifi,
      refreshSavedBtn: loadSaved,
      resetUidBtn: resetUid,
      syncUidBtn: () => syncUidFromRadio().catch(() => {}),
      saveServerBtn: saveServer,
      saveAuthBtn: saveAuth,
      otaBtn: uploadOta,
      refreshTraceBtn: () => loadTrace(true),
      rebootBtn: rebootBp,
      factoryResetBtn: factoryReset,
    };
    Object.keys(map).forEach((id) => {
      const el = $(id);
      if (el && el.addEventListener) el.addEventListener('click', map[id]);
    });
    const file = $('otaFile');
    if (file && file.addEventListener) file.addEventListener('change', onFilePicked);
    document.querySelectorAll('input[data-clearable], input[data-revealable], input[data-combobox]').forEach(enhanceField);
    const keyIn = $('keyIn');
    if (keyIn && keyIn.addEventListener) {
      keyIn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveKey();
      });
    }
    const ssidIn = $('wSsid');
    if (ssidIn && ssidIn.addEventListener) {
      ssidIn.addEventListener('input', () => updatePasswordState(false));
      ssidIn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') setMenuOpen(true);
      });
    }
    const passIn = $('wPass');
    if (passIn && passIn.addEventListener) {
      passIn.addEventListener('input', () => {
        if (passIn.dataset) delete passIn.dataset.autofilledFrom;
      });
    }
    if (document.addEventListener) {
      // Escape closes the menu wherever focus is (field, scan button, chevron, or a menu row).
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && $('wifiMenu') && !$('wifiMenu').hidden) setMenuOpen(false);
      });
      document.addEventListener('click', (e) => {
        const combo = $('wifiCombo');
        if (combo && combo.contains && !combo.contains(e.target)) setMenuOpen(false);
      });
    }
    bindPhraseAutoCommit();
  }

  const portalApi = {
    fmtUid,
    toggleUidReveal,
    setTab,
    saveKey,
    refreshStatus,
    refreshAll,
    scanWifi,
    pickNetwork,
    updatePasswordState,
    loadSaved,
    joinWifi,
    connectSaved,
    forgetWifi,
    applyPhrase,
    resetUid,
    syncUidFromRadio,
    saveServer,
    saveAuth,
    clearAuth,
    loadTrace,
    uploadOta,
    rebootBp,
    factoryReset,
    bindEvents,
  };

  if (global) global.SlapRFBackpackPortal = portalApi;

  if (typeof window !== 'undefined' && !window.__SLAPRF_TEST__) {
    bindEvents();
    setupSeeMore();
    refreshAll();
    setInterval(refreshStatus, 5000);
  }
})(typeof window !== 'undefined' ? window : globalThis);
