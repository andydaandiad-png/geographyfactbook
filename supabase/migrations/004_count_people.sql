-- Count people, not robots. A visitor is a person once they tap, scroll, type or sign in.
-- Every visit is still stored; robots are reported separately.
create table if not exists public.visitor_people (
  visitor uuid primary key,
  is_staff boolean not null default false,
  first_at timestamptz not null default now()
);
alter table public.visitor_people enable row level security;
revoke all on public.visitor_people from anon, authenticated;

-- Earlier visitors: signed in, or opened 3 or more pages.
insert into public.visitor_people (visitor, is_staff, first_at)
select v.visitor, bool_or(v.path like 'admin%'), min(v.at) from public.visits v
group by v.visitor
having count(*) >= 3 or exists (select 1 from public.presence p where p.visitor = v.visitor and p.user_id is not null)
on conflict do nothing;

drop function public.track(uuid, text, text);
create function public.track(v uuid, p text default null, c text default null, h boolean default false)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if c is not null and c !~ '^[A-Z]{2}$' then c := null; end if;
  insert into presence (visitor, cc, last_seen, user_id) values (v, c, now(), auth.uid())
    on conflict (visitor) do update set last_seen = now(), cc = coalesce(excluded.cc, presence.cc), user_id = auth.uid();
  if h or auth.uid() is not null then
    insert into visitor_people (visitor, is_staff) values (v, coalesce(is_admin(), false))
      on conflict (visitor) do update set is_staff = true where excluded.is_staff and not visitor_people.is_staff;
  end if;
  if p is not null and not exists (
      select 1 from visits where visitor = v and path = left(p, 120) and at > now() - interval '10 seconds') then
    insert into visits (visitor, path, cc) values (v, left(p, 120), c);
  end if;
  if random() < 0.01 then delete from presence where last_seen < now() - interval '1 day'; end if;
end $$;
revoke all on function public.track(uuid, text, text, boolean) from public;
grant execute on function public.track(uuid, text, text, boolean) to anon, authenticated, service_role;

create or replace function public.site_range(secs integer default null, step integer default 86400)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  t1 timestamptz := now(); t0 timestamptz; st interval; r json;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  t0 := case when secs is null then coalesce((select min(at) from visits), now()) else now() - make_interval(secs => secs) end;
  st := make_interval(secs => greatest(60, least(coalesce(step, 86400), 31536000)));
  with pv as (select x.*, w.is_staff from visits x join visitor_people w using (visitor)),
       pr as (select * from pv where at >= t0)
  select json_build_object(
    'at', now(),
    'online', (select count(*) from presence join visitor_people using (visitor) where last_seen > now() - interval '2 minutes'),
    'totalViews', (select count(*) from pv),
    'totalUsers', (select count(distinct visitor) from pv),
    'totalStaff', (select count(distinct visitor) from pv where is_staff),
    'users', (select count(distinct visitor) from pr),
    'views', (select count(*) from pr),
    'staff', (select count(distinct visitor) from pr where is_staff),
    'robots', (select count(distinct visitor) from visits where at >= t0 and visitor not in (select visitor from visitor_people)),
    'series', (select coalesce(json_agg(json_build_object('t', b, 'users', coalesce(u, 0), 'views', coalesce(n, 0)) order by b), '[]')
               from (select g b from generate_series(date_bin(st, t0, timestamptz '2026-01-01 08:00+00'), t1, st) g limit 400) gs
               left join (select date_bin(st, at, timestamptz '2026-01-01 08:00+00') bb, count(distinct visitor) u, count(*) n from pr group by 1) q on q.bb = gs.b),
    'countries', (select coalesce(json_agg(json_build_object('country', cc, 'users', u) order by u desc), '[]')
                  from (select coalesce(cc, '??') cc, count(distinct visitor) u from pr group by 1 order by 2 desc limit 10) x),
    'pages', (select coalesce(json_agg(json_build_object('page', path, 'views', n) order by n desc), '[]')
              from (select path, count(*) n from pr group by 1 order by 2 desc limit 10) x)
  ) into r;
  return r;
end $$;
