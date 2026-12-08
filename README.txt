SMM STORE (SERVERLESS) - DEPLOY KE VERCEL ATAU NETLIFY
======================================================

STRUKTUR
- public/index.html            : halaman toko utama (pembeli)
- public/admin.html            : halaman admin tersembunyi (pricelist, hide category/service, branding & pesanan)
- lib/core.js                  : logika backend (checkout, QRIS, pricelist & visibilitas Redis, admin, WhatsApp)
- api/proxy.js                 : adaptor Vercel     -> /api/proxy
- netlify/functions/proxy.js   : adaptor Netlify    -> /api/proxy (lewat netlify.toml)
- vercel.json, netlify.toml    : konfigurasi

FITUR BARU
1. Sembunyikan / Nonaktifkan Category & Layanan di admin.html:
   - Tab "Sembunyikan Category": sembunyikan seluruh kategori dalam 1 klik.
   - Tab "Pricelist & Layanan": tombol Tampil / Sembunyi per layanan + filter aktif/disembunyikan.
   - Layanan/kategori yang disembunyikan otomatis hilang dari dropdown pembeli dan tidak bisa di-checkout.
2. Teks & Branding Halaman Utama (index.html):
   - Tampilan all-sosmed (Instagram, TikTok, YouTube, WhatsApp), bagian Cara Order, footer, dan tombol CS WhatsApp.
   - Judul, subjudul, dan nomor WA CS juga dapat diubah langsung lewat tab "Teks & Branding" di admin.html.
