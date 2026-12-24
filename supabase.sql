-- =====================================================================
--  Aplikasi Kasir & Laporan Es Teh — basis data Supabase
--  Jalankan sekali: Supabase > SQL Editor > New query > tempel SEMUA isi file ini > Run.
--  Aman dijalankan ulang (misalnya setelah ada pembaruan aplikasi).
--
--  Keamanan:
--  * Semua tabel ada di skema "kasir" yang TIDAK dibuka ke internet (Data API hanya membuka "public").
--  * Browser hanya bisa memanggil fungsi public.kasir_*; setiap fungsi memeriksa sesi login (PIN).
--  * PIN disimpan sebagai hash bcrypt, token sesi disimpan sebagai hash SHA-256.
--  * Nama tabel/fungsi berawalan "kasir", jadi aman dipasang di proyek yang sama dengan aplikasi lain.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists kasir;
revoke all on schema kasir from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on schema kasir from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on schema kasir from authenticated'; end if;
end $$;

-- ---------------------------------------------------------------- tabel
create table if not exists kasir.settings (
  key text primary key,
  value text not null
);

create table if not exists kasir.users (
  id bigint generated always as identity primary key,
  name text not null,
  role text not null check (role in ('owner', 'kasir')),
  pin_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists kasir.sessions (
  token_hash text primary key,
  user_id bigint not null references kasir.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user on kasir.sessions (user_id);

create table if not exists kasir.login_fail (
  user_id bigint primary key references kasir.users (id) on delete cascade,
  fails int not null default 0,
  locked_until timestamptz
);

create table if not exists kasir.products (
  id bigint generated always as identity primary key,
  name text not null,
  category text not null default 'Es Teh',
  price int not null check (price >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists kasir.transactions (
  id bigint generated always as identity primary key,
  code text not null unique,
  client_id uuid unique,                       -- dari HP kasir, mencegah transaksi ganda saat dikirim ulang (offline)
  user_id bigint not null references kasir.users (id),
  created_at timestamptz not null,             -- waktu transaksi terjadi
  synced_at timestamptz not null default now(),-- waktu masuk ke server
  local_date date not null,
  local_time time not null,
  total int not null,
  item_count int not null,
  payment_method text not null check (payment_method in ('tunai', 'qris', 'transfer')),
  cash_received int,
  note text,
  status text not null default 'paid' check (status in ('paid', 'void')),
  void_reason text,
  voided_by bigint references kasir.users (id),
  voided_at timestamptz,
  closing_id bigint
);
create index if not exists trx_date on kasir.transactions (local_date);
create index if not exists trx_open on kasir.transactions (user_id, closing_id);

create table if not exists kasir.items (
  id bigint generated always as identity primary key,
  transaction_id bigint not null references kasir.transactions (id),
  product_id bigint references kasir.products (id),
  product_name text not null,
  category text not null,
  price int not null,
  qty int not null,
  subtotal int not null
);
create index if not exists items_trx on kasir.items (transaction_id);

create table if not exists kasir.closings (
  id bigint generated always as identity primary key,
  user_id bigint not null references kasir.users (id),
  created_at timestamptz not null default now(),
  local_date date not null,
  local_time time not null,
  trx_count int not null,
  total_sales int not null,
  cash_sales int not null,
  expense_cash int not null default 0,
  expense_count int not null default 0,
  expected_cash int not null,
  actual_cash int not null,
  difference int not null,
  note text
);
create index if not exists closings_date on kasir.closings (local_date);

create table if not exists kasir.expenses (
  id bigint generated always as identity primary key,
  user_id bigint not null references kasir.users (id),
  created_at timestamptz not null default now(),
  local_date date not null,
  local_time time not null,
  category text not null,
  description text,
  amount int not null check (amount > 0),
  source text not null check (source in ('laci', 'pemilik')),
  status text not null default 'active' check (status in ('active', 'deleted')),
  deleted_by bigint references kasir.users (id),
  deleted_at timestamptz,
  closing_id bigint
);
create index if not exists exp_date on kasir.expenses (local_date);
create index if not exists exp_open on kasir.expenses (user_id, closing_id);

-- ---------- HPP (harga pokok penjualan)
-- bahan baku dengan harga beli per kemasan, mis. gula Rp18.000 untuk 1000 gram
create table if not exists kasir.ingredients (
  id bigint generated always as identity primary key,
  name text not null,
  unit text not null check (unit in ('gram', 'ml', 'pcs')),
  pack_price int not null check (pack_price >= 0),
  pack_qty numeric(14, 3) not null check (pack_qty > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- takaran bahan per 1 menu
create table if not exists kasir.recipes (
  product_id bigint not null references kasir.products (id) on delete cascade,
  ingredient_id bigint not null references kasir.ingredients (id),
  qty numeric(14, 3) not null check (qty > 0),
  primary key (product_id, ingredient_id)
);
alter table kasir.products add column if not exists hpp_manual int check (hpp_manual >= 0); -- HPP diketik langsung (tanpa resep)
alter table kasir.items add column if not exists cost int; -- HPP per item saat terjual (null = belum diketahui)

-- jenis catatan kas: bahan/operasional/aset/prive = uang keluar, modal/pendapatan_lain = uang masuk
alter table kasir.expenses add column if not exists kind text;
create or replace function kasir.guess_kind(p_category text) returns text
language sql immutable set search_path = '' as $$
  select case
    when lower(p_category) ~ '(bahan|es batu|cup|sedotan|plastik|gula|teh|sirup|susu|boba|jelly|topping|kemasan)' then 'bahan'
    when lower(p_category) ~ '(peralatan|alat|blender|freezer|kulkas|gerobak|etalase)' then 'aset'
    when lower(p_category) ~ '(pribadi|prive)' then 'prive'
    else 'operasional' end
$$;
update kasir.expenses set kind = kasir.guess_kind(category) where kind is null;
alter table kasir.expenses alter column kind set default 'operasional';
alter table kasir.expenses alter column kind set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_kind_check' and conrelid = 'kasir.expenses'::regclass) then
    alter table kasir.expenses add constraint expenses_kind_check
      check (kind in ('bahan', 'operasional', 'aset', 'prive', 'modal', 'pendapatan_lain'));
  end if;
end $$;

-- Lapisan pengaman tambahan: RLS aktif tanpa policy = tertutup untuk semua peran selain pemilik tabel.
alter table kasir.settings enable row level security;
alter table kasir.users enable row level security;
alter table kasir.sessions enable row level security;
alter table kasir.login_fail enable row level security;
alter table kasir.products enable row level security;
alter table kasir.transactions enable row level security;
alter table kasir.items enable row level security;
alter table kasir.closings enable row level security;
alter table kasir.expenses enable row level security;
alter table kasir.ingredients enable row level security;
alter table kasir.recipes enable row level security;

-- ---------------------------------------------------------------- fungsi bantu (internal, tidak bisa dipanggil dari browser)
create or replace function kasir.tz() returns text
language sql stable set search_path = '' as $$
  select coalesce((select value from kasir.settings where key = 'timezone'), 'Asia/Jakarta')
$$;

-- jam server; pengaturan kasir.test_now hanya dipakai saat pengujian otomatis
-- (tidak bisa diubah dari browser karena Data API tidak mengizinkan perintah SET)
create or replace function kasir.now() returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('kasir.test_now', true), '')::timestamptz, now())
$$;

-- waktu lokal toko (tanggal + jam)
create or replace function kasir.local_ts(p_ts timestamptz default null) returns timestamp
language sql stable set search_path = '' as $$
  select date_trunc('second', coalesce(p_ts, kasir.now()) at time zone kasir.tz())
$$;

create or replace function kasir.today() returns date
language sql stable set search_path = '' as $$ select kasir.local_ts()::date $$;

create or replace function kasir.setting(p_key text, p_default text) returns text
language sql stable set search_path = '' as $$
  select coalesce((select value from kasir.settings where key = p_key), p_default)
$$;

create or replace function kasir.clean(p text, p_max int) returns text
language sql immutable set search_path = '' as $$ select nullif(left(btrim(coalesce(p, '')), p_max), '') $$;

create or replace function kasir.valid_pin(p text) returns boolean
language sql immutable set search_path = '' as $$ select coalesce(p ~ '^[0-9]{4,6}$', false) $$;

create or replace function kasir.hash_token(p text) returns text
language sql immutable set search_path = '' as $$ select encode(extensions.digest(p, 'sha256'), 'hex') $$;

create or replace function kasir.new_session(p_user_id bigint) returns text
language plpgsql set search_path = '' as $$
declare v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from kasir.sessions where created_at < now() - interval '30 days';
  insert into kasir.sessions (token_hash, user_id) values (kasir.hash_token(v_token), p_user_id);
  return v_token;
end $$;

-- pengguna dari token sesi; gagal => error dengan hint 'login'
create or replace function kasir.auth(p_token text) returns kasir.users
language plpgsql stable set search_path = '' as $$
declare v_user kasir.users;
begin
  select u.* into v_user
    from kasir.sessions s join kasir.users u on u.id = s.user_id
   where s.token_hash = kasir.hash_token(coalesce(p_token, ''))
     and s.created_at > now() - interval '30 days'
     and u.active;
  if not found then
    raise exception 'Silakan masuk terlebih dahulu' using hint = 'login';
  end if;
  return v_user;
end $$;

create or replace function kasir.owner(p_token text) returns kasir.users
language plpgsql stable set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token);
begin
  if v_user.role <> 'owner' then raise exception 'Hanya pemilik yang boleh mengakses'; end if;
  return v_user;
end $$;

create or replace function kasir.user_json(u kasir.users) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'name', u.name, 'role', u.role)
$$;

drop function if exists kasir.trx_json(bigint);
-- p_cost: sertakan HPP per item (hanya untuk pemilik)
create or replace function kasir.trx_json(p_id bigint, p_cost boolean default false) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'code', t.code, 'created_at', t.created_at,
    'local_date', to_char(t.local_date, 'YYYY-MM-DD'), 'local_time', to_char(t.local_time, 'HH24:MI:SS'),
    'total', t.total, 'item_count', t.item_count, 'payment_method', t.payment_method,
    'cash_received', t.cash_received, 'note', t.note, 'status', t.status, 'void_reason', t.void_reason,
    'voided_at', t.voided_at, 'closing_id', t.closing_id, 'user_id', t.user_id,
    'kasir', u.name, 'voided_by_name', vu.name,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.product_name, 'price', i.price, 'qty', i.qty, 'subtotal', i.subtotal)
                                || case when p_cost then jsonb_build_object('cost', i.cost) else '{}'::jsonb end order by i.id)
                         from kasir.items i where i.transaction_id = t.id), '[]'::jsonb))
  from kasir.transactions t
  join kasir.users u on u.id = t.user_id
  left join kasir.users vu on vu.id = t.voided_by
  where t.id = p_id
