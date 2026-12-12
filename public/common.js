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

// minggu perusahaan: week 1 = minggu (Senin) pertama di tahun itu; 1 cycle = 4 week, 13 cycle = 52 week
function weekInfo(tgl) {
  const d = new Date(tgl + 'T00:00:00Z'), sen = new Date(d); sen.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const firstMon = y => { const j = new Date(Date.UTC(y, 0, 1)); j.setUTCDate(1 + ((8 - j.getUTCDay()) % 7)); return j; };
  let y = sen.getUTCFullYear(); if (sen < firstMon(y)) y--;
  const week = Math.floor((sen - firstMon(y)) / 6048e5) + 1;
  const sab = new Date(sen); sab.setUTCDate(sen.getUTCDate() + 5);
  const f = (x, o) => x.toLocaleDateString('id-ID', { timeZone: 'UTC', ...o });
  return { week, cycle: Math.ceil(week / 4), rentang: `${f(sen, { day: 'numeric' })}–${f(sab, { day: 'numeric', month: 'short', year: 'numeric' })}` };
}
