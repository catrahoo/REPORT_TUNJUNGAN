// Stand Tunjungan — Cloudflare Worker + Neon Postgres
// Secret: DATABASE_URL (wajib), APP_SECRET (disarankan) — Worker → Settings → Variables and Secrets
import { neon } from '@neondatabase/serverless';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const err = (msg, status = 400) => json({ error: msg }, status);

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64u = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

// PIN disimpan sebagai sha256('stand-tunjungan:' + PIN) — sama dengan schema.sql
const hashPin = async pin => hex(await crypto.subtle.digest('SHA-256', enc.encode('stand-tunjungan:' + pin)));

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
const secretOf = env => env.APP_SECRET || env.DATABASE_URL;

async function makeToken(env, user) {
  const body = b64u(JSON.stringify({ id: user.id, role: user.role, nama: user.nama, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 }));
  return body + '.' + await hmac(secretOf(env), body);
}
async function readToken(env, req) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [body, sig] = t.split('.');
  if (!body || !sig || sig !== await hmac(secretOf(env), body)) return null;
  try { const p = JSON.parse(unb64u(body)); return p.exp > Date.now() ? p : null; } catch { return null; }
}

const int = (v, min = 0, max = 1e12) => Math.min(max, Math.max(min, parseInt(v) || 0));
const str = (v, n = 120) => String(v ?? '').trim().slice(0, n);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
// tanggal hari ini WIB
const todayWIB = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