$$;

-- HPP 1 menu: dari resep bila ada, kalau tidak dari HPP yang diketik langsung (null = belum diisi)
create or replace function kasir.product_hpp(p_id bigint) returns int
language sql stable set search_path = '' as $$
  select case
    when exists (select 1 from kasir.recipes where product_id = p_id) then
      (select round(sum(g.pack_price::numeric / g.pack_qty * r.qty))::int
         from kasir.recipes r join kasir.ingredients g on g.id = r.ingredient_id where r.product_id = p_id)
    else (select hpp_manual from kasir.products where id = p_id) end
$$;

create or replace function kasir.expense_json(p_id bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'created_at', e.created_at, 'local_date', to_char(e.local_date, 'YYYY-MM-DD'),
    'local_time', to_char(e.local_time, 'HH24:MI:SS'), 'category', e.category, 'description', e.description,
    'amount', e.amount, 'source', e.source, 'kind', e.kind, 'status', e.status, 'deleted_at', e.deleted_at,
    'closing_id', e.closing_id, 'user_id', e.user_id, 'user_name', u.name, 'deleted_by_name', du.name)
  from kasir.expenses e
  join kasir.users u on u.id = e.user_id
  left join kasir.users du on du.id = e.deleted_by
  where e.id = p_id
$$;

create or replace function kasir.closing_json(c kasir.closings) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(c) || jsonb_build_object(
    'local_date', to_char(c.local_date, 'YYYY-MM-DD'), 'local_time', to_char(c.local_time, 'HH24:MI:SS'),
    'kasir', (select name from kasir.users where id = c.user_id))
$$;

-- ringkasan shift kasir yang belum ditutup
create or replace function kasir.open_shift(p_user_id bigint) returns jsonb
language sql stable set search_path = '' as $$
  with s as (
    select count(*) as trx_count, coalesce(sum(total), 0) as total_sales,
           coalesce(sum(total) filter (where payment_method = 'tunai'), 0) as cash_sales,
           coalesce(sum(total) filter (where payment_method = 'qris'), 0) as qris,
           coalesce(sum(total) filter (where payment_method = 'transfer'), 0) as transfer,
           coalesce(sum(item_count), 0) as cups,
           min(local_date + local_time) as first_at
      from kasir.transactions where user_id = p_user_id and status = 'paid' and closing_id is null),
  e as (
    select count(*) as expense_count, coalesce(sum(amount), 0) as expense_cash
      from kasir.expenses where user_id = p_user_id and status = 'active' and source = 'laci' and closing_id is null
       and kind not in ('modal', 'pendapatan_lain'))
  select jsonb_build_object('trx_count', s.trx_count, 'total_sales', s.total_sales, 'cash_sales', s.cash_sales,
    'qris', s.qris, 'transfer', s.transfer, 'cups', s.cups, 'first_at', s.first_at,
    'expense_count', e.expense_count, 'expense_cash', e.expense_cash,
    'cash', s.cash_sales - e.expense_cash) -- tunai yang seharusnya ada di laci
  from s, e
