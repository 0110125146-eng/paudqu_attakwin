-- Jalankan skrip ini di SQL Editor proyek Supabase Anda (supabase.com)
-- untuk menyiapkan tabel arsip dokumen dan bucket penyimpanan berkas.

create table if not exists public.arsip_documents (
  id text primary key,
  title text not null,
  type text,
  year text,
  size bigint not null default 0,
  status text,
  note text not null default '',
  file_id text not null,
  file_name text not null,
  file_type text not null default 'application/octet-stream',
  by_role text not null default 'Guru',
  history jsonb not null default '[]'::jsonb,
  drive_info jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.arsip_documents
  add column if not exists history jsonb not null default '[]'::jsonb;

alter table public.arsip_documents
  add column if not exists drive_info jsonb;

create index if not exists arsip_documents_created_at_idx
  on public.arsip_documents (created_at asc);

alter table public.arsip_documents enable row level security;

-- Catatan: Server Express menggunakan SUPABASE_SERVICE_ROLE_KEY di sisi server
-- sehingga klien tidak mengakses database Supabase secara langsung.

insert into storage.buckets (id, name, public)
values ('arsip-attakwin', 'arsip-attakwin', false)
on conflict (id) do nothing;
