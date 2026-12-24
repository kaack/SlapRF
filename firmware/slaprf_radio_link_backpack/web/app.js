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
    t.classList.add('is-visible');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('is-visible'), 2800);
  }

  function fmtUid(u) {
    return u && u.length === 12 ? u.match(/.{1,2}/g).join(':') : (u || 'Locked');
  }

  function emptyRow(msg) {
    return '<div class="empty"><div class="empty-body">' + msg + '</div></div>';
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
      $('lockBar')?.classList.add('is-visible');
      toast('Locked. Enter the ELRS UID or enable Backpack WiFi.');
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
    $('ver').textContent = d.version + (d.apActive ? ' · Hotspot' : ' · Station');
    if (d.connected) setLinkPill('Online', 'good');
    else if (d.apActive) setLinkPill('Hotspot', 'accent');
    else setLinkPill('No server', 'warn');

    $('lockBar').classList.toggle('is-visible', !d.adminUnlocked);
    if (!d.adminUnlocked) {
      $('savedList').innerHTML = emptyRow('Unlock to view saved networks.');
      $('scanList').innerHTML = emptyRow('Unlock to scan for networks.');
    }
    $('stWifi').textContent = d.ssid || (d.apActive ? (d.apSsid || 'SlapRF Link') : 'Not connected');
    $('stWifiSub').textContent = d.ip + (d.rssi ? ' · ' + d.rssi + ' dBm' : '');
    $('stSrv').textContent = d.connected
      ? d.discoveredIp + ':' + d.serverPort
      : (d.configuredHost || 'Searching…');
    $('stSrvSub').textContent = (d.connected ? 'Connected · ' : 'Offline · ') + (d.mode === 'race' ? 'Race' : 'Practice');
    $('stUid').textContent = d.uid ? fmtUid(d.uid) : 'Locked';
    $('stUidSub').textContent = d.uidSynced ? 'Synced from radio' : 'Not synced';
    const up = $('uidPill');
    up.textContent = d.uidSynced ? 'Synced' : 'Not synced';
    up.className = 'badge ' + (d.uidSynced ? 'badge-good' : 'badge-warn');
    $('stHeap').textContent = Math.round((d.freeHeap || 0) / 1024) + ' KB';
    $('stSaved').textContent = (d.savedCount || 0) + ' saved network' + (d.savedCount === 1 ? '' : 's');
    const ap = $('authPill');
    ap.textContent = d.hasAuth ? 'Configured' : 'None';
    ap.className = 'badge' + (d.hasAuth ? ' badge-accent' : '');
    if (!$('sHost').matches(':focus')) $('sHost').value = d.configuredHost || '';
    if (!$('sPort').matches(':focus')) $('sPort').value = d.configuredPort || 8090;
    return d;
  }

  function renderScan(nets) {
    const el = $('scanList');
    if (!nets.length) {
      el.innerHTML = emptyRow('No networks found. Try scanning again.');
      return;
    }
    el.innerHTML = '';
    nets.forEach((n) => {
      const d = document.createElement('div');
      d.className = 'net';
      d.onclick = () => {
        $('wSsid').value = n.ssid;
        $('wPass').focus();
      };
      d.innerHTML = '<div class="nm"></div><div class="meta"></div>';
      d.querySelector('.nm').textContent = n.ssid;
      const tags = [];
      if (n.saved) tags.push('Saved');
      if (n.secured) tags.push('Secured');
      tags.push(n.rssi + ' dBm');
      d.querySelector('.meta').textContent = tags.join(' · ');
      el.appendChild(d);
    });
  }

  async function scanWifi(trigger) {
    const btn = $('scanBtn');
    btn.disabled = true;
    btn.textContent = 'Scanning…';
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
        el.innerHTML = emptyRow('No saved networks yet.');
        return;
      }
      d.networks.forEach((n) => {
        const row = document.createElement('div');
        row.className = 'net is-static';
        const left = document.createElement('div');
        left.className = 'nm';
        left.textContent = n.ssid;
        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = n.active ? 'Connected' : '';
        const acts = document.createElement('div');
        acts.className = 'acts';
        const jb = document.createElement('button');
        jb.className = 'btn btn-sm';
        jb.textContent = 'Join';
        jb.hidden = Boolean(n.active);
        jb.onclick = () => connectSaved(n.ssid);
        const fb = document.createElement('button');
        fb.className = 'btn btn-sm btn-ghost';
        fb.textContent = 'Forget';
        fb.onclick = () => forgetWifi(n.ssid);
        acts.append(jb, fb);
        row.append(left, meta, acts);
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
    const phrase = $('phraseIn').value.trim();
    if (!phrase) {
      toast('Enter a binding phrase.');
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
    toast('UID set to ' + fmtUid(d.uid) + '.');
    refreshStatus();
  }

  async function resetUid() {
    if (!confirm('Clear the synced ELRS UID?')) return;
    await api('./reset-uid', { method: 'POST' });
    toast('UID cleared.');
    refreshStatus();
  }

  async function saveServer() {
    const q = new URLSearchParams({ host: $('sHost').value.trim(), port: $('sPort').value || '8090' });
    await api('./slaprf?' + q.toString());
    toast('Server settings saved.');
    refreshStatus();
  }

  async function saveAuth() {
    const u = $('aUser').value;
    const p = $('aPass').value;
    if (!u) {
      toast('Enter a username.');
      return;
    }
    const b64 = btoa(u + ':' + p);
    await api('./slaprf?' + new URLSearchParams({ auth: b64 }).toString());
    $('aPass').value = '';
    toast('Login saved.');
    refreshStatus();
  }

  async function clearAuth() {
    await api('./slaprf?auth=clear');
    toast('Login cleared.');
    refreshStatus();
  }

  async function loadTrace() {
    try {
      const r = await api('./trace');
      $('traceBox').textContent = (await r.text()).trim() || 'No entries yet.';
    } catch (_) {}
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
    const file = $('otaFile');
    if (file && file.addEventListener) file.addEventListener('change', onFilePicked);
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
