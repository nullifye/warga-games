-- Jalankan bersama skema Arked Warga (arked_banned_ids). Tiada jadual atau formula ranking
-- Arked yang sedia ada diubah. Versi 1 menggunakan susunan soalan missions.js.
begin;

create table if not exists public.arked_ar_attempts (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null,
  play_date date not null,
  started_at timestamptz not null default clock_timestamp(),
  points integer check (points between 240 and 300 and points % 20 = 0)
);
create table if not exists public.arked_ar_daily_best (
  player_id uuid not null,
  play_date date not null,
  points integer not null check (points between 240 and 300 and points % 20 = 0),
  seconds integer not null check (seconds >= 0),
  nickname text not null,
  user_type text not null,
  campus text not null,
  primary key (player_id, play_date)
);
create index if not exists arked_ar_daily_best_date on public.arked_ar_daily_best (play_date);
alter table public.arked_ar_attempts enable row level security;
alter table public.arked_ar_daily_best enable row level security;
revoke all on public.arked_ar_attempts, public.arked_ar_daily_best from public, anon, authenticated;

create or replace function public.arked_ar_daily_config(p_date date)
returns jsonb language sql immutable set search_path = ''
as $$
  with d(n) as (values (p_date - date '2025-01-01'))
  select jsonb_build_object('version', 1, 'date', p_date, 'mascot',
    (array['book','bot','stamp','projector','umbrella','cap','bus','card'])[mod(mod(n, 8) + 8, 8) + 1],
    'questions', (select jsonb_agg(mod(mod(n * 3 + i * 7, 19) + 19, 19) order by i)
      from generate_series(0, 2) as slot(i)),
    'seed', mod(mod(n::bigint, 2147483629) + 2147483629, 2147483629), 'pattern', mod(mod(n + floor(n / 8.0)::integer, 4) + 4, 4))
  from d;
$$;

create or replace function public.arked_ar_daily_today()
returns jsonb language sql stable set search_path = ''
as $$ select public.arked_ar_daily_config((now() at time zone 'Asia/Kuala_Lumpur')::date); $$;

create or replace function public.arked_ar_daily_open(p_player_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  attempt_id uuid;
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  if p_player_id is null then raise exception 'Profil Arked Warga diperlukan.'; end if;
  if exists (select 1 from public.arked_banned_ids where player_id = p_player_id) then
    raise exception 'Akaun disekat.' using errcode = '42501';
  end if;
  insert into public.arked_ar_attempts(player_id, play_date)
    values (p_player_id, today) returning id into attempt_id;
  return public.arked_ar_daily_config(today) || jsonb_build_object('attempt_id', attempt_id);
end;
$$;

create or replace function public.arked_ar_daily_finish(
  p_attempt_id uuid, p_player_id uuid, p_rounds jsonb,
  p_nickname text, p_user_type text, p_campus text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  attempt public.arked_ar_attempts%rowtype;
  best_points integer;
  total_points bigint;
  item jsonb;
begin
  if exists (select 1 from public.arked_banned_ids where player_id = p_player_id) then
    raise exception 'Akaun disekat.' using errcode = '42501';
  end if;
  -- Kunci resit cubaan supaya penghantaran serentak hanya diproses sekali.
  select * into attempt from public.arked_ar_attempts
    where id = p_attempt_id and player_id = p_player_id for update;
  if not found then raise exception 'Cubaan harian tidak dijumpai.'; end if;
  if attempt.points is null then
    if jsonb_typeof(p_rounds) is distinct from 'array' then
      raise exception 'Keputusan memerlukan tiga pusingan yang sah.';
    end if;
    if jsonb_array_length(p_rounds) <> 3 then raise exception 'Keputusan memerlukan tiga pusingan yang sah.'; end if;
    if nullif(btrim(p_nickname), '') is null or nullif(btrim(p_campus), '') is null or
       p_user_type is null or p_user_type not in ('pelajar', 'staf', 'alumni', 'awam') then
      raise exception 'Profil Arked Warga tidak sah.';
    end if;
    attempt.points := 0;
    for item in select value from jsonb_array_elements(p_rounds) loop
      if jsonb_typeof(item->'throws') is distinct from 'number' or
         jsonb_typeof(item->'answers') is distinct from 'number' or
         coalesce(item->>'throws', '') !~ '^([1-9][0-9]{0,2}|1000)$' or
         coalesce(item->>'answers', '') !~ '^([1-9][0-9]{0,2}|1000)$' then
        raise exception 'Keputusan memerlukan tiga pusingan yang sah.';
      end if;
      attempt.points := attempt.points + case when item->>'throws' = '1' and item->>'answers' = '1' then 100 else 80 end;
    end loop;
    insert into public.arked_ar_daily_best as best
      (player_id, play_date, points, seconds, nickname, user_type, campus)
    values (p_player_id, attempt.play_date, attempt.points,
      greatest(0, floor(extract(epoch from clock_timestamp() - attempt.started_at))::integer),
      left(btrim(p_nickname), 20), p_user_type, left(btrim(p_campus), 60))
    on conflict (player_id, play_date) do update
      set points = excluded.points, seconds = excluded.seconds, nickname = excluded.nickname,
          user_type = excluded.user_type, campus = excluded.campus
      where best.points < excluded.points;
    update public.arked_ar_attempts set points = attempt.points where id = attempt.id;
  end if;
  select points into best_points from public.arked_ar_daily_best
    where play_date = attempt.play_date and player_id = p_player_id;
  select sum(points) into total_points from public.arked_ar_daily_best where player_id = p_player_id;
  return jsonb_build_object('date', attempt.play_date, 'points', attempt.points, 'best', best_points, 'total', total_points);
end;
$$;

create or replace function public.arked_ar_daily_top(p_today boolean, p_player_id uuid default null)
returns table(rank bigint, nickname text, user_type text, campus text, total_points bigint,
              total_seconds bigint, plays bigint, is_me boolean)
language sql stable security definer set search_path = ''
as $$
  with selected as (
    select b.* from public.arked_ar_daily_best b
    where (not p_today or b.play_date = (now() at time zone 'Asia/Kuala_Lumpur')::date)
      and not exists (select 1 from public.arked_banned_ids ban where ban.player_id = b.player_id)
  ), totals as (
    select player_id, sum(points) points, sum(seconds) seconds, count(*) attempts from selected group by player_id
  ), latest as (
    select distinct on (player_id) player_id, nickname, user_type, campus from selected order by player_id, play_date desc
  ), ranks as (
    select row_number() over(order by t.points desc, t.seconds asc, t.player_id) position, t.*, l.nickname, l.user_type, l.campus
    from totals t join latest l using (player_id)
  )
  select position, ranks.nickname, ranks.user_type, ranks.campus, points, seconds, attempts,
    coalesce(player_id = p_player_id, false)
  from ranks where position <= 50 or player_id = p_player_id order by position;
$$;
revoke all on function public.arked_ar_daily_config(date), public.arked_ar_daily_today(),
  public.arked_ar_daily_open(uuid), public.arked_ar_daily_finish(uuid, uuid, jsonb, text, text, text),
  public.arked_ar_daily_top(boolean, uuid) from public;
-- Today uses the same public deterministic configuration helper, with no access to tables.
grant execute on function public.arked_ar_daily_config(date), public.arked_ar_daily_today(),
  public.arked_ar_daily_open(uuid), public.arked_ar_daily_finish(uuid, uuid, jsonb, text, text, text),
  public.arked_ar_daily_top(boolean, uuid) to anon, authenticated;
-- Segarkan cache RPC PostgREST selepas transaksi berjaya.
notify pgrst, 'reload schema';
commit;
