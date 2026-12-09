-- DIMA COMMUNITY SUPER DATABASE
-- Run the whole script in Supabase > SQL Editor > New query > Run.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  role text not null default 'applicant'
    check (role in ('admin','president','vice_president','chief_reviewer','reviewer','observer','applicant')),
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  applicant_email text,
  applicant_name text not null,
  position text not null,
  experience text,
  motivation text not null,
  extra text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_comment text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id),
  decision text not null check (decision in ('approved','rejected')),
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists applications_user_id_idx on public.applications(user_id);
create index if not exists applications_status_idx on public.applications(status);
create index if not exists applications_created_at_idx on public.applications(created_at desc);

create or replace function public.current_user_role()
returns text language sql stable security definer
set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.is_reviewer()
returns boolean language sql stable security definer
set search_path = public
as $$ select coalesce(public.current_user_role() in ('admin','president','vice_president','chief_reviewer','reviewer'), false) $$;

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles(id,email,display_name,role)
  values(new.id,new.email,coalesce(new.raw_user_meta_data->>'display_name',''),'applicant')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.create_profile_for_new_user();

alter table public.profiles enable row level security;
alter table public.applications enable row level security;
alter table public.application_reviews enable row level security;

drop policy if exists "profile read self or reviewer" on public.profiles;
create policy "profile read self or reviewer" on public.profiles
for select to authenticated using (id = auth.uid() or public.is_reviewer());

drop policy if exists "profile update self basic" on public.profiles;
create policy "profile update self basic" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and role = public.current_user_role());

drop policy if exists "applications insert own" on public.applications;
create policy "applications insert own" on public.applications
for insert to authenticated with check (user_id = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null);

drop policy if exists "applications read own or reviewer" on public.applications;
create policy "applications read own or reviewer" on public.applications
for select to authenticated using (user_id = auth.uid() or public.is_reviewer());

drop policy if exists "reviewers update applications" on public.applications;
create policy "reviewers update applications" on public.applications
for update to authenticated using (public.is_reviewer())
with check (public.is_reviewer() and status in ('pending','approved','rejected'));

drop policy if exists "reviewers read review history" on public.application_reviews;
create policy "reviewers read review history" on public.application_reviews
for select to authenticated using (public.is_reviewer());

drop policy if exists "reviewers add review history" on public.application_reviews;
create policy "reviewers add review history" on public.application_reviews
for insert to authenticated with check (public.is_reviewer() and reviewer_id = auth.uid());

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.applications to authenticated;
grant select, insert on public.application_reviews to authenticated;

-- IMPORTANT: After creating your account, promote yourself to admin manually:
-- 1) Supabase > Authentication > Users: copy your account UUID.
-- 2) Replace YOUR-USER-UUID below and run this one statement:
-- update public.profiles set role = 'admin' where id = 'YOUR-USER-UUID';
-- Then assign other staff similarly, e.g. role='reviewer' or 'chief_reviewer'.
