# FlowBPMN Studio: panduan pemilik

## Fitur
Editor BPMN 2.0, validasi, simulasi token (Start, Task, End, Gateway XOR, loop, event pesan/timer dilewati),
AI Generator (Gemini), simpan lokal, login Google, sinkron cloud (Supabase), impor/ekspor BPMN XML dan SVG.

## Pengaturan di Vercel (Settings -> Environment Variables)
- GEMINI_API_KEY (Secret): kunci Gemini dari aistudio.google.com.
- AI_ACCESS_CODE (Secret): kode akses AI buatan sendiri.
- GEMINI_MODEL (opsional): model Gemini. Bawaan gemini-3.5-flash-lite, dengan cadangan otomatis.
- AI_RATE_LIMIT_PER_HOUR (opsional): batas permintaan AI per jam per alamat. Bawaan 15.
- NEXT_PUBLIC_SUPABASE_URL (Config): https://KODE.supabase.co, tanpa garis miring di akhir.
- NEXT_PUBLIC_SUPABASE_ANON_KEY (Config): kunci publishable/anon Supabase.
Setelah mengubah variabel apa pun: Redeploy.

## Pemeliharaan
- Supabase gratis dijeda setelah sekitar 1 minggu tanpa aktivitas. Pulihkan dari dashboard Supabase. Data lokal aman.
- Tidak ada cadangan otomatis di paket gratis. Ekspor XML untuk diagram penting.
- Ganti kode akses AI: ubah AI_ACCESS_CODE, lalu Redeploy.
- Pesan "Model AI tidak ditemukan": isi GEMINI_MODEL dengan model yang tersedia di akun AI Studio, lalu Redeploy.
- Jangan pernah memakai kunci secret/service_role Supabase di aplikasi ini.
- Jangan hubungkan kartu pembayaran ke proyek Google Gemini jika ingin tetap gratis.

## Batasan yang diketahui
- Simulasi mendukung banyak token: Parallel Gateway (pecah/gabung), pecahan implisit dari Task, dan pesan antar-Pool. Cabang paralel dianimasikan bergantian, bukan serentak.
- Pilih Start Event awal di tab Simulasi. Pool lain hanya berjalan jika dipicu pesan (message start) atau menunggu pesan.
- Belum ada: Inclusive Gateway, sub-proses, boundary event, timer sungguhan. Menunggu pesan dari pihak luar meminta konfirmasi Anda.
- Event perantara dilewati otomatis dengan keterangan di log.
- AI hanya memakai Start, Task, Gateway XOR, End. Mutu hasil bergantung pada deskripsi.
- Paket gratis Gemini: isi deskripsi dapat dipakai Google untuk meningkatkan produknya. Jangan kirim data rahasia.
- Konflik sinkron: versi cloud disimpan sebagai salinan "(konflik)". Periksa lalu hapus yang tidak perlu.

## Memperbarui aplikasi
Unggah folder/berkas yang berubah ke GitHub (Add file -> Upload files, seret folder utuh). Vercel membangun ulang otomatis.

## Masalah umum
- Login Google kembali ke alamat lain / "No API key found": pakai SATU alamat tetap (mis. https://flowbpmn-studio.vercel.app), bukan alamat deployment berkode acak. Isi alamat itu di Supabase (Site URL dan Redirect URLs), dan di Google (Authorized JavaScript origins). Hapus alamat berkode acak.
- "Gagal sinkron": pastikan supabase/schema.sql sudah dijalankan penuh, termasuk dua baris grant di bagian bawah.
- Proyek lokal tersimpan per alamat. Proyek di alamat berbeda tidak saling terlihat. Pindahkan lewat Ekspor XML lalu Impor.

