-- FlowBPMN Studio: tabel proyek cloud + aturan keamanan.
-- Jalankan sekali di Supabase: SQL Editor -> New query -> tempel semua isi file ini -> Run.

create table if not exists public.projects (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 200),
  bpmn_xml    text not null check (char_length(bpmn_xml) <= 5000000),
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create index if not exists projects_user_updated_idx on public.projects (user_id, updated_at desc);

-- Keamanan: setiap pengguna hanya dapat melihat dan mengubah proyeknya sendiri.
alter table public.projects enable row level security;

drop policy if exists "projects_select_own" on public.projects;
drop policy if exists "projects_insert_own" on public.projects;
drop policy if exists "projects_update_own" on public.projects;
drop policy if exists "projects_delete_own" on public.projects;

create policy "projects_select_own" on public.projects for select to authenticated using ((select auth.uid()) = user_id);
create policy "projects_insert_own" on public.projects for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "projects_update_own" on public.projects for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "projects_delete_own" on public.projects for delete to authenticated using ((select auth.uid()) = user_id);

-- Izin tabel untuk pengguna yang sudah login (diperlukan di proyek Supabase baru).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
