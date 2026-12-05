-- Stand Tunjungan — skema Neon Postgres
-- Jalankan sekali di Neon SQL Editor (aman diulang).

CREATE TABLE IF NOT EXISTS pengguna (
  id         serial PRIMARY KEY,
  nama       text NOT NULL,
  role       text NOT NULL CHECK (role IN ('promotor','spv')),
  pin_hash   text NOT NULL,
  hp         text,
  aktif      boolean NOT NULL DEFAULT true,
  dibuat     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (nama, role)
);

CREATE TABLE IF NOT EXISTS shift (
  kode       text PRIMARY KEY,          -- PAGI / SIANG / MALAM
  nama       text NOT NULL,
  jam_mulai  text NOT NULL,             -- 'HH:MM'
  jam_selesai text NOT NULL,
  urut       int NOT NULL DEFAULT 0,
  aktif      boolean NOT NULL DEFAULT true
);

-- daftar item & harga (diisi SPV dari menu Produk)
CREATE TABLE IF NOT EXISTS produk (
  kode       text PRIMARY KEY,
  nama       text NOT NULL,
  kategori   text,
  satuan     text NOT NULL DEFAULT 'pak',
  harga      int  NOT NULL DEFAULT 0,
  urut       int  NOT NULL DEFAULT 0,
  aktif      boolean NOT NULL DEFAULT true,
  diubah     timestamptz NOT NULL DEFAULT now()
);

-- 1 laporan = 1 promotor x 1 shift x 1 tanggal
CREATE TABLE IF NOT EXISTS laporan (
  id          serial PRIMARY KEY,
  tanggal     date NOT NULL,
  shift_kode  text NOT NULL REFERENCES shift(kode),
  promotor_id int  NOT NULL REFERENCES pengguna(id),
  total_qty   int  NOT NULL DEFAULT 0,
  total_rp    bigint NOT NULL DEFAULT 0,
  pembeli     int  NOT NULL DEFAULT 0,
  tunai       bigint NOT NULL DEFAULT 0,
  qris        bigint NOT NULL DEFAULT 0,
  catatan     text,
  dikirim     timestamptz NOT NULL DEFAULT now(),
  diubah      timestamptz NOT NULL DEFAULT now(),
  dikunci     boolean NOT NULL DEFAULT false,   -- dikunci SPV = promotor tidak bisa edit lagi
  UNIQUE (tanggal, shift_kode, promotor_id)
);

-- detail item (harga disalin saat lapor, jadi histori tidak berubah bila harga diganti)
CREATE TABLE IF NOT EXISTS laporan_item (
  laporan_id  int  NOT NULL REFERENCES laporan(id) ON DELETE CASCADE,
  kode_produk text NOT NULL,
  nama_produk text NOT NULL,
  qty         int  NOT NULL,
  harga       int  NOT NULL,
  subtotal    bigint NOT NULL,
  PRIMARY KEY (laporan_id, kode_produk)
);

CREATE INDEX IF NOT EXISTS laporan_tgl_idx ON laporan (tanggal);
CREATE INDEX IF NOT EXISTS laporan_item_produk_idx ON laporan_item (kode_produk);

-- data awal
INSERT INTO shift (kode,nama,jam_mulai,jam_selesai,urut) VALUES
  ('PAGI','Shift Pagi','08:00','14:00',1),
  ('SIANG','Shift Siang','14:00','20:00',2),
  ('MALAM','Shift Malam','20:00','02:00',3)
ON CONFLICT (kode) DO NOTHING;

-- akun SPV awal: nama "SPV", PIN 1234 (segera ganti di menu Akun)
-- pin_hash = sha256('stand-tunjungan:' || PIN)
INSERT INTO pengguna (nama, role, pin_hash)
VALUES ('SPV','spv', encode(sha256(convert_to('stand-tunjungan:1234','UTF8')),'hex'))
ON CONFLICT (nama, role) DO NOTHING;
