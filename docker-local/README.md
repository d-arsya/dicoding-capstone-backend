# Docker lokal

Menjalankan seluruh sistem Tumbass di Docker untuk pengembangan: Postgres, backend (folder ini), layanan AI, dan frontend Vite dengan hot reload. Bukan konfigurasi produksi.

Repo lain harus berada di sebelah repo backend:

```text
<folder kerja>/
  dicoding-capstone-backend/   ← repo ini
  dicoding-capstone-ai/
  dicoding-capstone-frontend/
```

`.env` backend dan `.env` layanan AI tetap dipakai (S3, Centrifugo, WAHA, Brevo, API key LLM). Nilai yang harus cocok antarlayanan diambil dari `docker-local/.env`.

## Menjalankan

```bash
cd docker-local
./generate-env.sh              # sekali: kunci ES256 sesi chat, token layanan, sandi role chatbot
docker compose up -d --build   # build pertama beberapa menit
./seed.sh                      # data demo Banyu Bening + chatbot aktif
```

| Layanan | Alamat |
|---|---|
| Halaman menu meja (pelanggan, chat) | `http://www.tumbass.localhost:5173/menu/<qrToken>` (link dicetak `seed.sh`) |
| Dashboard tenant Banyu Bening | http://banyubening.tumbass.localhost:5173 |
| Platform Admin | http://admin.tumbass.localhost:5173 |
| Backend | http://localhost:4050 (OpenAPI: `/openapi.json`) |
| Layanan AI | http://localhost:8000 |
| Postgres | `localhost:5432`, database `banyubening`, user/sandi `postgres` |

`seed.sh` mencetak akun demo (password `password`) dan link halaman menu meja. Seeder menghapus session tenant, jadi login ulang setelah seed.

## LLM

Default `LLM_PROVIDER=deepseek`: isi `DEEPSEEK_API_KEY` di `.env` layanan AI sebelum menjalankan, karena tanpa key layanan AI gagal start. Penyedia lain (API key di `.env` yang sama), atau `fake` untuk teks tiruan tanpa API key:

```bash
LLM_PROVIDER=groq docker compose up -d --no-deps ai
LLM_PROVIDER=fake docker compose up -d --no-deps ai
```

Pakai `--no-deps`: tanpa itu backend ikut dibuat ulang, dan frontend yang meminjam network namespace backend kehilangan port 5173 sampai dibuat ulang dengan `docker compose up -d --force-recreate --no-deps frontend`.

Setelah mengubah kode layanan AI, build lalu buat ulang container-nya (`up --build --no-deps` tidak selalu membuat ulang container):

```bash
docker compose build ai && LLM_PROVIDER=groq docker compose up -d --force-recreate --no-deps ai
```

## Catatan

- **Frontend berbagi network namespace dengan backend.** Saat `NODE_ENV=development`, backend hanya menerima request tanpa tanda tangan ingress dari loopback, jadi proxy Vite memanggil `127.0.0.1:4050`. Karena itu port 5173 dibuka lewat service `backend`, dan `frontend` ikut dibuat ulang bila `backend` dibuat ulang.
- **Seeder berbagi network namespace dengan `db`.** Seeder development hanya berjalan pada database loopback; service `seed` (profil `seed`) melihat Postgres sebagai `localhost` tanpa melonggarkan pemeriksaan itu.
- **`backend.Dockerfile` berbeda dari `Dockerfile` repo.** Dependensi dev tidak di-prune karena `NODE_ENV=development` memakai `pino-pretty` untuk log. Migrasi berjalan setiap container start.
- Role Postgres `tumbass_chatbot` dibuat `init-db/` hanya saat volume database masih kosong. Bila `CHATBOT_DB_PASSWORD` diganti, reset database: `docker compose down -v`.
- Tenant dengan custom domain atau hostname di luar `*.tumbass.localhost:5173` perlu ditambahkan ke `CORS_ORIGINS` layanan AI di `compose.yml`.

## Perintah lain

```bash
docker compose logs -f ai backend   # log
docker compose down                 # hentikan
docker compose down -v              # hentikan dan hapus database
```
