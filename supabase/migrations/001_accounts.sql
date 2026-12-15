-- Accounts: one profile per user. "Verified" accounts (is_admin) can open the admin page
-- and verify or un-verify other accounts. Usernames only; no email is collected.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  is_admin boolean not null default false,
  verified_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;

create policy "Read own profile, or all if verified" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or public.is_admin());

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username) values (new.id, lower(new.raw_user_meta_data ->> 'username'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.set_admin(target uuid, make_admin boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only verified accounts can do this'; end if;
  if target = auth.uid() and not make_admin then raise exception 'You cannot remove your own verification'; end if;
  update public.profiles set is_admin = make_admin, verified_by = case when make_admin then auth.uid() end where id = target;
end $$;

revoke execute on function public.set_admin(uuid, boolean) from public, anon;
grant execute on function public.set_admin(uuid, boolean) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
