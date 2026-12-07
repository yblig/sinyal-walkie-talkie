# Sinyal — walkie-talkie tim

Aplikasi Android push-to-talk: kirim pesan suara ke grup, lihat lokasi anggota (cuma di dalam grup, terenkripsi end-to-end), cari teman dari kontak, dan denah ruangan dengan deteksi Wi-Fi.

**Download APK:** buka [Releases](../../releases/latest) di HP, tap file `.apk`, lalu install.

- Realtime lewat broker MQTT publik (bisa diganti di Profil → Server radio). Semua anggota grup harus pakai server yang sama.
- Enkripsi AES-256-GCM per grup, undangan ECDH P-256, nomor HP di-hash.
- Lihat `DESIGN.md` untuk detail protokol.

Dev: `npm i && npm run build && npx cap sync android`. Tes 2 user lokal: `node test/broker.mjs` lalu `node test/e2e.mjs`.
