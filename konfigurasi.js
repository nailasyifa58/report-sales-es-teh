// Alamat & kunci proyek Supabase tempat data kasir disimpan.
// Ambil dari dashboard Supabase: Project Settings > Data API (Project URL) dan API Keys (kunci "publishable" / "anon").
// Kunci publishable memang aman dilihat orang: semua data dilindungi PIN lewat fungsi di supabase.sql.
// JANGAN pernah menaruh kunci "secret" / "service_role" di sini.
//
// Sudah diisi dengan proyek Supabase yang juga dipakai aplikasi Jurnal Quran.
// Data kasir disimpan terpisah (skema "kasir"), jadi tidak bercampur dengan jurnal.
// Kalau ingin proyek tersendiri, ganti kedua nilai di bawah dengan milik proyek baru.
const AWAN = { url: 'https://tmguirmbyqxwpgxqgrrv.supabase.co', key: 'sb_publishable_9bUlDEnv-0aXqcHcFt9X7A_dHtwrWL9' };
