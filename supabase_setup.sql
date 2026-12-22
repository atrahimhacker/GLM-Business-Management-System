-- ======================================================================
-- GLM CLOUD SETUP  (endesha MARA MOJA: Supabase > SQL Editor > New query > Run)
-- Inaunda: akaunti (profiles), rekodi za biashara (records), usalama (RLS),
-- na kazi za kuanzisha Admin wa kwanza na kubadili password ya mfanyakazi.
-- Inaweza kuendeshwa tena bila kuharibu data (idempotent).
-- ======================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Majedwali ----------
create table if not exists public.glm_profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null,
  username   text,
  email      text,
  role       text not null check (role in ('admin','manager','seller')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.glm_records (
  collection text not null,                 -- mfano: glm.phones, glm.glasses, duka.sales
  id         text not null,                 -- kitambulisho cha rekodi (kutoka kwenye app)
  data       jsonb not null default '{}'::jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (collection, id)
);
create index if not exists glm_records_collection_updated
  on public.glm_records (collection, updated_at);

-- ---------- Kazi za msaada ----------
create or replace function public.glm_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.glm_profiles where user_id = auth.uid() and active
$$;

create or replace function public.glm_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.glm_role() = 'admin', false)
$$;

create or replace function public.glm_has_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.glm_profiles where role = 'admin' and active)
$$;

-- Admin wa kwanza kabisa (inafanya kazi mara moja tu, wakati hakuna Admin)
create or replace function public.glm_bootstrap(p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Hujaingia'; end if;
  if exists (select 1 from public.glm_profiles where role = 'admin') then
    raise exception 'Admin tayari yupo';
  end if;
  insert into public.glm_profiles (user_id, name, email, role)
  select u.id, coalesce(nullif(trim(p_name), ''), 'Admin'), u.email, 'admin'
  from auth.users u where u.id = auth.uid();
end $$;

-- Admin anambadilia mfanyakazi password
create or replace function public.glm_admin_set_password(p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not public.glm_is_admin() then raise exception 'Admin pekee'; end if;
  if p_password is null or length(p_password) < 4 then raise exception 'Password ni fupi'; end if;
  update auth.users
     set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now()
   where id = p_user;
end $$;

revoke all on function public.glm_bootstrap(text) from public;
revoke all on function public.glm_admin_set_password(uuid, text) from public;
revoke all on function public.glm_role() from public;
revoke all on function public.glm_is_admin() from public;
revoke all on function public.glm_has_admin() from public;
grant execute on function public.glm_bootstrap(text) to authenticated;
grant execute on function public.glm_admin_set_password(uuid, text) to authenticated;
grant execute on function public.glm_role() to authenticated;
grant execute on function public.glm_is_admin() to authenticated;
grant execute on function public.glm_has_admin() to anon, authenticated;

-- Seva inaweka muda na mtumiaji (muda wa seva ndio unaoaminika)
create or replace function public.glm_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists glm_records_touch on public.glm_records;
create trigger glm_records_touch
  before insert or update on public.glm_records
  for each row execute function public.glm_touch();

-- ---------- Usalama (Row Level Security) ----------
alter table public.glm_profiles enable row level security;
alter table public.glm_records  enable row level security;

drop policy if exists profiles_read   on public.glm_profiles;
drop policy if exists profiles_insert on public.glm_profiles;
drop policy if exists profiles_update on public.glm_profiles;
drop policy if exists profiles_delete on public.glm_profiles;
create policy profiles_read   on public.glm_profiles for select to authenticated
  using (user_id = auth.uid() or public.glm_role() is not null);
create policy profiles_insert on public.glm_profiles for insert to authenticated
  with check (public.glm_is_admin());
create policy profiles_update on public.glm_profiles for update to authenticated
  using (public.glm_is_admin()) with check (public.glm_is_admin());
create policy profiles_delete on public.glm_profiles for delete to authenticated
  using (public.glm_is_admin());

drop policy if exists records_read   on public.glm_records;
drop policy if exists records_insert on public.glm_records;
drop policy if exists records_update on public.glm_records;
drop policy if exists records_delete on public.glm_records;
-- Kila mtumiaji mwenye akaunti anasoma rekodi zote (Admin aone mauzo ya wauzaji);
-- orodha ya wafanyakazi (glm.staff) ni ya Admin pekee.
create policy records_read on public.glm_records for select to authenticated
  using (public.glm_role() is not null
         and (collection <> 'glm.staff' or public.glm_is_admin()));
create policy records_insert on public.glm_records for insert to authenticated
  with check (public.glm_role() is not null
              and (collection <> 'glm.staff' or public.glm_is_admin())
              and (not deleted or public.glm_role() in ('admin','manager')));
create policy records_update on public.glm_records for update to authenticated
  using (public.glm_role() is not null
         and (collection <> 'glm.staff' or public.glm_is_admin()))
  with check (public.glm_role() is not null
              and (collection <> 'glm.staff' or public.glm_is_admin())
              and (not deleted or public.glm_role() in ('admin','manager')));
create policy records_delete on public.glm_records for delete to authenticated
  using (public.glm_is_admin());

-- ---------- Masasisho ya papo hapo (Realtime) ----------
do $$ begin
  alter publication supabase_realtime add table public.glm_records;
exception when others then null;
end $$;

-- MWISHO. Kisha: Authentication > Providers > Email > zima "Confirm email".
