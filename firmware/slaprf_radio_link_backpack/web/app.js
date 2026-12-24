(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);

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
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('on'), 2800);
  }

  function fmtUid(u) {
    return u && u.length === 12 ? u.match(/.{1,2}/g).join(':') : (u || 'Locked');
  }

  function setTab(name, btn) {
    document.querySelectorAll('.pane').forEach((p) => p.classList.remove('on'));
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('on'));
    const pane = $('pane-' + name);
    if (pane) pane.classList.add('on');
    if (btn) btn.classList.add('on');
    if (name === 'tools') loadTrace();
    if (name === 'wifi') loadSaved();
  }

  function saveKey() {
    bpKey = ($('keyIn')?.value || '').trim().toUpperCase().replace(/[^0-9A-F]/g, '');
    try {
      sessionStorage.setItem('bpKey', bpKey);
    } catch (_) {}
    return refreshAll();
  }

  async function api(url, opt = {}) {
    opt.headers = Object.assign({}, hdrs(), opt.headers || {});
    const r = await fetch(url, opt);
    if (r.status === 401) {
      $('lockBar')?.classList.add('on');
      toast('Locked: enter X-Backpack-Key or enable Backpack WiFi');
      throw new Error('401');
    }
    return r;
  }

  async function refreshStatus() {
    const r = await fetch('./status', { headers: hdrs() });
    const d = await r.json();
    $('ver').textContent = d.version + (d.apActive ? ' • SoftAP' : ' • Station');
    const lp = $('linkPill');
    if (d.connected) {
      lp.textContent = 'LINK ONLINE';
      lp.className = 'pill ok';
    } else if (d.apActive) {
      lp.textContent = 'SOFTAP MODE';
      lp.className = 'pill acc';
    } else {
      lp.textContent = 'WIFI ONLY';
      lp.className = 'pill warn';
    }
    $('lockBar').classList.toggle('on', !d.adminUnlocked);
    $('stWifi').textContent = d.ssid || (d.apActive ? (d.apSsid || 'SlapRF Link') : 'Not connected');
    $('stWifiSub').textContent = d.ip + (d.rssi ? ' • ' + d.rssi + ' dBm' : '');
    $('stSrv').textContent = d.connected
      ? d.discoveredIp + ':' + d.serverPort
      : (d.configuredHost || 'Searching...');
    $('stSrvSub').textContent = (d.connected ? 'Live • ' : 'Offline • ') + (d.mode || 'practice').toUpperCase();
    $('stUid').textContent = d.uid ? fmtUid(d.uid) : 'Locked';
    $('stUidSub').textContent = d.uidSynced ? 'Synced with ELRS' : 'MAC fallback';
    const up = $('uidPill');
    up.textContent = d.uidSynced ? 'SYNCED' : 'UNSYNCED';
    up.className = 'pill ' + (d.uidSynced ? 'ok' : 'warn');
    $('stHeap').textContent = Math.round((d.freeHeap || 0) / 1024) + ' KB free';
    $('stSaved').textContent = (d.savedCount || 0) + ' saved Wi-Fi';
    $('authPill').textContent = d.hasAuth ? 'Configured' : 'None';
    if (!$('sHost').matches(':focus')) $('sHost').value = d.configuredHost || '';
    if (!$('sPort').matches(':focus')) $('sPort').value = d.configuredPort || 8090;
    return d;
  }

  function renderScan(nets) {
    const el = $('scanList');
    if (!nets.length) {
      el.innerHTML = '<div class="hint">No 2.4 GHz networks found yet. Tap Scan again.</div>';
      return;
    }
    el.innerHTML = '';
    nets.forEach((n) => {
      const d = document.createElement('div');
      d.className = 'net';
      d.onclick = () => {
        $('wSsid').value = n.ssid;
        $('wPass').focus();
        toast('Selected ' + n.ssid);
      };
      d.innerHTML = '<div class="nm"></div><div class="meta"></div>';
      d.querySelector('.nm').textContent = n.ssid + (n.saved ? ' ★' : '');
      d.querySelector('.meta').textContent = (n.secured ? '🔒 ' : '') + n.rssi + ' dBm';
      el.appendChild(d);
    });
  }

  async function scanWifi(trigger) {
    const btn = $('scanBtn');
    btn.disabled = true;
    btn.textContent = 'Scanning...';
    try {
      const r = await api('./wifi/scan' + (trigger ? '?trigger=1' : ''));
      const d = await r.json();
      renderScan(d.networks || []);
      if (d.scanning) {
        setTimeout(() => scanWifi(false), 1800);
        return;
      }
    } catch (_) {}
    btn.disabled = false;
    btn.textContent = 'Scan';
  }

  async function loadSaved() {
    try {
      const r = await api('./wifi/saved');
      const d = await r.json();
      const el = $('savedList');
      el.innerHTML = '';
      if (!(d.networks || []).length) {
        el.innerHTML = '<div class="hint">No saved networks yet.</div>';
        return;
      }
      d.networks.forEach((n) => {
        const row = document.createElement('div');
        row.className = 'net';
        row.style.cursor = 'default';
        const left = document.createElement('div');
        left.className = 'nm';
        left.textContent = n.ssid + (n.active ? ' (active)' : '');
        const acts = document.createElement('div');
        acts.style.display = 'flex';
        acts.style.gap = '6px';
        const jb = document.createElement('button');
        jb.className = 'sec sm';
        jb.textContent = 'Join';
        jb.onclick = () => connectSaved(n.ssid);
        const fb = document.createElement('button');
        fb.className = 'dan sm';
        fb.textContent = 'Forget';
        fb.onclick = () => forgetWifi(n.ssid);
        acts.append(jb, fb);
        row.append(left, acts);
        el.appendChild(row);
      });
    } catch (_) {}
  }

  async function joinWifi() {
    const ssid = $('wSsid').value.trim();
    const pass = $('wPass').value;
    if (!ssid) {
      toast('Enter an SSID first');
      return;
    }
    await api('./wifi/connect', { method: 'POST', body: new URLSearchParams({ ssid, pass }) });
    toast('Connecting to ' + ssid + '...');
    setTimeout(refreshAll, 3500);
  }

  async function connectSaved(ssid) {
    await api('./wifi/connect', { method: 'POST', body: new URLSearchParams({ ssid, useSaved: '1' }) });
    toast('Switching to ' + ssid + '...');
    setTimeout(refreshAll, 3500);
  }

  async function forgetWifi(ssid) {
    await api('./wifi/forget', { method: 'POST', body: new URLSearchParams({ ssid }) });
    toast('Forgot ' + ssid);
    loadSaved();
    refreshStatus();
  }

  async function applyPhrase() {
    const phrase = $('phraseIn').value.trim();
    if (!phrase) {
      toast('Enter a binding phrase');
      return;
    }
    const r = await api('./set-phrase', { method: 'POST', body: new URLSearchParams({ phrase }) });
    const d = await r.json();
    if (d.uid) {
      bpKey = d.uid;
      try {
        sessionStorage.setItem('bpKey', bpKey);
      } catch (_) {}
      $('keyIn').value = bpKey;
    }
    $('phraseIn').value = '';
    toast('ELRS UID updated: ' + fmtUid(d.uid));
    refreshStatus();
  }

  async function resetUid() {
    if (!confirm('Clear synced ELRS UID and revert to MAC fallback?')) return;
    await api('./reset-uid', { method: 'POST' });
    toast('Synced UID cleared');
    refreshStatus();
  }

  async function saveServer() {
    const q = new URLSearchParams({ host: $('sHost').value.trim(), port: $('sPort').value || '8090' });
    await api('./slaprf?' + q.toString());
    toast('Server target saved');
    refreshStatus();
  }

  async function saveAuth() {
    const u = $('aUser').value;
    const p = $('aPass').value;
    if (!u) {
      toast('Enter username');
      return;
    }
    const b64 = btoa(u + ':' + p);
    await api('./slaprf?' + new URLSearchParams({ auth: b64 }).toString());
    $('aPass').value = '';
    toast('Server auth saved');
    refreshStatus();
  }

  async function clearAuth() {
    await api('./slaprf?auth=clear');
    toast('Server auth cleared');
    refreshStatus();
  }

  async function loadTrace() {
    try {
      const r = await api('./trace');
      $('traceBox').textContent = await r.text();
    } catch (_) {}
  }

  function uploadOta() {
    const f = $('otaFile').files[0];
    if (!f) {
      toast('Choose a .bin or .bin.gz file');
      return;
    }
    const fd = new FormData();
    fd.append('update', f, f.name);
    const xhr = new XMLHttpRequest();
    $('otaProg').style.display = 'block';
    $('otaBtn').disabled = true;
    $('otaMsg').textContent = 'Uploading ' + f.name + '...';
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
        $('otaMsg').textContent = 'Flashed! Backpack rebooting...';
        toast('Flashed! Rebooting...');
        setTimeout(() => location.reload(), 8000);
      } else {
        $('otaMsg').textContent = 'Flash failed (' + xhr.status + '): ' + xhr.responseText;
        toast('OTA failed');
      }
    };
    xhr.onerror = () => {
      $('otaBtn').disabled = false;
      $('otaMsg').textContent = 'Upload network error';
    };
    xhr.send(fd);
  }

  async function rebootBp() {
    if (!confirm('Reboot the SlapRF backpack now?')) return;
    await api('./reboot', { method: 'POST' });
    toast('Rebooting backpack...');
    setTimeout(() => location.reload(), 6000);
  }

  async function factoryReset() {
    if (!confirm('Factory reset wipes saved Wi-Fi, server host, and ELRS UID. Continue?')) return;
    await api('./factory-reset', { method: 'POST' });
    toast('Factory reset! Rebooting...');
    setTimeout(() => location.reload(), 6000);
  }

  async function refreshAll() {
    const d = await refreshStatus();
    if (d && d.adminUnlocked) {
      loadSaved();
      scanWifi(false);
    }
  }

  function bindEvents() {
    if (bpKey && $('keyIn')) $('keyIn').value = bpKey;
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.tab, btn));
    });
    const map = {
      unlockBtn: saveKey,
      scanBtn: () => scanWifi(true),
      joinWifiBtn: joinWifi,
      refreshSavedBtn: loadSaved,
      applyPhraseBtn: applyPhrase,
      resetUidBtn: resetUid,
      saveServerBtn: saveServer,
      saveAuthBtn: saveAuth,
      clearAuthBtn: clearAuth,
      otaBtn: uploadOta,
      refreshTraceBtn: loadTrace,
      rebootBtn: rebootBp,
      factoryResetBtn: factoryReset,
    };
    Object.keys(map).forEach((id) => {
      const el = $(id);
      if (el && el.addEventListener) el.addEventListener('click', map[id]);
    });
  }

  const portalApi = {
    fmtUid,
    setTab,
    saveKey,
    refreshStatus,
    refreshAll,
    scanWifi,
    loadSaved,
    joinWifi,
    connectSaved,
    forgetWifi,
    applyPhrase,
    resetUid,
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
    refreshAll();
    setInterval(refreshStatus, 5000);
  }
})(typeof window !== 'undefined' ? window : globalThis);