$$;

-- Laba bersih = penjualan − HPP − biaya operasional + pendapatan lain.
-- Belanja bahan tidak dikurangkan lagi (sudah lewat HPP); beli peralatan & ambil uang pribadi bukan biaya.
create or replace function kasir.sum_range(p_from date, p_to date) returns jsonb
language sql stable set search_path = '' as $$
  with s as (select count(*) as trx_count, coalesce(sum(total), 0) as total, coalesce(sum(item_count), 0) as cups
               from kasir.transactions where status = 'paid' and local_date between p_from and p_to),
       h as (select coalesce(sum(i.cost::bigint * i.qty), 0) as hpp, coalesce(sum(i.qty) filter (where i.cost is null), 0) as hpp_missing
               from kasir.items i join kasir.transactions t on t.id = i.transaction_id
              where t.status = 'paid' and t.local_date between p_from and p_to),
       e as (select count(*) filter (where kind not in ('modal', 'pendapatan_lain')) as expense_count,
                    coalesce(sum(amount) filter (where kind not in ('modal', 'pendapatan_lain')), 0) as expense,
                    coalesce(sum(amount) filter (where kind = 'operasional'), 0) as opex,
                    coalesce(sum(amount) filter (where kind = 'pendapatan_lain'), 0) as other_income
               from kasir.expenses where status = 'active' and local_date between p_from and p_to)
  select jsonb_build_object('from', to_char(p_from, 'YYYY-MM-DD'), 'to', to_char(p_to, 'YYYY-MM-DD'),
    'trx_count', s.trx_count, 'total', s.total, 'cups', s.cups,
    'hpp', h.hpp, 'hpp_missing', h.hpp_missing, 'gross', s.total - h.hpp,
    'opex', e.opex, 'other_income', e.other_income, 'cost', h.hpp + e.opex,
    'expense_count', e.expense_count, 'expense', e.expense,
    'profit', s.total - h.hpp - e.opex + e.other_income)
  from s, h, e
$$;

-- deret per hari ('day') atau per bulan ('month'), termasuk periode tanpa penjualan
create or replace function kasir.series(p_from date, p_to date, p_group text) returns jsonb
language sql stable set search_path = '' as $$
  with keys as (
    select k::date as k from generate_series(
      case when p_group = 'month' then date_trunc('month', p_from) else p_from end,
      case when p_group = 'month' then date_trunc('month', p_to) else p_to end,
      case when p_group = 'month' then interval '1 month' else interval '1 day' end) k),
  s as (select case when p_group = 'month' then date_trunc('month', local_date)::date else local_date end as k,
               count(*) as trx_count, sum(total) as total, sum(item_count) as cups
          from kasir.transactions where status = 'paid' and local_date between p_from and p_to group by 1),
  h as (select case when p_group = 'month' then date_trunc('month', t.local_date)::date else t.local_date end as k,
               sum(i.cost::bigint * i.qty) as hpp
          from kasir.items i join kasir.transactions t on t.id = i.transaction_id
         where t.status = 'paid' and t.local_date between p_from and p_to group by 1),
  e as (select case when p_group = 'month' then date_trunc('month', local_date)::date else local_date end as k,
               sum(amount) filter (where kind not in ('modal', 'pendapatan_lain')) as expense,
               sum(amount) filter (where kind = 'operasional') as opex,
               sum(amount) filter (where kind = 'pendapatan_lain') as other_income
          from kasir.expenses where status = 'active' and local_date between p_from and p_to group by 1)
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', to_char(keys.k, case when p_group = 'month' then 'YYYY-MM' else 'YYYY-MM-DD' end),
      'trx_count', coalesce(s.trx_count, 0), 'total', coalesce(s.total, 0), 'cups', coalesce(s.cups, 0),
      'hpp', coalesce(h.hpp, 0), 'opex', coalesce(e.opex, 0), 'other_income', coalesce(e.other_income, 0),
      'cost', coalesce(h.hpp, 0) + coalesce(e.opex, 0), 'expense', coalesce(e.expense, 0),
      'profit', coalesce(s.total, 0) - coalesce(h.hpp, 0) - coalesce(e.opex, 0) + coalesce(e.other_income, 0)) order by keys.k), '[]'::jsonb)
  from keys left join s on s.k = keys.k left join h on h.k = keys.k left join e on e.k = keys.k
$$;

-- ---------------------------------------------------------------- API untuk browser
-- Semua fungsi di bawah: SECURITY DEFINER (berjalan sebagai pemilik tabel), search_path kosong.

create or replace function public.kasir_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'needsSetup', not exists (select 1 from kasir.users),
    'shopName', kasir.setting('shop_name', 'Es Teh'),
    'today', to_char(kasir.today(), 'YYYY-MM-DD'),
    'timezone', kasir.tz())
$$;

-- p_code: kode pemasangan yang tampil di SQL Editor setelah file ini dijalankan,
-- supaya orang lain yang kebetulan membuka situs tidak bisa mendaftar sebagai pemilik lebih dulu.
drop function if exists public.kasir_setup(text, text, text, boolean);
create or replace function public.kasir_setup(p_code text, p_shop_name text, p_name text, p_pin text, p_sample_menu boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user kasir.users; v_name text := kasir.clean(p_name, 40);
begin
  perform pg_advisory_xact_lock(424242);
  if exists (select 1 from kasir.users) then raise exception 'Aplikasi sudah disiapkan'; end if;
  if upper(btrim(coalesce(p_code, ''))) <> kasir.setting('setup_code', '-') then
    raise exception 'Kode pemasangan salah. Lihat hasil terakhir saat menjalankan supabase.sql di SQL Editor';
  end if;
  if v_name is null then raise exception 'Nama wajib diisi'; end if;
  if not kasir.valid_pin(p_pin) then raise exception 'PIN harus 4–6 angka'; end if;
  insert into kasir.settings (key, value) values ('shop_name', coalesce(kasir.clean(p_shop_name, 60), 'Es Teh'))
    on conflict (key) do update set value = excluded.value;
  insert into kasir.users (name, role, pin_hash) values (v_name, 'owner', extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
    returning * into v_user;
  if p_sample_menu then
    insert into kasir.products (name, category, price) values
      ('Es Teh Original', 'Es Teh', 3000), ('Es Teh Manis Jumbo', 'Es Teh', 5000),
      ('Es Teh Lemon', 'Es Teh Rasa', 6000), ('Es Teh Leci', 'Es Teh Rasa', 7000),
      ('Es Teh Markisa', 'Es Teh Rasa', 7000), ('Es Teh Apel', 'Es Teh Rasa', 7000),
      ('Thai Tea', 'Milk Tea', 8000), ('Green Tea Milk', 'Milk Tea', 9000),
      ('Teh Susu Jumbo', 'Milk Tea', 10000), ('Topping Boba', 'Topping', 3000),
      ('Topping Jelly', 'Topping', 2000);
  end if;
  delete from kasir.settings where key = 'setup_code';
  return jsonb_build_object('token', kasir.new_session(v_user.id), 'user', kasir.user_json(v_user));
end $$;

create or replace function public.kasir_login_users() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role) order by role desc, name), '[]'::jsonb)
    from kasir.users where active
