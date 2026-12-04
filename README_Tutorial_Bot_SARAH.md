# Tutorial Membuat Bot Telegram SARAH dengan Cloudflare Workers

Panduan ini menjelaskan proses dari membuat bot Telegram sampai bot
SARAH aktif, menggunakan **BotFather**, **Cloudflare Workers**, dan
**Cloudflare KV**.

> **Catatan:** Tutorial ini dibuat untuk source code SARAH yang
> menggunakan binding `SARAH_KV` dan secret `BOT_TOKEN` serta
> `ADMIN_ID`. Jangan gunakan konfigurasi ini untuk bot lain tanpa
> menyesuaikan source code-nya.

## 1. Persiapan

Siapkan:

-   Akun Telegram.
-   Akun Cloudflare.
-   Source code Worker SARAH (`.js`).
-   Username Telegram admin untuk kontak top up.
-   Telegram User ID admin.

Bot ini berjalan di Cloudflare Workers. Data pengguna, saldo, konten,
paket, dan pesanan disimpan di Cloudflare KV.

## 2. Membuat bot melalui BotFather

1.  Buka Telegram dan cari akun resmi **@BotFather**.

2.  Buka chat BotFather, lalu kirim:

    ``` text
    /newbot
    ```

3.  Masukkan nama bot. Contoh:

    ``` text
    SARAH PRIVATE
    ```

4.  Masukkan username bot yang diakhiri `bot`. Contoh:

    ``` text
    SARAH_PRIVATE_BOT
    ```

    Jika username sudah dipakai, coba nama lain.

5.  BotFather akan memberikan **HTTP API Token**. Simpan token tersebut
    secara pribadi.

**Penting:** Token bot adalah rahasia. Jangan masukkan token ke README
publik, jangan kirim ke orang lain, dan jangan menaruhnya langsung di
source code.

## 3. Mendapatkan Telegram User ID admin

Bot SARAH menggunakan `ADMIN_ID` untuk menentukan siapa yang memiliki
akses admin. Yang diperlukan adalah angka Telegram User ID, bukan
username.

1.  Di Telegram, cari bot pencari ID seperti `@userinfobot`.
2.  Tekan Start.
3.  Catat angka pada bagian User ID.
4.  Simpan angka tersebut untuk langkah konfigurasi Cloudflare.

Pastikan ID tersebut adalah ID akun Telegram yang akan menjadi admin
SARAH.

## 4. Membuat Cloudflare Worker

