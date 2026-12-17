# Justfish Chrome Console

Dashboard **Vite + React + TypeScript + Tailwind CSS**, berjalan di GitHub-hosted runner bersama Chrome, Xvfb, VNC dan Cloudflare Tunnel.

**Dashboard:** https://vnc1.justfish.dpdns.org/

## Jalankan lewat website GitHub

1. Buka [Actions → chrome-vnc-session](https://github.com/justFishLab/chrome-monitor/actions/workflows/vnc-session.yml).
2. Klik **Run workflow**, pilih branch **main**.
3. Isi **minutes**: 15–360, default **360**. Ini budget total sejak setup dimulai. Delapan menit terakhir disisihkan untuk shutdown dan backup sebelum batas keras 6 jam GitHub.
4. `extra_urls` opsional: URL HTTP/HTTPS tambahan, pisahkan dengan spasi; setiap URL dibuka pada tab tersendiri. Arena dibuka otomatis; Google tidak. Tampilan memakai 1600×900. Background timer tetap tidak di-throttle agar tab aktif lebih responsif, dengan konsekuensi penggunaan CPU lebih tinggi.
5. Klik tombol hijau **Run workflow**. Tunggu langkah **Start console and tunnel** selesai.
6. Buka domain dashboard, masuk melalui Cloudflare Access.

**Error 1033** berarti tunnel tidak aktif: periksa job di GitHub. Redirect Access 302 hanya membuktikan halaman login Access aktif, bukan kesehatan runner.

**noVNC “Failed to connect to server” pada dashboard versi awal:** gunakan [viewer dengan path absolut](https://vnc1.justfish.dpdns.org/novnc/vnc.html?autoconnect=1&resize=scale&host=&port=&path=%2Fnovnc%2Fwebsockify). noVNC 1.6 menyelesaikan path relatif terhadap `/novnc/vnc.html`; path lama menggandakan `/novnc/`. Tombol pada build terbaru memakai path absolut dan menghapus override host/port lama. Tautan ini dapat dipakai pada runner lama tanpa me-restart Chrome.

## Fitur dashboard

- Statistik realtime (SSE, setiap 2 detik): penggunaan CPU, logical threads, core yang terlihat oleh VM, RAM, disk, load average, hostname, waktu sesi.
- Input URL membuat **tab baru** lewat CDP.
- Setiap tab memiliki kartu, judul, URL, ID, runtime, dan tombol **Live screenshot**. Preview hanya menangkap tab yang dipilih tiap 5 detik; frame yang tidak berubah tidak dikirim ulang. Screenshot diproses di memori dan tidak ditulis ke disk. Workflow masih mengunggah `/tmp/arena-login-check.png` sebagai artifact pemeriksaan login; file diagnostik itu terpisah dari preview screenshot, dan dihapus sesudah unggah.
- Jika runner belum memiliki swap aktif, workflow mencoba menambahkan swap sementara 4 GiB. Swap ikut hilang saat GitHub runner dihancurkan; metrik RAM menampilkan penggunaan swap. Navigasi dalam tab tidak mereset runtime; ini bukan waktu percakapan Arena.
- **Open tab in VNC** memfokuskan tab yang sudah ada, tanpa reload, lalu membuka viewer. Masukkan password VNC yang telah disiapkan.
- VNC adalah **satu desktop bersama**, bukan satu desktop terpisah per kartu. Tutup viewer untuk memutus tampilan; Chrome tetap hidup.
- **Periksa login** membaca indikator UI Google/Arena tanpa menampilkan nilai cookie. Jika hasil belum terkonfirmasi, periksa melalui VNC.
- **Runner & schedule**: ubah budget sesi aktif, antrekan runner berikutnya, atau simpan jadwal UTC.
- **Simpan profil & akhiri sesi** melakukan shutdown teratur dan mencadangkan profil. Lebih baik daripada tombol Cancel GitHub yang dapat membatasi waktu cleanup.

## Jadwal dan runner berikutnya

Dashboard menyimpan pilihan jam/durasi di repository variable `CHROME_SCHEDULE` menggunakan secret `CONTROL_TOKEN` (token GitHub yang bisa mengubah Actions variables dan dispatch workflow di repo ini).

Workflow `console-runner-scheduler` berjalan setiap jam pada menit **:17 UTC**. Jika jam itu dipilih dan tidak ada session run aktif/pending, ia memulai runner baru. Jadwal tetap berfungsi saat dashboard mati. Kosongkan pilihan jam untuk mematikannya. Jadwal **nonaktif secara default**.

- Contoh 00, 06, 12, 18 berarti pemeriksaan 00:17, 06:17, 12:17, 18:17 UTC. WIB = UTC+7.
- GitHub dapat menunda scheduled workflows. Jadwal yang bertemu sesi aktif dilewati.
- **Antrekan runner** mengirim workflow dispatch, dengan concurrency group yang sama. Runner baru menunggu sesi aktif selesai. GitHub hanya menyimpan satu pending run pada group ini; permintaan antrean baru dapat mengganti yang pending.
- Pergantian runner memiliki downtime instalasi. Dashboard mati selama pergantian.
- Cookie/site storage dipulihkan; **state tab/JS dalam RAM tidak berpindah antar-mesin**. Sesi login tetap bisa kedaluwarsa atau meminta verifikasi ulang dari situs.

## Profile persistence

`PROFILE_PASSPHRASE` mengenkripsi profil sebelum diunggah. Backup menyertakan seluruh profil kecuali cache disposable dan lock. Chrome dihentikan sebelum pengarsipan; gagal berhenti bersih berarti backup ditolak.

Cache memakai key unik `chrome-profile-<run_id>-<attempt>` dan dipulihkan melalui prefix terbaru. Step **Verify backup exists** mengecek cache benar-benar ada. Artifact **encrypted-chrome-profile** menjadi salinan pemulihan selama 7 hari. Backup lama tidak dihapus sebelum pengganti terverifikasi. Cache tetap mengikuti batas/eviction GitHub; bukan penyimpanan permanen.

Portabilitas cookie uji telah diuji lintas runner. Itu tidak menjamin semua sesi Google/Arena diterima selamanya. `--password-store=basic` dipakai konsisten di Linux; arsip tetap dienkripsi dengan passphrase terpisah.

Jika cache sudah dieviction, unduh artifact terenkripsi terbaru dari run sebelumnya dan simpan ulang sebagai cache atau restore secara manual sebelum memulai Chrome. Jangan ganti passphrase sebelum semua backup lama dipindahkan.

## Konfigurasi domain dan secrets

Cloudflare named tunnel tetap mengarah ke **HTTP `localhost:6080`**. Domain tidak perlu diubah:

```
Cloudflare Access → Cloudflare Tunnel → console :6080
                                       ├─ /            Vite build
                                       ├─ /api/*      system + CDP controls
                                       └─ /novnc/*    HTTP/WebSocket proxy :6081 → VNC :5900
Chrome CDP :9222 / Xvfb :99 (lokal)
```

Repository secrets:

| Secret | Fungsi |
|---|---|
| `CF_TOKEN` | Connector named tunnel |
| `VNC_PASSWORD` | Password VNC (8 karakter signifikan) |
| `PROFILE_PASSPHRASE` | Enkripsi backup profil; pertahankan nilainya |
| `CONTROL_TOKEN` | Ubah jadwal repository variable / dispatch runner berikutnya |

Token kontrol hanya ada di backend. Endpoint mutasi memakai token anti-CSRF, sedangkan identitas pengguna dikontrol Cloudflare Access pada seluruh hostname.

## Development dan checks

```sh
npm ci
npm test
npm run build
npm start                 # backend + build, 127.0.0.1:6080
npm run dev              # Vite dev server; proxy API ke backend
```

Backend menampilkan status disconnected jika Chrome lokal tidak ada. Untuk koneksi penuh, sediakan Chrome CDP :9222 dan noVNC :6081.

Workflow menjalankan smoke test terhadap mesin asli: telemetry, create/activate tab sementara, halaman noVNC dan handshake WebSocket RFB. Tes browser Playwright juga membuka iframe dari tombol dashboard, mengisi password VNC, dan memastikan framebuffer terhubung serta terlihat. Hasil serta indikator login dipublikasikan sebagai artifact **console-readiness** sebelum sesi idle. Probe tidak memuat ulang tab Google/Arena pengguna.