$$;

-- Tidak memakai RAISE untuk PIN salah, agar hitungan percobaan gagal tetap tersimpan.
create or replace function public.kasir_login(p_user_id bigint, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user kasir.users; v_fail kasir.login_fail; v_wait int;
begin
  select * into v_user from kasir.users where id = p_user_id and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'Pengguna tidak ditemukan'); end if;
  select * into v_fail from kasir.login_fail where user_id = v_user.id for update;
  if found and v_fail.locked_until > now() then
    v_wait := ceil(extract(epoch from v_fail.locked_until - now()));
    return jsonb_build_object('ok', false, 'error', case when v_wait > 120
      then format('Terlalu banyak PIN salah. Coba lagi dalam %s menit', ceil(v_wait / 60.0))
      else format('Terlalu banyak PIN salah. Coba lagi dalam %s detik', v_wait) end);
  end if;
  if v_user.pin_hash <> extensions.crypt(coalesce(p_pin, ''), v_user.pin_hash) then
    -- setiap 5 kali salah berturut-turut: dikunci 1, 2, 4, 8 ... menit (maks. 24 jam)
    insert into kasir.login_fail (user_id, fails) values (v_user.id, 1)
      on conflict (user_id) do update set fails = kasir.login_fail.fails + 1
      returning * into v_fail;
    if v_fail.fails % 5 = 0 then
      update kasir.login_fail
         set locked_until = now() + least(interval '1 minute' * power(2, v_fail.fails / 5 - 1), interval '24 hours')
       where user_id = v_user.id;
    end if;
    return jsonb_build_object('ok', false, 'error', 'PIN salah');
  end if;
  delete from kasir.login_fail where user_id = v_user.id;
  return jsonb_build_object('ok', true, 'token', kasir.new_session(v_user.id), 'user', kasir.user_json(v_user));
end $$;

create or replace function public.kasir_logout(p_token text) returns jsonb
language sql security definer set search_path = '' as $$
  delete from kasir.sessions where token_hash = kasir.hash_token(coalesce(p_token, ''));
  select jsonb_build_object('ok', true)
$$;

create or replace function public.kasir_me(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token);
begin
  return jsonb_build_object('user', kasir.user_json(v_user), 'shopName', kasir.setting('shop_name', 'Es Teh'),
    'today', to_char(kasir.today(), 'YYYY-MM-DD'), 'timezone', kasir.tz());
end $$;

create or replace function public.kasir_save_settings(p_token text, p_shop_name text, p_timezone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_shop text := kasir.clean(p_shop_name, 60);
begin
  perform kasir.owner(p_token);
  if v_shop is null then raise exception 'Nama usaha wajib diisi'; end if;
  if p_timezone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Zona waktu tidak dikenal';
  end if;
  insert into kasir.settings (key, value) values ('shop_name', v_shop) on conflict (key) do update set value = excluded.value;
  if p_timezone is not null then
    insert into kasir.settings (key, value) values ('timezone', p_timezone) on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('shopName', v_shop, 'timezone', kasir.tz());
end $$;

create or replace function public.kasir_change_pin(p_token text, p_old_pin text, p_new_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token);
begin
  if v_user.pin_hash <> extensions.crypt(coalesce(p_old_pin, ''), v_user.pin_hash) then raise exception 'PIN lama salah'; end if;
  if not kasir.valid_pin(p_new_pin) then raise exception 'PIN baru harus 4–6 angka'; end if;
  update kasir.users set pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8)) where id = v_user.id;
  -- keluarkan perangkat lain yang masih masuk dengan PIN lama
  delete from kasir.sessions where user_id = v_user.id and token_hash <> kasir.hash_token(p_token);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- menu
create or replace function public.kasir_products(p_token text, p_all boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_all boolean := coalesce(p_all, false) and v_user.role = 'owner';
begin
  -- HPP hanya terlihat oleh pemilik
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', p.category, 'price', p.price, 'active', p.active)
                     || case when v_user.role = 'owner' then jsonb_build_object('hpp', kasir.product_hpp(p.id), 'hpp_manual', p.hpp_manual,
                          'has_recipe', exists (select 1 from kasir.recipes r where r.product_id = p.id)) else '{}'::jsonb end
                     order by p.category, p.price, p.name)
                     from kasir.products p where v_all or p.active), '[]'::jsonb);
end $$;