// ---------- jadwal jaga otomatis (acak tiap minggu, Senin–Sabtu) ----------
// jadwal_mode promotor: tetap3 = selalu 3 shift/minggu · malam = hanya shift malam · utama_malam = diutamakan malam · rotasi = dibagi rata · tidak = tidak dijadwalkan
const senin = (tgl, plusMinggu = 0) => { const d = new Date(tgl + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 7 * plusMinggu); return d.toISOString().slice(0, 10); };
const acak = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function susunJadwal(orang, shifts, hari = [1, 2, 3, 4, 5, 6]) {
  const K = shifts.map(s => s.kode), MALAM = K[K.length - 1], PAGI = K[0];
  const tetap = orang.filter(o => o.jadwal_mode === 'tetap3'), lain = orang.filter(o => ['rotasi', 'malam', 'utama_malam'].includes(o.jadwal_mode));
  const total = hari.length * K.length, sisa = total - 3 * tetap.length;
  if (sisa < 0 || (sisa > 0 && !lain.length)) return null;
  const semua = [...tetap, ...lain];
  let terbaik = null;
  for (let coba = 0; coba < 300 && !(terbaik && terbaik.pen === 0); coba++) {
    // target shift per orang: tetap3 = 3, sisanya dibagi rata (kelebihan diundi)
    const target = {}; tetap.forEach(o => target[o.id] = 3);
    const base = Math.floor(sisa / lain.length); let lebih = sisa - base * lain.length;
    lain.forEach(o => target[o.id] = base);
    for (const o of acak([...lain])) { if (!lebih) break; target[o.id]++; lebih--; }
    if (lain.filter(o => o.jadwal_mode === 'malam').reduce((a, o) => a + target[o.id], 0) > hari.length) continue;
    // isi greedy per hari: malam dulu, lalu acak; pilih yang sisa targetnya paling banyak
    const sisaT = { ...target }, punya = {}; semua.forEach(o => punya[o.id] = []);
    let gagal = false;
    for (const h of hari) {
      for (const k of [MALAM, ...acak(K.filter(x => x !== MALAM))]) {
        const ok = semua.filter(o => sisaT[o.id] > 0 && (o.jadwal_mode !== 'malam' || k === MALAM)
          && !punya[o.id].some(x => x.h === h || (x.k === MALAM && k === PAGI && x.h === h - 1)));
        if (!ok.length) { gagal = true; break; }
        // prioritas: malam-only di slot malam, lalu sisa target terbanyak, hindari hari kemarin & shift yang sama
        const skor = o => (o.jadwal_mode === 'malam' && k === MALAM ? 100 : 0) + (o.jadwal_mode === 'utama_malam' ? (k === MALAM ? 60 : -40) : 0) + sisaT[o.id] * 10
          - (punya[o.id].some(x => x.h === h - 1) ? 6 : 0) - (o.jadwal_mode !== 'malam' && punya[o.id].some(x => x.k === k) ? 4 : 0) + Math.random() * 5;
        const o = ok.sort((a, b) => skor(b) - skor(a))[0];
        punya[o.id].push({ h, k }); sisaT[o.id]--;
      }
      if (gagal) break;
    }
    if (gagal) continue;
    let pen = 0;
    for (const o of semua) {
      const m = punya[o.id].sort((a, b) => a.h - b.h);
      for (let j = 1; j < m.length; j++) if (m[j].h - m[j - 1].h === 1) pen += 2;
      if (o.jadwal_mode !== 'malam') pen += m.length - new Set(m.map(x => x.k)).size;
      if (o.jadwal_mode === 'tetap3' && new Set(m.map(x => x.k)).size < 2) pen += 3;
      if (o.jadwal_mode === 'utama_malam') pen += 5 * m.filter(x => x.k !== MALAM).length; // rumah jauh (Sidoarjo) → utamakan malam
    }
    if (!terbaik || pen < terbaik.pen) terbaik = { pen, punya };
  }
  return terbaik && semua.flatMap(o => terbaik.punya[o.id].map(x => ({ hari: x.h, shift_kode: x.k, promotor_id: o.id })));
}
async function buatJadwal(sql, mulai, ganti = false) {
  const [orang, shifts] = await Promise.all([
    sql`SELECT id,nama,jadwal_mode FROM pengguna WHERE role='promotor' AND aktif AND jadwal_mode <> 'tidak'`,
    sql`SELECT kode FROM shift WHERE aktif ORDER BY urut`,
  ]);
  const rows = susunJadwal(orang, shifts);
  if (!rows) return false;
  if (ganti) await sql`DELETE FROM jadwal WHERE berlaku_mulai=${mulai}`;
  await sql`INSERT INTO jadwal (berlaku_mulai,hari,shift_kode,promotor_id)
    SELECT ${mulai}::date, (x->>'hari')::int, x->>'shift_kode', (x->>'promotor_id')::int FROM jsonb_array_elements(${JSON.stringify(rows)}::jsonb) x
    ON CONFLICT DO NOTHING`;
  return true;
}
const ambilJadwal = (sql, tgl) => sql`SELECT j.berlaku_mulai::text, j.hari, j.shift_kode, j.promotor_id, u.nama FROM jadwal j JOIN pengguna u ON u.id=j.promotor_id
  WHERE j.berlaku_mulai = ${tgl} ORDER BY j.hari`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!env.DATABASE_URL) return err('DATABASE_URL belum diset', 500);
    const sql = neon(env.DATABASE_URL);
    const M = req.method;

    try {
      // ---------- publik ----------
      // daftar nama promotor aktif + shift (untuk layar login & form)
      if (p === '/api/meta' && M === 'GET') {
        const hari = todayWIB(), depan = senin(hari, 1), lusa = senin(hari, 2);
        // jadwal 2 minggu ke depan dibuat otomatis (acak) bila belum ada
        for (const t of [depan, lusa]) if (!(await sql`SELECT 1 FROM jadwal WHERE berlaku_mulai=${t} LIMIT 1`).length) await buatJadwal(sql, t);
        const [promotor, shift, ini] = await Promise.all([
          sql`SELECT id,nama FROM pengguna WHERE role='promotor' AND aktif ORDER BY nama`,
          sql`SELECT kode,nama,jam_mulai,jam_selesai FROM shift WHERE aktif ORDER BY urut`,
          sql`SELECT max(berlaku_mulai)::text t FROM jadwal WHERE berlaku_mulai <= ${hari}`,
        ]);
        const [jadwal, jadwal_depan, jadwal_lusa] = await Promise.all([ini[0].t ? ambilJadwal(sql, ini[0].t) : [], ambilJadwal(sql, depan), ambilJadwal(sql, lusa)]);
        return json({ promotor, shift, jadwal, jadwal_depan, jadwal_lusa, hari_ini: hari });
      }

      if (p === '/api/login' && M === 'POST') {
        const b = await req.json();
        const role = b.role === 'spv' ? 'spv' : 'promotor';
        const h = await hashPin(str(b.pin, 20));
        const rows = role === 'spv'
          ? await sql`SELECT id,nama,role FROM pengguna WHERE role='spv' AND aktif AND lower(nama)=lower(${str(b.nama, 60)}) AND pin_hash=${h}`
          : await sql`SELECT id,nama,role FROM pengguna WHERE role='promotor' AND aktif AND id=${int(b.id)} AND pin_hash=${h}`;
        if (!rows.length) return err('Nama atau PIN salah', 401);
        return json({ token: await makeToken(env, rows[0]), user: rows[0] });
      }

      // ---------- perlu login ----------
      const me = await readToken(env, req);
      if (!me) return err('Sesi habis, silakan login lagi', 401);

      if (p === '/api/produk' && M === 'GET') {
        return json(await sql`SELECT kode,nama,kategori,satuan,harga FROM produk WHERE aktif ORDER BY urut,nama`);
      }

      // ganti PIN sendiri
      if (p === '/api/pin' && M === 'POST') {
        const b = await req.json();
        const baru = str(b.pin_baru, 20);
        if (!/^\d{4,8}$/.test(baru)) return err('PIN baru harus 4–8 angka');
        const r = await sql`UPDATE pengguna SET pin_hash=${await hashPin(baru)} WHERE id=${me.id} AND pin_hash=${await hashPin(str(b.pin_lama, 20))} RETURNING id`;
        return r.length ? json({ ok: true }) : err('PIN lama salah');
      }

      // ---------- PROMOTOR ----------
      if (p === '/api/laporan' && M === 'POST') {
        if (me.role !== 'promotor') return err('Khusus promotor', 403);
        const b = await req.json();
        const tanggal = isDate(b.tanggal) ? b.tanggal : todayWIB();
        const shiftKode = str(b.shift_kode, 20);
        const sh = await sql`SELECT kode FROM shift WHERE kode=${shiftKode} AND aktif`;
        if (!sh.length) return err('Shift tidak valid');
        // harga diambil dari database, bukan dari HP
        const qtyMap = {};
        for (const i of (Array.isArray(b.items) ? b.items : []).slice(0, 300)) {
          const q = int(i.qty, 0, 100000); if (q > 0) qtyMap[str(i.kode, 30)] = q;
        }
        const kodes = Object.keys(qtyMap);
        const prods = kodes.length ? await sql`SELECT kode,nama,harga FROM produk WHERE kode = ANY(${kodes})` : [];
        const items = prods.map(x => ({ kode: x.kode, nama: x.nama, qty: qtyMap[x.kode], harga: x.harga, subtotal: qtyMap[x.kode] * x.harga }));
        const total_qty = items.reduce((a, i) => a + i.qty, 0);
        const total_rp = items.reduce((a, i) => a + i.subtotal, 0);

        const catatan = str(b.catatan, 1000);
        if (!catatan) return err('Catatan wajib diisi');
        // foto crowd: JPEG terkompres dari HP (data URL), maks 10 foto, ±500 KB per foto
        const fotos = (Array.isArray(b.fotos) ? b.fotos : []).slice(0, 10)
          .filter(f => typeof f === 'string' && /^data:image\/(jpeg|webp|png);base64,/.test(f) && f.length < 700000);
        if (fotos.length && fotos.length < 3) return err('Foto crowd minimal 3');

        const lock = await sql`SELECT l.id, l.dikunci, (SELECT count(*)::int FROM laporan_foto f WHERE f.laporan_id=l.id) n_foto
          FROM laporan l WHERE tanggal=${tanggal} AND shift_kode=${shiftKode} AND promotor_id=${me.id}`;
        if (lock[0]?.dikunci) return err('Laporan shift ini sudah dikunci SPV, tidak bisa diubah');
        if (!fotos.length && !(lock[0]?.n_foto >= 3)) return err('Upload foto crowd minimal 3');

        const vals = [int(b.pembeli, 0, 100000), int(b.tunai), int(b.qris), catatan, int(b.photobooth, 0, 100000)];
        const r = await sql.transaction(tx => [
          tx`INSERT INTO laporan (tanggal,shift_kode,promotor_id,total_qty,total_rp,pembeli,tunai,qris,catatan,photobooth)
             VALUES (${tanggal},${shiftKode},${me.id},${total_qty},${total_rp},${vals[0]},${vals[1]},${vals[2]},${vals[3]},${vals[4]})
             ON CONFLICT (tanggal,shift_kode,promotor_id) DO UPDATE SET total_qty=EXCLUDED.total_qty,total_rp=EXCLUDED.total_rp,
               pembeli=EXCLUDED.pembeli,tunai=EXCLUDED.tunai,qris=EXCLUDED.qris,catatan=EXCLUDED.catatan,photobooth=EXCLUDED.photobooth,diubah=now()
             WHERE NOT laporan.dikunci RETURNING id`,
          tx`DELETE FROM laporan_item WHERE laporan_id = (SELECT id FROM laporan WHERE tanggal=${tanggal} AND shift_kode=${shiftKode} AND promotor_id=${me.id} AND NOT dikunci)`,
          tx`INSERT INTO laporan_item (laporan_id,kode_produk,nama_produk,qty,harga,subtotal)
             SELECT l.id, x->>'kode', x->>'nama', (x->>'qty')::int, (x->>'harga')::int, (x->>'subtotal')::bigint
             FROM laporan l, jsonb_array_elements(${JSON.stringify(items)}::jsonb) x
             WHERE l.tanggal=${tanggal} AND l.shift_kode=${shiftKode} AND l.promotor_id=${me.id} AND NOT l.dikunci`,
        ]);
        if (!r[0].length) return err('Laporan sudah dikunci SPV');
        const lapId = r[0][0].id;
        if (fotos.length) {
          await sql`DELETE FROM laporan_foto WHERE laporan_id=${lapId}`;
          for (let i = 0; i < fotos.length; i++)
            await sql`INSERT INTO laporan_foto (laporan_id,urut,data,ukuran) VALUES (${lapId},${i + 1},${fotos[i]},${Math.round(fotos[i].length * 0.75)})`;
        }
        return json({ ok: true, id: lapId, total_qty, total_rp });
      }

      // riwayat laporan milik promotor (30 terakhir)
      if (p === '/api/laporan/saya' && M === 'GET') {
        const rows = await sql`SELECT l.id,l.tanggal::text,l.shift_kode,s.nama shift,l.total_qty,l.total_rp,l.pembeli,l.photobooth,l.catatan,l.dikunci,l.diubah,
            (SELECT count(*)::int FROM laporan_foto WHERE laporan_id=l.id) n_foto,
            COALESCE((SELECT json_agg(json_build_object('kode',kode_produk,'nama',nama_produk,'qty',qty,'harga',harga,'subtotal',subtotal) ORDER BY nama_produk) FROM laporan_item WHERE laporan_id=l.id),'[]') items
          FROM laporan l JOIN shift s ON s.kode=l.shift_kode WHERE l.promotor_id=${me.id} ORDER BY l.tanggal DESC, s.urut DESC LIMIT 30`;
        return json(rows);
      }

      // foto crowd satu laporan (promotor hanya miliknya sendiri)
      if (p === '/api/laporan/foto' && M === 'GET') {
        const id = int(url.searchParams.get('id'));
        const own = me.role === 'spv' ? [1] : await sql`SELECT 1 FROM laporan WHERE id=${id} AND promotor_id=${me.id}`;
        if (!own.length) return err('Tidak diizinkan', 403);
        return json((await sql`SELECT data FROM laporan_foto WHERE laporan_id=${id} ORDER BY urut`).map(x => x.data));
      }

      // ---------- SPV ----------
      if (me.role !== 'spv') return err('Khusus SPV', 403);

      if (p === '/api/dashboard' && M === 'GET') {
        const dari = isDate(url.searchParams.get('dari')) ? url.searchParams.get('dari') : todayWIB();
        const sampai = isDate(url.searchParams.get('sampai')) ? url.searchParams.get('sampai') : dari;
        const [ringkas, harian, perPromotor, perProduk, perShift, laporan, belum] = await Promise.all([
          sql`SELECT COALESCE(sum(total_rp),0)::bigint omzet, COALESCE(sum(total_qty),0)::int qty, COALESCE(sum(pembeli),0)::int pembeli, COALESCE(sum(photobooth),0)::int photobooth,
                     COALESCE(sum(tunai),0)::bigint tunai, COALESCE(sum(qris),0)::bigint qris, count(*)::int laporan
              FROM laporan WHERE tanggal BETWEEN ${dari} AND ${sampai}`,
          sql`SELECT d::date::text tanggal, COALESCE(sum(l.total_rp),0)::bigint omzet, COALESCE(sum(l.total_qty),0)::int qty
              FROM generate_series(${dari}::date, ${sampai}::date, interval '1 day') d
              LEFT JOIN laporan l ON l.tanggal = d::date GROUP BY d ORDER BY d`,
          sql`SELECT u.nama, count(l.id)::int laporan, COALESCE(sum(l.total_rp),0)::bigint omzet, COALESCE(sum(l.total_qty),0)::int qty, COALESCE(sum(l.pembeli),0)::int pembeli, COALESCE(sum(l.photobooth),0)::int photobooth
              FROM pengguna u LEFT JOIN laporan l ON l.promotor_id=u.id AND l.tanggal BETWEEN ${dari} AND ${sampai}
              WHERE u.role='promotor' AND (u.aktif OR l.id IS NOT NULL) GROUP BY u.id,u.nama ORDER BY omzet DESC, u.nama`,
          sql`SELECT i.kode_produk kode, max(i.nama_produk) nama, sum(i.qty)::int qty, sum(i.subtotal)::bigint omzet
              FROM laporan_item i JOIN laporan l ON l.id=i.laporan_id WHERE l.tanggal BETWEEN ${dari} AND ${sampai}
              GROUP BY i.kode_produk ORDER BY qty DESC`,
          sql`SELECT s.kode, s.nama, s.jam_mulai, s.jam_selesai, count(l.id)::int laporan, COALESCE(sum(l.total_rp),0)::bigint omzet, COALESCE(sum(l.total_qty),0)::int qty
              FROM shift s LEFT JOIN laporan l ON l.shift_kode=s.kode AND l.tanggal BETWEEN ${dari} AND ${sampai}
              GROUP BY s.kode,s.nama,s.jam_mulai,s.jam_selesai,s.urut ORDER BY s.urut`,
          sql`SELECT l.id,l.tanggal::text,s.nama shift,u.nama promotor,l.total_qty,l.total_rp,l.pembeli,l.photobooth,l.catatan,l.dikunci,l.diubah,
            (SELECT count(*)::int FROM laporan_foto WHERE laporan_id=l.id) n_foto,
                COALESCE((SELECT json_agg(json_build_object('kode',kode_produk,'nama',nama_produk,'qty',qty,'harga',harga,'subtotal',subtotal) ORDER BY nama_produk) FROM laporan_item WHERE laporan_id=l.id),'[]') items
              FROM laporan l JOIN shift s ON s.kode=l.shift_kode JOIN pengguna u ON u.id=l.promotor_id
              WHERE l.tanggal BETWEEN ${dari} AND ${sampai} ORDER BY l.tanggal DESC, s.urut DESC LIMIT 500`,
          // shift hari ini yang belum ada laporannya
          sql`SELECT s.nama, s.jam_mulai, s.jam_selesai FROM shift s WHERE s.aktif
              AND NOT EXISTS (SELECT 1 FROM laporan l WHERE l.shift_kode=s.kode AND l.tanggal=${todayWIB()}) ORDER BY s.urut`,
        ]);
        return json({ dari, sampai, ringkas: ringkas[0], harian, perPromotor, perProduk, perShift, laporan, belum_lapor_hari_ini: belum });
      }

      // kunci / buka kunci laporan
      if (p === '/api/laporan/kunci' && M === 'POST') {
        const b = await req.json();
        await sql`UPDATE laporan SET dikunci=${!!b.kunci} WHERE id=${int(b.id)}`;
        return json({ ok: true });
      }

      // --- master produk ---
      if (p === '/api/admin/produk' && M === 'GET')
        return json(await sql`SELECT kode,nama,kategori,satuan,harga,urut,aktif FROM produk ORDER BY urut,nama`);
      if (p === '/api/admin/produk' && M === 'POST') {
        const b = await req.json();
        const kode = str(b.kode, 30).toUpperCase();
        if (!kode || !str(b.nama)) return err('Kode dan nama wajib diisi');
        await sql`INSERT INTO produk (kode,nama,kategori,satuan,harga,urut,aktif) VALUES
          (${kode},${str(b.nama)},${str(b.kategori, 40) || null},${str(b.satuan, 15) || 'pak'},${int(b.harga)},${int(b.urut, -9999, 9999)},${b.aktif !== false})
          ON CONFLICT (kode) DO UPDATE SET nama=EXCLUDED.nama,kategori=EXCLUDED.kategori,satuan=EXCLUDED.satuan,harga=EXCLUDED.harga,urut=EXCLUDED.urut,aktif=EXCLUDED.aktif,diubah=now()`;
        return json({ ok: true });
      }

      // --- master promotor ---
      if (p === '/api/admin/promotor' && M === 'GET')
        return json(await sql`SELECT id,nama,hp,aktif,jadwal_mode FROM pengguna WHERE role='promotor' ORDER BY aktif DESC, nama`);
      if (p === '/api/admin/promotor' && M === 'POST') {
        const b = await req.json();
        const nama = str(b.nama, 60), pin = str(b.pin, 20);
        if (!nama) return err('Nama wajib diisi');
        if (pin && !/^\d{4,8}$/.test(pin)) return err('PIN harus 4–8 angka');
        if (b.id) {
          await sql`UPDATE pengguna SET nama=${nama}, hp=${str(b.hp, 20) || null}, aktif=${b.aktif !== false} WHERE id=${int(b.id)} AND role='promotor'`;
          if (['rotasi', 'tetap3', 'malam', 'utama_malam', 'tidak'].includes(b.jadwal_mode)) await sql`UPDATE pengguna SET jadwal_mode=${b.jadwal_mode} WHERE id=${int(b.id)} AND role='promotor'`;
          if (pin) await sql`UPDATE pengguna SET pin_hash=${await hashPin(pin)} WHERE id=${int(b.id)} AND role='promotor'`;
        } else {
          if (!pin) return err('PIN wajib untuk promotor baru');
          const ada = await sql`SELECT 1 FROM pengguna WHERE role='promotor' AND lower(nama)=lower(${nama})`;
          if (ada.length) return err('Nama promotor sudah ada');
          await sql`INSERT INTO pengguna (nama,role,pin_hash,hp) VALUES (${nama},'promotor',${await hashPin(pin)},${str(b.hp, 20) || null})`;
        }
        return json({ ok: true });
      }

      // --- jadwal jaga ---
      if (p === '/api/admin/jadwal' && M === 'GET') {
        const hari = todayWIB(), ini = senin(hari), depan = senin(hari, 1);
        const [a, b2] = await Promise.all([ambilJadwal(sql, ini), ambilJadwal(sql, depan)]);
        return json({ ini, depan, jadwal_ini: a, jadwal_depan: b2 });
      }
      if (p === '/api/admin/jadwal/acak' && M === 'POST') {   // acak ulang jadwal minggu depan
        const ok = await buatJadwal(sql, senin(todayWIB(), 1), true);
        return ok ? json({ ok: true }) : err('Jadwal tidak bisa disusun — cek pengaturan Jadwal di menu Promotor');
      }
      if (p === '/api/admin/jadwal' && M === 'POST') {        // ganti 1 sel jadwal
        const b = await req.json();
        if (!isDate(b.berlaku_mulai) || !str(b.shift_kode)) return err('Data tidak lengkap');
        if (b.promotor_id) await sql`INSERT INTO jadwal (berlaku_mulai,hari,shift_kode,promotor_id) VALUES (${b.berlaku_mulai},${int(b.hari, 1, 7)},${str(b.shift_kode, 20)},${int(b.promotor_id)})
          ON CONFLICT (berlaku_mulai,hari,shift_kode) DO UPDATE SET promotor_id=EXCLUDED.promotor_id`;
        else await sql`DELETE FROM jadwal WHERE berlaku_mulai=${b.berlaku_mulai} AND hari=${int(b.hari, 1, 7)} AND shift_kode=${str(b.shift_kode, 20)}`;
        return json({ ok: true });
      }

      // --- master shift ---
      if (p === '/api/admin/shift' && M === 'GET')
        return json(await sql`SELECT kode,nama,jam_mulai,jam_selesai,urut,aktif FROM shift ORDER BY urut`);
      if (p === '/api/admin/shift' && M === 'POST') {
        const b = await req.json();
        const kode = str(b.kode, 20).toUpperCase();
        const jam = v => /^\d{2}:\d{2}$/.test(v || '') ? v : null;
        if (!kode || !str(b.nama) || !jam(b.jam_mulai) || !jam(b.jam_selesai)) return err('Kode, nama, jam mulai & selesai (HH:MM) wajib');
        await sql`INSERT INTO shift (kode,nama,jam_mulai,jam_selesai,urut,aktif) VALUES (${kode},${str(b.nama, 40)},${b.jam_mulai},${b.jam_selesai},${int(b.urut, 0, 99)},${b.aktif !== false})
          ON CONFLICT (kode) DO UPDATE SET nama=EXCLUDED.nama,jam_mulai=EXCLUDED.jam_mulai,jam_selesai=EXCLUDED.jam_selesai,urut=EXCLUDED.urut,aktif=EXCLUDED.aktif`;
        return json({ ok: true });
      }

      return err('Tidak ditemukan', 404);
    } catch (e) {
      return err('Server error: ' + (e.message || e), 500);
    }
  },
};
