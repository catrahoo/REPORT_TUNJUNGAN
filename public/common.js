// helper bersama halaman Promotor & SPV
const $ = s => document.querySelector(s);
const rp = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
const num = n => Number(n || 0).toLocaleString('id-ID');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tglID = t => t ? new Date(t + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';

function toast(msg, ms = 2500) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
  document.body.appendChild(d); setTimeout(() => d.remove(), ms);
}

function makeApi(storeKey, onLogout) {
  return async function api(path, body, method) {
    const tok = localStorage.getItem(storeKey);
    const r = await fetch(path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json().catch(() => ({ error: 'Respon tidak valid' }));
    if (r.status === 401 && tok) { localStorage.removeItem(storeKey); onLogout && onLogout(); }
    if (!r.ok) throw new Error(d.error || 'Gagal');
    return d;
  };
}