drop function if exists public.kasir_save_product(text, bigint, text, text, int, boolean);
create or replace function public.kasir_save_product(p_token text, p_id bigint, p_name text, p_category text, p_price int,
  p_active boolean default true, p_hpp_manual int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text := kasir.clean(p_name, 60); v_cat text := coalesce(kasir.clean(p_category, 40), 'Lainnya'); v_id bigint;
begin
  perform kasir.owner(p_token);
  if v_name is null then raise exception 'Nama menu wajib diisi'; end if;
  if p_price is null or p_price < 0 or p_price > 10000000 then raise exception 'Harga tidak valid'; end if;
  if p_hpp_manual is not null and (p_hpp_manual < 0 or p_hpp_manual > 10000000) then raise exception 'HPP tidak valid'; end if;
  if p_id is null then
    insert into kasir.products (name, category, price, hpp_manual) values (v_name, v_cat, p_price, p_hpp_manual) returning id into v_id;
  else
    update kasir.products set name = v_name, category = v_cat, price = p_price, active = coalesce(p_active, true), hpp_manual = p_hpp_manual
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Menu tidak ditemukan'; end if;
  end if;
  return (select jsonb_build_object('id', id, 'name', name, 'category', category, 'price', price, 'active', active,
                 'hpp', kasir.product_hpp(id), 'hpp_manual', hpp_manual)
            from kasir.products where id = v_id);
end $$;

-- ---------- bahan & HPP (pemilik)
create or replace function public.kasir_hpp_data(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform kasir.owner(p_token);
  return jsonb_build_object(
    'ingredients', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'unit', g.unit,
        'pack_price', g.pack_price, 'pack_qty', g.pack_qty, 'unit_cost', round(g.pack_price::numeric / g.pack_qty, 4), 'active', g.active,
        'used', (select count(*) from kasir.recipes r where r.ingredient_id = g.id)) order by g.active desc, g.name)
      from kasir.ingredients g), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', p.category, 'price', p.price,
        'active', p.active, 'hpp', kasir.product_hpp(p.id), 'hpp_manual', p.hpp_manual,
        'recipe', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', r.ingredient_id, 'qty', r.qty) order by g.name)
                              from kasir.recipes r join kasir.ingredients g on g.id = r.ingredient_id where r.product_id = p.id), '[]'::jsonb))
        order by p.active desc, p.category, p.price, p.name)
      from kasir.products p), '[]'::jsonb),
    -- item terjual yang belum punya HPP, dan yang bisa diisi dengan HPP sekarang
    'missing', (select coalesce(sum(i.qty), 0) from kasir.items i join kasir.transactions t on t.id = i.transaction_id
                 where i.cost is null and t.status = 'paid'),
    'fillable', (select coalesce(sum(i.qty), 0) from kasir.items i join kasir.transactions t on t.id = i.transaction_id
                  where i.cost is null and t.status = 'paid' and kasir.product_hpp(i.product_id) is not null));
end $$;

create or replace function public.kasir_save_ingredient(p_token text, p_id bigint, p_name text, p_unit text,
  p_pack_price int, p_pack_qty numeric, p_active boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text := kasir.clean(p_name, 60); v_id bigint;
begin
  perform kasir.owner(p_token);
  if v_name is null then raise exception 'Nama bahan wajib diisi'; end if;
  if p_unit is null or p_unit not in ('gram', 'ml', 'pcs') then raise exception 'Satuan tidak valid'; end if;
  if p_pack_price is null or p_pack_price < 0 or p_pack_price > 100000000 then raise exception 'Harga beli tidak valid'; end if;
  if p_pack_qty is null or p_pack_qty <= 0 or p_pack_qty > 10000000 then raise exception 'Isi kemasan tidak valid'; end if;
  if p_id is null then
    insert into kasir.ingredients (name, unit, pack_price, pack_qty) values (v_name, p_unit, p_pack_price, p_pack_qty) returning id into v_id;
  else
    update kasir.ingredients set name = v_name, unit = p_unit, pack_price = p_pack_price, pack_qty = p_pack_qty,
           active = coalesce(p_active, true) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Bahan tidak ditemukan'; end if;
  end if;
  return (select jsonb_build_object('id', id, 'name', name, 'unit', unit, 'pack_price', pack_price, 'pack_qty', pack_qty, 'active', active)
            from kasir.ingredients where id = v_id);
end $$;

-- p_items: [{"ingredientId": 1, "qty": 5}, ...]  (kosong = hapus resep)
create or replace function public.kasir_save_recipe(p_token text, p_product_id bigint, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kasir.owner(p_token);
  if not exists (select 1 from kasir.products where id = p_product_id) then raise exception 'Menu tidak ditemukan'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Resep tidak valid'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Terlalu banyak bahan'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where coalesce(e ->> 'ingredientId', '') !~ '^[0-9]{1,18}$'
                 or coalesce(e ->> 'qty', '') !~ '^[0-9]{1,7}(\.[0-9]{1,3})?$'
                 or case when coalesce(e ->> 'qty', '') ~ '^[0-9]{1,7}(\.[0-9]{1,3})?$' then (e ->> 'qty')::numeric <= 0 else true end) then
    raise exception 'Takaran bahan tidak valid';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where not exists (select 1 from kasir.ingredients g where g.id = (e ->> 'ingredientId')::bigint)) then
    raise exception 'Ada bahan yang tidak ditemukan';
  end if;
  delete from kasir.recipes where product_id = p_product_id;
  insert into kasir.recipes (product_id, ingredient_id, qty)
  select p_product_id, (e ->> 'ingredientId')::bigint, sum((e ->> 'qty')::numeric)
    from jsonb_array_elements(p_items) e group by 2;
  return jsonb_build_object('hpp', kasir.product_hpp(p_product_id));
end $$;

-- isi HPP untuk penjualan lama yang belum punya HPP, memakai HPP menu saat ini
create or replace function public.kasir_apply_cost(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n bigint;
begin
  perform kasir.owner(p_token);
  with u as (
    update kasir.items i set cost = kasir.product_hpp(i.product_id)
     where i.cost is null and i.product_id is not null and kasir.product_hpp(i.product_id) is not null
    returning i.qty)
  select coalesce(sum(qty), 0) into v_n from u;
  return jsonb_build_object('updated', v_n);
end $$;

-- ---------- karyawan
create or replace function public.kasir_users(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform kasir.owner(p_token);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role, 'active', active, 'created_at', created_at)
                                     order by role desc, name) from kasir.users), '[]'::jsonb);
end $$;