1.  Login ke [Cloudflare Dashboard](https://dash.cloudflare.com/).

2.  Pilih akun Cloudflare.

3.  Buka **Workers & Pages**.

4.  Pilih **Create** atau **Create application**, lalu buat Worker.

5.  Beri nama Worker, misalnya:

    ``` text
    sarah-bot
    ```

6.  Buat/deploy Worker awal sesuai pilihan yang tersedia di dashboard.

7.  Buka Worker `sarah-bot`, lalu pilih **Edit Code**.

Nama Worker boleh berbeda, tetapi URL Worker yang digunakan pada
pengaturan webhook harus mengikuti nama dan subdomain akun Cloudflare
milik sendiri.

## 5. Membuat Cloudflare KV

SARAH membutuhkan KV untuk menyimpan data bot.

1.  Dari Cloudflare Dashboard, buka **Workers & Pages**.

2.  Masuk ke bagian **KV** atau **Storage & Databases → Workers KV**
    (nama menu dapat berubah).

3.  Pilih **Create namespace**.

4.  Beri nama namespace:

    ``` text
    SARAH_DATABASE
    ```

5.  Buat namespace tersebut.

## 6. Menghubungkan KV ke Worker

Namespace yang sudah dibuat harus dihubungkan ke Worker dengan binding
yang tepat.

1.  Buka **Workers & Pages → sarah-bot**.

2.  Masuk ke **Settings**.

3.  Cari bagian **Bindings**.

4.  Tambahkan binding bertipe **KV namespace**.

5.  Isi nilai berikut:

      Kolom           Nilai
      --------------- ------------------
      Variable name   `SARAH_KV`
      KV namespace    `SARAH_DATABASE`

6.  Simpan perubahan.

**Perhatikan:** `SARAH_KV` adalah nama binding yang dibaca oleh source
code. Nama namespace `SARAH_DATABASE` tidak menggantikan nama binding
tersebut.

## 7. Menambahkan Secrets

Worker memerlukan dua secret berikut.

1.  Buka Worker `sarah-bot`.

2.  Masuk ke **Settings → Variables and Secrets**.

3.  Tambahkan secret pertama:

      Kolom           Nilai
      --------------- ----------------------
      Variable name   `BOT_TOKEN`
      Value           Token dari BotFather

4.  Tambahkan secret kedua:

      Kolom           Nilai
      --------------- ------------------------------
      Variable name   `ADMIN_ID`
      Value           Angka Telegram User ID admin

5.  Simpan setiap secret.

Jangan menambahkan token bot sebagai teks biasa di file JavaScript.
Gunakan fitur Secrets agar token tidak terlihat di source code.

## 8. Memasukkan source code SARAH

1.  Buka **Workers & Pages → sarah-bot → Edit Code**.
2.  Hapus kode contoh bawaan jika memang akan diganti seluruhnya.
3.  Buka file JavaScript Worker SARAH yang disediakan.
4.  Salin seluruh isi file.
5.  Tempelkan ke editor Cloudflare.
6.  Pastikan konfigurasi Worker sudah sesuai:
    -   KV binding: `SARAH_KV`
    -   Secret: `BOT_TOKEN`
    -   Secret: `ADMIN_ID`
7.  Klik **Deploy**.

Jangan menempelkan isi file Markdown tutorial ini ke editor Worker. Yang
ditempel ke Worker adalah file JavaScript SARAH.

## 9. Mengatur username kontak admin

Di source code SARAH terdapat pengaturan username kontak admin:

``` javascript
const ADMIN_CONTACT = "urdianax99";
```

Untuk menggantinya:

1.  Buka **Edit Code** pada Worker.
2.  Cari teks `urdianax99`.
3.  Ganti dengan username Telegram admin yang baru, tanpa tanda `@`.

Contoh:

``` javascript
const ADMIN_CONTACT = "usernamebaru";
```

Username ini digunakan sebagai kontak yang ditampilkan kepada pengguna
saat membuat pesanan top up. Ini **bukan** pengganti `ADMIN_ID`.

-   `ADMIN_ID`: angka Telegram User ID yang menentukan hak akses admin.
-   `ADMIN_CONTACT`: username Telegram yang ditampilkan sebagai kontak.

Setelah mengganti kode, klik **Deploy** lagi.

## 10. Mengaktifkan webhook Telegram

Webhook menghubungkan Telegram dengan URL Worker agar pesan yang masuk
diteruskan ke SARAH.

1.  Salin URL Worker dari Cloudflare. Contoh URL Worker:

    ``` text
    https://sarah-bot.legends616616.workers.dev/
    ```

2.  Buka alamat berikut di browser. Ganti `TOKEN_BOT_MILIK_ANDA` dengan
    token dari BotFather dan ganti URL Worker jika URL milik Anda
    berbeda:

    ``` text
    https://api.telegram.org/botTOKEN_BOT_MILIK_ANDA/setWebhook?url=https://sarah-bot.legends616616.workers.dev/
    ```

3.  Jika berhasil, Telegram akan memberikan respons mirip seperti ini:

    ``` json
    {
      "ok": true,
      "result": true,
      "description": "Webhook was set"
    }
    ```

Jangan membagikan URL yang berisi token bot. Jika token pernah terlanjur
dipublikasikan, buat token baru melalui BotFather dan perbarui secret
`BOT_TOKEN` di Cloudflare.

### Memeriksa webhook

Untuk memeriksa status webhook, buka:

``` text
https://api.telegram.org/botTOKEN_BOT_MILIK_ANDA/getWebhookInfo
```

Periksa apakah alamat URL yang tercantum sudah mengarah ke Worker SARAH
milik Anda. URL pemeriksaan ini juga mengandung token, jadi jangan
membagikannya.

## 11. Menguji bot

1.  Buka username bot yang dibuat melalui BotFather.

2.  Tekan **Start** atau kirim:

    ``` text
    /start
    ```

3.  Pengguna baru akan melihat pesan sambutan dan tombol **🚀 MULAI
    SEKARANG**.

4.  Tekan tombol tersebut untuk menampilkan menu utama.

5.  Kirim `/menu` untuk membuka menu utama kapan saja.

6.  Coba fitur yang tersedia sesuai menu.

Admin juga dapat menguji menu admin menggunakan akun yang Telegram User
ID-nya sama dengan nilai `ADMIN_ID`.

## 12. Fitur yang tersedia

Fitur pada source code SARAH yang dibahas dalam tutorial ini meliputi:

### Menu pengguna

-   Galeri video.
-   Galeri foto.
-   Paket akses mingguan dan bulanan.
-   Saldo poin.
-   Top up poin.
-   Konten saya.
-   Riwayat order.
-   Tombol START / MENU.

### Menu admin

-   Tambah video.
-   Tambah foto.
-   Atur harga konten dan paket.
-   Atur paket top up.
-   Lihat order yang menunggu.
-   Tambah poin pengguna.
-   Cek saldo pengguna.
-   Edit judul konten.
-   Hapus konten.

### Harga bawaan

Harga awal pada source code:

  Pengaturan         Nilai awal
  ---------------- ------------
  Foto                   3 poin
  Video                  5 poin
  Paket mingguan        50 poin
  Paket bulanan        150 poin

### Paket top up bawaan

      Nominal   Poin
  ----------- ------
      Rp5.000     10
     Rp10.000     20
     Rp20.000     45
     Rp50.000    120
    Rp100.000    250

Nilai tersebut adalah nilai bawaan source code. Admin dapat mengubah
harga melalui menu pengaturan yang tersedia di bot.

## 13. Alur top up poin

1.  Pengguna membuka menu **🛒 Top Up Poin**.
2.  Pengguna memilih nominal top up.
3.  Bot membuat order dan menampilkan instruksi untuk menghubungi admin.
4.  Pengguna mengirim bukti pembayaran kepada admin.
5.  Admin membuka daftar **📋 Order Menunggu**.
6.  Admin memilih **ACC** untuk menyetujui atau **TOLAK** untuk menolak.
7.  Jika disetujui, poin akan ditambahkan sesuai paket order.

**Catatan:** Alur ini menggunakan persetujuan manual admin. Ini bukan
pembayaran otomatis melalui payment gateway.

## 14. Mengganti token bot jika bocor

Jika token bot terpublikasi atau diketahui orang lain:

1.  Buka chat resmi `@BotFather`.
2.  Gunakan perintah `/revoke` dan pilih bot SARAH, atau ikuti instruksi
    BotFather untuk mencabut token.
3.  Dapatkan token baru.
4.  Buka Cloudflare Worker SARAH.
5.  Masuk ke **Settings → Variables and Secrets**.
6.  Perbarui secret `BOT_TOKEN` dengan token baru.
7.  Deploy ulang bila diperlukan, lalu periksa webhook.

Jangan menaruh token baru di README atau repositori publik.

## 15. Mengatasi masalah umum

### Bot tidak merespons

-   Pastikan Worker sudah di-deploy.
-   Pastikan secret `BOT_TOKEN` benar.
-   Pastikan `ADMIN_ID` sudah diisi dengan angka Telegram User ID.
-   Pastikan KV binding bernama `SARAH_KV`.
-   Periksa webhook menggunakan `getWebhookInfo`.
-   Periksa log Worker di Cloudflare untuk melihat error.

### Muncul error terkait KV

Pastikan namespace KV sudah dibuat dan dihubungkan ke Worker dengan
variable name yang tepat, yaitu `SARAH_KV`.

### Menu admin tidak muncul

Periksa nilai `ADMIN_ID`. Nilainya harus berupa angka Telegram User ID
akun admin, bukan username Telegram dan bukan nama bot.

### Pesan top up menampilkan username yang salah

Cari baris `ADMIN_CONTACT` di source code, ubah username tanpa tanda
`@`, lalu deploy ulang.

### Webhook gagal dipasang

-   Pastikan token benar.
-   Pastikan URL Worker benar dan dapat diakses.
-   Jangan salah mengetik subdomain Cloudflare.
-   Pastikan URL webhook memakai HTTPS.

### Perubahan kode tidak terlihat

Pastikan sudah menekan **Deploy** setelah mengedit source code. Kemudian
kirim `/start` atau `/menu` lagi di Telegram.

## 16. Keamanan dan catatan penggunaan

-   Jangan pernah mengunggah token bot ke GitHub.
-   Jangan memasukkan token bot ke file README.
-   Simpan `BOT_TOKEN` sebagai Cloudflare Secret.
-   Batasi akses akun Cloudflare hanya kepada orang tepercaya.
-   Simpan salinan source code di tempat pribadi.
-   Uji fitur penting setelah melakukan perubahan.
-   Fitur blur pada preview bergantung pada dukungan Cloudflare Image
    Transformations dan konfigurasi akun. Uji hasilnya sebelum
    digunakan.
-   Persetujuan top up masih dilakukan manual oleh admin.
-   Menghapus konten dari bot tidak otomatis menghapus file yang sudah
    pernah dikirim kepada pengguna.

## 17. Checklist akhir

-   [ ] Bot sudah dibuat melalui BotFather.
-   [ ] Token bot sudah disimpan sebagai secret `BOT_TOKEN`.
-   [ ] Telegram User ID admin sudah disimpan sebagai secret `ADMIN_ID`.
-   [ ] Worker `sarah-bot` sudah dibuat.
-   [ ] KV namespace `SARAH_DATABASE` sudah dibuat.
-   [ ] KV binding `SARAH_KV` sudah terhubung.
-   [ ] Source code JavaScript SARAH sudah ditempel dan di-deploy.
-   [ ] Username `ADMIN_CONTACT` sudah benar.
-   [ ] Webhook sudah aktif.
-   [ ] `/start` dan `/menu` sudah diuji.
-   [ ] Menu admin sudah diuji menggunakan akun admin.

------------------------------------------------------------------------

**Selesai.** Bot Telegram SARAH sudah terhubung ke Cloudflare Worker dan
siap diuji. Simpan tutorial ini sebagai `README.md` di repositori GitHub
Anda.

**Peringatan untuk repositori publik:** Unggah file tutorial dan source
code yang sudah dipastikan tidak mengandung token, password, atau data
rahasia. Token bot harus tetap disimpan di Cloudflare Secrets.
