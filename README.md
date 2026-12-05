# Stand Tunjungan

Laporan penjualan stand rokok Jl. Tunjungan, Surabaya: promotor yang jaga per shift input penjualan, SPV pantau dashboard.

**Stack:** Cloudflare Worker (static assets + API) · Neon Postgres (project `stand-tunjungan`) · GitHub `catrahoo/stand-tunjungan`

## Halaman
| URL | Untuk | Isi |
|---|---|---|
| `/` | Promotor (HP) | Login nama + PIN → pilih tanggal & shift (otomatis sesuai jam) → isi qty terjual per item → jumlah pembeli, setoran tunai/QRIS, catatan → kirim. Riwayat laporan, ganti PIN. |
| `/spv.html` | SPV | Dashboard (omzet, item, pembeli, setoran & selisih, tren harian, per promotor/shift/item, peringatan shift yang belum lapor hari ini), daftar laporan + kunci/buka, export Excel, kelola Produk & Harga, Promotor, Shift, ganti PIN. |

Login SPV awal: nama **SPV**, PIN **1234** → segera ganti di menu Akun.

## Aturan
- 1 laporan = 1 promotor × 1 shift × 1 tanggal. Promotor boleh kirim ulang (update) selama belum dikunci SPV.
- Harga diambil dari database saat lapor dan disalin ke laporan, jadi ganti harga tidak mengubah laporan lama.
- Shift lewat tengah malam (Malam 20:00–02:00) dicatat di tanggal mulai shift.
- Draft input tersimpan di HP bila browser tertutup.

## Item & harga
SPV → menu **Produk & Harga** → isi satu per satu, atau tempel banyak sekaligus (`KODE ; Nama ; Harga ; Kategori`, bisa copy dari Excel).

## API
- `GET /api/meta`, `POST /api/login`
- `GET /api/produk`, `POST /api/pin`
- Promotor: `POST /api/laporan`, `GET /api/laporan/saya`
- SPV: `GET /api/dashboard?dari=&sampai=`, `POST /api/laporan/kunci`, `GET|POST /api/admin/produk|promotor|shift`

## Database
`schema.sql` (tabel `pengguna`, `shift`, `produk`, `laporan`, `laporan_item`) — sudah dijalankan di Neon.

## Deploy
1. Cloudflare → Workers & Pages → Create → Import a repository → pilih `catrahoo/stand-tunjungan` (build otomatis tiap push).
2. Settings → Variables and Secrets → tambah secret:
   - `DATABASE_URL` = connection string Neon project `stand-tunjungan`
   - `APP_SECRET` = teks acak panjang (untuk token login)

Develop Program By Nurman Catra