create or replace function public.kasir_save_user(p_token text, p_id bigint, p_name text, p_role text default 'kasir', p_pin text default null, p_active boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me kasir.users := kasir.owner(p_token); v_user kasir.users; v_name text := kasir.clean(p_name, 40);
begin
  if p_id is null then
    if v_name is null then raise exception 'Nama wajib diisi'; end if;
    if not kasir.valid_pin(p_pin) then raise exception 'PIN harus 4–6 angka'; end if;
    insert into kasir.users (name, role, pin_hash)
      values (v_name, case when p_role = 'owner' then 'owner' else 'kasir' end, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
      returning * into v_user;
  else
    select * into v_user from kasir.users where id = p_id for update;
    if not found then raise exception 'Pengguna tidak ditemukan'; end if;
    if p_id = v_me.id and p_active is false then raise exception 'Tidak bisa menonaktifkan akun sendiri'; end if;
    if nullif(p_pin, '') is not null and not kasir.valid_pin(p_pin) then raise exception 'PIN harus 4–6 angka'; end if;
    update kasir.users set
        name = coalesce(v_name, name),
        active = coalesce(p_active, active),
        pin_hash = case when nullif(p_pin, '') is not null then extensions.crypt(p_pin, extensions.gen_salt('bf', 8)) else pin_hash end
      where id = p_id returning * into v_user;
    if p_active is false or nullif(p_pin, '') is not null then
      delete from kasir.sessions where user_id = p_id and token_hash <> kasir.hash_token(p_token);
      delete from kasir.login_fail where user_id = p_id;
    end if;
  end if;
  return jsonb_build_object('id', v_user.id, 'name', v_user.name, 'role', v_user.role, 'active', v_user.active);
end $$;

-- ---------- transaksi
create or replace function public.kasir_create_transaction(
  p_token text, p_items jsonb, p_payment_method text, p_cash_received int default null,
  p_note text default null, p_client_id uuid default null, p_client_time timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user kasir.users := kasir.auth(p_token);
  v_existing bigint; v_ts timestamptz := kasir.now(); v_local timestamp; v_date date;
  v_total int; v_count int; v_cash int; v_seq int; v_id bigint;
begin
  -- transaksi yang dikirim ulang (mis. setelah offline) tidak dicatat dua kali
  if p_client_id is not null then
    select id into v_existing from kasir.transactions where client_id = p_client_id;
    if found then return kasir.trx_json(v_existing); end if;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang masih kosong';
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'Terlalu banyak item'; end if;
  if p_payment_method is null or p_payment_method not in ('tunai', 'qris', 'transfer') then
    raise exception 'Metode pembayaran tidak valid';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where coalesce(e ->> 'productId', '') !~ '^[0-9]{1,18}$'
                 or case when coalesce(e ->> 'qty', '') ~ '^[0-9]{1,3}$' then (e ->> 'qty')::int < 1 else true end) then
    raise exception 'Jumlah item tidak valid';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where not exists (select 1 from kasir.products p where p.id = (e ->> 'productId')::bigint)) then
    raise exception 'Ada menu yang tidak ditemukan, muat ulang halaman';
  end if;

  -- harga selalu diambil dari daftar menu, bukan dari HP kasir
  select sum(p.price * l.qty), sum(l.qty) into v_total, v_count
    from (select (e ->> 'productId')::bigint as pid, sum((e ->> 'qty')::int) as qty
            from jsonb_array_elements(p_items) e group by 1) l
    join kasir.products p on p.id = l.pid;

  if p_payment_method = 'tunai' then
    v_cash := coalesce(p_cash_received, v_total);
    if v_cash < v_total then raise exception 'Uang diterima kurang dari total'; end if;
  end if;

  -- transaksi offline memakai waktu dari HP, asalkan masuk akal (maks. 3 hari ke belakang)
  if p_client_time is not null and p_client_time between v_ts - interval '3 days' and v_ts + interval '5 minutes' then
    v_ts := least(p_client_time, v_ts);
  end if;
  v_local := kasir.local_ts(v_ts);
  v_date := v_local::date;

  perform pg_advisory_xact_lock(4243, hashtext(v_date::text));
  select count(*) + 1 into v_seq from kasir.transactions where local_date = v_date;

  insert into kasir.transactions (code, client_id, user_id, created_at, local_date, local_time, total, item_count,
                                  payment_method, cash_received, note)
  values ('TRX-' || to_char(v_date, 'YYYYMMDD') || '-' || lpad(v_seq::text, 3, '0'), p_client_id, v_user.id, v_ts,
          v_date, v_local::time, v_total, v_count, p_payment_method, v_cash, kasir.clean(p_note, 140))
  returning id into v_id;

  insert into kasir.items (transaction_id, product_id, product_name, category, price, qty, subtotal, cost)
  select v_id, p.id, p.name, p.category, p.price, l.qty, p.price * l.qty, kasir.product_hpp(p.id)
    from (select (e ->> 'productId')::bigint as pid, sum((e ->> 'qty')::int) as qty, min(o) as o
            from jsonb_array_elements(p_items) with ordinality as x(e, o) group by 1) l
    join kasir.products p on p.id = l.pid
   order by l.o;

  return kasir.trx_json(v_id);
end $$;

create or replace function public.kasir_transactions(p_token text, p_from date default null, p_to date default null,
  p_user_id bigint default null, p_status text default null, p_limit int default 2000)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_from date; v_to date; v_uid bigint; v_status text := nullif(p_status, '');
begin
  if v_user.role <> 'owner' then
    -- kasir hanya melihat transaksinya sendiri hari ini
    v_from := kasir.today(); v_to := v_from; v_uid := v_user.id;
  else
    v_from := coalesce(p_from, kasir.today()); v_to := coalesce(p_to, v_from); v_uid := p_user_id;
  end if;
  return coalesce((
    select jsonb_agg(kasir.trx_json(t.id, v_user.role = 'owner') order by t.id desc)
      from (select id from kasir.transactions
             where local_date between v_from and v_to
               and (v_uid is null or user_id = v_uid)
               and (v_status is null or status = v_status)
             order by id desc
             limit least(greatest(coalesce(p_limit, 2000), 1), 50000)) t), '[]'::jsonb);
end $$;

create or replace function public.kasir_void_transaction(p_token text, p_id bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_trx kasir.transactions; v_reason text := kasir.clean(p_reason, 140);
begin
  if v_reason is null then raise exception 'Alasan pembatalan wajib diisi'; end if;
  select * into v_trx from kasir.transactions where id = p_id for update;
  if not found then raise exception 'Transaksi tidak ditemukan'; end if;
  if v_trx.status = 'void' then raise exception 'Transaksi sudah dibatalkan'; end if;
  if v_user.role <> 'owner' then
    if v_trx.user_id <> v_user.id or v_trx.local_date <> kasir.today() then
      raise exception 'Kasir hanya bisa membatalkan transaksinya sendiri di hari yang sama';
    end if;
    if v_trx.closing_id is not null then
      raise exception 'Transaksi sudah masuk tutup kasir. Minta pemilik untuk membatalkan';
    end if;
  end if;
  update kasir.transactions set status = 'void', void_reason = v_reason, voided_by = v_user.id, voided_at = now() where id = p_id;
  return kasir.trx_json(p_id);
end $$;

-- ---------- shift & tutup kasir
create or replace function public.kasir_shift(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_today date := kasir.today();
begin
  return jsonb_build_object(
    'open', kasir.open_shift(v_user.id),
    'today', (select jsonb_build_object('trx_count', count(*), 'total_sales', coalesce(sum(total), 0), 'cups', coalesce(sum(item_count), 0))
                from kasir.transactions where user_id = v_user.id and status = 'paid' and local_date = v_today),
    'closings', coalesce((select jsonb_agg(kasir.closing_json(c) order by c.id desc)
                            from kasir.closings c where c.user_id = v_user.id and c.local_date = v_today), '[]'::jsonb));
end $$;

create or replace function public.kasir_close_shift(p_token text, p_actual_cash int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_open jsonb; v_local timestamp := kasir.local_ts(); v_closing kasir.closings;
begin
  if p_actual_cash is null or p_actual_cash < 0 then raise exception 'Masukkan jumlah uang tunai di laci'; end if;
  perform pg_advisory_xact_lock(4244, v_user.id::int);
  v_open := kasir.open_shift(v_user.id);
  if (v_open ->> 'trx_count')::int = 0 and (v_open ->> 'expense_count')::int = 0 then
    raise exception 'Belum ada transaksi untuk ditutup';
  end if;
  insert into kasir.closings (user_id, local_date, local_time, trx_count, total_sales, cash_sales, expense_cash, expense_count,
                              expected_cash, actual_cash, difference, note)
  values (v_user.id, v_local::date, v_local::time, (v_open ->> 'trx_count')::int, (v_open ->> 'total_sales')::int,
          (v_open ->> 'cash_sales')::int, (v_open ->> 'expense_cash')::int, (v_open ->> 'expense_count')::int,
          (v_open ->> 'cash')::int, p_actual_cash, p_actual_cash - (v_open ->> 'cash')::int, kasir.clean(p_note, 200))
  returning * into v_closing;
  update kasir.transactions set closing_id = v_closing.id where user_id = v_user.id and closing_id is null and status = 'paid';
  update kasir.expenses set closing_id = v_closing.id where user_id = v_user.id and closing_id is null and status = 'active' and source = 'laci';
  return kasir.closing_json(v_closing);
end $$;

create or replace function public.kasir_closings(p_token text, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from date; v_to date;
begin
  perform kasir.owner(p_token);
  v_from := coalesce(p_from, kasir.today()); v_to := coalesce(p_to, v_from);
  return coalesce((select jsonb_agg(kasir.closing_json(c) order by c.id desc)
                     from kasir.closings c where c.local_date between v_from and v_to), '[]'::jsonb);
end $$;

-- ---------- pengeluaran
create or replace function public.kasir_expenses(p_token text, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_from date; v_to date;
begin
  if v_user.role <> 'owner' then
    return coalesce((select jsonb_agg(kasir.expense_json(id) order by id desc)
                       from kasir.expenses where user_id = v_user.id and local_date = kasir.today()), '[]'::jsonb);
  end if;
  v_from := coalesce(p_from, kasir.today()); v_to := coalesce(p_to, v_from);
  return coalesce((select jsonb_agg(kasir.expense_json(id) order by local_date desc, id desc)
                     from (select id, local_date from kasir.expenses where local_date between v_from and v_to
                            order by local_date desc, id desc limit 5000) x), '[]'::jsonb);
end $$;

drop function if exists public.kasir_add_expense(text, text, text, int, text, date);
create or replace function public.kasir_add_expense(p_token text, p_category text, p_description text, p_amount int,
  p_source text default 'laci', p_date date default null, p_kind text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user kasir.users := kasir.auth(p_token); v_cat text := kasir.clean(p_category, 40);
  v_source text; v_kind text; v_local timestamp := kasir.local_ts(); v_date date; v_id bigint;
begin
  if v_cat is null then raise exception 'Keterangan jenis wajib diisi'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 then raise exception 'Jumlah tidak valid'; end if;
  v_kind := coalesce(nullif(p_kind, ''), kasir.guess_kind(v_cat));
  if v_kind not in ('bahan', 'operasional', 'aset', 'prive', 'modal', 'pendapatan_lain') then raise exception 'Jenis catatan tidak valid'; end if;
  if v_user.role <> 'owner' and v_kind in ('prive', 'modal', 'pendapatan_lain') then raise exception 'Hanya pemilik yang boleh mencatat ini'; end if;
  -- kasir selalu membayar dari laci; pemilik boleh memilih. Uang masuk (modal/pendapatan lain) dicatat di luar laci.
  v_source := case when v_kind in ('modal', 'pendapatan_lain') then 'pemilik'
                   when v_user.role = 'owner' and p_source = 'pemilik' then 'pemilik' else 'laci' end;
  v_date := v_local::date;
  if v_user.role = 'owner' and p_date is not null then
    if p_date > v_date then raise exception 'Tanggal tidak valid'; end if;
    if p_date <> v_date and v_source = 'laci' then raise exception 'Pengeluaran dari laci hanya bisa dicatat untuk hari ini'; end if;
    v_date := p_date;
  end if;
  insert into kasir.expenses (user_id, local_date, local_time, category, description, amount, source, kind)
  values (v_user.id, v_date, v_local::time, v_cat, kasir.clean(p_description, 140), p_amount, v_source, v_kind)
  returning id into v_id;
  return kasir.expense_json(v_id);
end $$;

create or replace function public.kasir_delete_expense(p_token text, p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user kasir.users := kasir.auth(p_token); v_exp kasir.expenses;
begin
  select * into v_exp from kasir.expenses where id = p_id for update;
  if not found or v_exp.status <> 'active' then raise exception 'Pengeluaran tidak ditemukan'; end if;
  if v_user.role <> 'owner' then
    if v_exp.user_id <> v_user.id or v_exp.local_date <> kasir.today() then
      raise exception 'Kasir hanya bisa menghapus pengeluarannya sendiri di hari yang sama';
    end if;
    if v_exp.closing_id is not null then raise exception 'Pengeluaran sudah masuk tutup kasir. Minta pemilik untuk menghapus'; end if;
  end if;
  update kasir.expenses set status = 'deleted', deleted_by = v_user.id, deleted_at = now() where id = p_id;
  return kasir.expense_json(p_id);
end $$;

-- daftar pilihan: [{name, kind}], yang sering dipakai lebih dulu
create or replace function public.kasir_expense_categories(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform kasir.auth(p_token);
  return (select coalesce(jsonb_agg(jsonb_build_object('name', c, 'kind', k) order by o), '[]'::jsonb) from (
    select c, (array_agg(k order by o))[1] as k, min(o) as o from (
      select category as c, mode() within group (order by kind) as k, row_number() over (order by count(*) desc) as o
        from kasir.expenses where status = 'active' group by category
      union all
      select d.c, d.k, 1000 + d.o from unnest(
        array['Bahan baku (teh, gula, sirup)', 'Es batu', 'Cup, sedotan & plastik', 'Gas / listrik / air', 'Gaji karyawan',
              'Sewa tempat', 'Peralatan', 'Ambil uang pribadi', 'Tambahan modal', 'Pendapatan lain', 'Lain-lain'],
        array['bahan', 'bahan', 'bahan', 'operasional', 'operasional', 'operasional', 'aset', 'prive', 'modal', 'pendapatan_lain', 'operasional'])
        with ordinality as d(c, k, o)
    ) a group by c order by min(o) limit 40) b);
end $$;

-- ---------- laporan (pemilik)
create or replace function public.kasir_summary(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := kasir.today(); v_month date := date_trunc('month', kasir.today())::date; v_year date := date_trunc('year', kasir.today())::date;
begin
  perform kasir.owner(p_token);
  return jsonb_build_object(
    'today', kasir.sum_range(v_today, v_today),
    'yesterday', kasir.sum_range(v_today - 1, v_today - 1),
    'month', kasir.sum_range(v_month, (v_month + interval '1 month' - interval '1 day')::date),
    'lastMonth', kasir.sum_range((v_month - interval '1 month')::date, v_month - 1),
    'year', kasir.sum_range(v_year, (v_year + interval '1 year' - interval '1 day')::date),
    'lastYear', kasir.sum_range((v_year - interval '1 year')::date, v_year - 1),
    'voidToday', (select jsonb_build_object('c', count(*), 'total', coalesce(sum(total), 0))
                    from kasir.transactions where status = 'void' and local_date = v_today),
    'kasirToday', coalesce((select jsonb_agg(x order by (x ->> 'total')::bigint desc) from (
        select jsonb_build_object('id', u.id, 'name', u.name, 'trx_count', count(t.id), 'total', coalesce(sum(t.total), 0),
                                  'last_time', to_char(max(t.local_time), 'HH24:MI:SS')) as x
          from kasir.transactions t join kasir.users u on u.id = t.user_id
         where t.status = 'paid' and t.local_date = v_today group by u.id, u.name) k), '[]'::jsonb),
    'last7', kasir.series(v_today - 6, v_today, 'day'));
end $$;

create or replace function public.kasir_report(p_token text, p_from date, p_to date, p_group text default 'day')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from date; v_to date; v_group text := case when p_group = 'month' then 'month' else 'day' end;
begin
  perform kasir.owner(p_token);
  v_from := coalesce(p_from, kasir.today()); v_to := coalesce(p_to, v_from);
  if v_from > v_to then raise exception 'Tanggal awal harus sebelum tanggal akhir'; end if;
  if v_group = 'day' and v_to - v_from > 731 then v_group := 'month'; end if;
  return jsonb_build_object(
    'from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD'), 'group', v_group,
    'summary', kasir.sum_range(v_from, v_to),
    'series', kasir.series(v_from, v_to, v_group),
    'products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'category', category, 'qty', qty, 'total', total,
                                                                 'hpp', hpp, 'missing', missing, 'known', known, 'gross', known - hpp) order by total desc)
        from (select i.product_name as name, i.category, sum(i.qty) as qty, sum(i.subtotal) as total,
                     coalesce(sum(i.subtotal) filter (where i.cost is not null), 0) as known, -- penjualan yang HPP-nya diketahui
                     coalesce(sum(i.cost::bigint * i.qty), 0) as hpp, coalesce(sum(i.qty) filter (where i.cost is null), 0) as missing
                from kasir.items i join kasir.transactions t on t.id = i.transaction_id
               where t.status = 'paid' and t.local_date between v_from and v_to group by 1, 2) x), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'total', total) order by total desc)
        from (select i.category as name, sum(i.qty) as qty, sum(i.subtotal) as total
                from kasir.items i join kasir.transactions t on t.id = i.transaction_id
               where t.status = 'paid' and t.local_date between v_from and v_to group by 1) x), '[]'::jsonb),
    'kasir', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'trx_count', trx_count, 'total', total, 'cups', cups) order by total desc)
        from (select u.name, count(*) as trx_count, sum(t.total) as total, sum(t.item_count) as cups
                from kasir.transactions t join kasir.users u on u.id = t.user_id
               where t.status = 'paid' and t.local_date between v_from and v_to group by u.id, u.name) x), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('name', payment_method, 'trx_count', trx_count, 'total', total) order by total desc)
        from (select payment_method, count(*) as trx_count, sum(total) as total from kasir.transactions
               where status = 'paid' and local_date between v_from and v_to group by 1) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', hour, 'trx_count', trx_count, 'total', total) order by hour)
        from (select extract(hour from local_time)::int as hour, count(*) as trx_count, sum(total) as total from kasir.transactions
               where status = 'paid' and local_date between v_from and v_to group by 1) x), '[]'::jsonb),
    'voids', (select jsonb_build_object('trx_count', count(*), 'total', coalesce(sum(total), 0))
                from kasir.transactions where status = 'void' and local_date between v_from and v_to),
    'closing', (select jsonb_build_object('count', count(*), 'difference', coalesce(sum(difference), 0),
                                          'shortage', coalesce(sum(difference) filter (where difference < 0), 0))
                  from kasir.closings where local_date between v_from and v_to),
    'expenseCategories', coalesce((select jsonb_agg(jsonb_build_object('name', category, 'count', n, 'total', total) order by total desc)
        from (select category, count(*) as n, sum(amount) as total from kasir.expenses
               where status = 'active' and local_date between v_from and v_to and kind not in ('modal', 'pendapatan_lain') group by 1) x), '[]'::jsonb),
    -- rincian per jenis & kategori, untuk laba rugi dan arus kas
    'ledger', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'source', source, 'name', category, 'count', n, 'total', total)
                                         order by kind, total desc)
        from (select kind, source, category, count(*) as n, sum(amount) as total from kasir.expenses
               where status = 'active' and local_date between v_from and v_to group by 1, 2, 3) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- hak akses
-- Fungsi bantu di skema kasir: tidak bisa dipanggil siapa pun selain pemilik basis data.
do $$
declare r text;
begin
  foreach r in array array['public', 'anon', 'authenticated'] loop
    if r = 'public' or exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all functions in schema kasir from %s', r);
      execute format('revoke all on all tables in schema kasir from %s', r);
      execute format('revoke all on all sequences in schema kasir from %s', r);
    end if;
  end loop;
end $$;

-- Fungsi API: hanya bisa dipanggil lewat Data API Supabase (peran anon/authenticated).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'kasir\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- Minta Data API memuat ulang daftar fungsi.
notify pgrst, 'reload schema';

-- Kode pemasangan sekali pakai (hanya selama aplikasi belum disiapkan).
insert into kasir.settings (key, value)
select 'setup_code', upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 8))
where not exists (select 1 from kasir.users)
on conflict (key) do nothing;

select case
  when exists (select 1 from kasir.users) then 'Selesai. Aplikasi sudah pernah disiapkan, data lama aman.'
  else 'Selesai. KODE PEMASANGAN Anda: ' || (select value from kasir.settings where key = 'setup_code') || '  (catat, dibutuhkan saat membuka aplikasi pertama kali)'
end as hasil;
