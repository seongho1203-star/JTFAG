-- Standalone tournament with a read-only view of the linked JTFAG trip.
begin;

create schema if not exists travel_tour;
revoke all on schema travel_tour from public, anon, authenticated;

create table if not exists travel_tour.board (
  join_hash text primary key,
  owner_hash text not null,
  roster text[] not null,
  content jsonb not null,
  revision integer not null default 0,
  close_at timestamptz not null
);
alter table travel_tour.board enable row level security;
revoke all on travel_tour.board from public, anon, authenticated;

create table if not exists travel_tour.prediction (
  join_hash text not null references travel_tour.board (join_hash) on delete cascade,
  player integer not null,
  strokes integer not null check (strokes between 18 and 300),
  primary key (join_hash, player)
);
alter table travel_tour.prediction enable row level security;
revoke all on travel_tour.prediction from public, anon, authenticated;

create table if not exists travel_tour.scan (
  id bigint generated always as identity primary key,
  join_hash text not null references travel_tour.board (join_hash) on delete cascade,
  day integer not null check (day between 1 and 4),
  front text not null,
  back text not null,
  front2 text,
  back2 text,
  status text not null default '대기',
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table travel_tour.scan enable row level security;
alter table travel_tour.scan add column if not exists front2 text;
alter table travel_tour.scan add column if not exists back2 text;
revoke all on travel_tour.scan from public, anon, authenticated;

create or replace function public.travel_tour_read(p_join text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'roster', b.roster,
    'content', jsonb_set(b.content - 'drafts', '{rounds}', coalesce((
      select jsonb_object_agg(r.key, r.value)
      from jsonb_each(b.content->'rounds') r
      where r.value->'published' = 'true'::jsonb
    ), '{}'::jsonb)),
    'prediction_open', now() < b.close_at and not coalesce((b.content->>'lockPrediction')::boolean, false),
    'predictions', coalesce((
      select jsonb_object_agg(p.player, p.strokes)
      from travel_tour.prediction p where p.join_hash = b.join_hash
    ), '{}'::jsonb),
    'trip', (
      select t.value
      from public.jtfag_league l
      cross join lateral jsonb_array_elements(l.payload->'trips') t(value)
      where l.id = 1 and t.value->>'id' = b.content->>'sourceTripId'
      limit 1
    ),
    'deposits', (
      select l.payload->'tripDepositShares'->(b.content->>'sourceTripId')
      from public.jtfag_league l where l.id = 1
    ),
    'scans', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'status', s.status, 'note', s.note)
      order by s.created_at desc) from (select day, status, note, created_at from travel_tour.scan
      where join_hash = b.join_hash order by created_at desc limit 8) s), '[]'::jsonb)
  )
  from travel_tour.board b
  where length(p_join) = 48
    and b.join_hash = encode(sha256(convert_to(p_join, 'UTF8')), 'hex');
$$;

create or replace function public.travel_tour_predict(p_join text, p_player integer, p_strokes integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare b travel_tour.board;
begin
  select * into b from travel_tour.board
    where length(p_join) = 48 and join_hash = encode(sha256(convert_to(p_join, 'UTF8')), 'hex')
    for share;
  if not found or p_player is null or not (p_player between 1 and cardinality(b.roster))
     or p_strokes is null or not (p_strokes between 18 and 300)
     or clock_timestamp() >= b.close_at or coalesce((b.content->>'lockPrediction')::boolean, false)
  then return false; end if;
  insert into travel_tour.prediction (join_hash, player, strokes)
    values (b.join_hash, p_player, p_strokes)
    on conflict (join_hash, player) do update set strokes = excluded.strokes;
  return true;
end;
$$;

create or replace function public.travel_tour_manage(
  p_join text, p_owner text, p_revision integer default null, p_content jsonb default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b travel_tour.board;
begin
  select * into b from travel_tour.board
    where length(p_join) = 48 and length(p_owner) = 4
      and join_hash = encode(sha256(convert_to(p_join, 'UTF8')), 'hex')
      and owner_hash = encode(sha256(convert_to(p_owner, 'UTF8')), 'hex')
    for update;
  if not found then return null; end if;
  if p_content is not null then
    if p_revision is distinct from b.revision then
      return jsonb_build_object('conflict', true);
    end if;
    if jsonb_typeof(p_content) is distinct from 'object' or pg_column_size(p_content) > 100000
       or jsonb_typeof(p_content->'rounds') is distinct from 'object'
       or jsonb_typeof(p_content->'lockPrediction') is distinct from 'boolean'
    then raise exception 'Invalid tournament content'; end if;
    update travel_tour.board set content = p_content, revision = revision + 1
      where join_hash = b.join_hash returning * into b;
  end if;
  return jsonb_build_object('roster', b.roster, 'content', b.content, 'revision', b.revision);
end;
$$;

create or replace function public.travel_tour_scan_submit(
  p_join text, p_owner text, p_day integer, p_front text, p_back text,
  p_front2 text default null, p_back2 text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare b travel_tour.board;
begin
  select * into b from travel_tour.board
    where length(p_join) = 48 and length(p_owner) = 4
      and join_hash = encode(sha256(convert_to(p_join, 'UTF8')), 'hex')
      and owner_hash = encode(sha256(convert_to(p_owner, 'UTF8')), 'hex') for update;
  if not found then return false; end if;
  if p_day is null or p_day < 1 or p_day > 4
    or p_front !~ '^https://xhulylksiexhtifyrokp[.]supabase[.]co/storage/v1/object/public/round-photos/tour/[a-z0-9/_-]+[.]jpg$'
    or p_back !~ '^https://xhulylksiexhtifyrokp[.]supabase[.]co/storage/v1/object/public/round-photos/tour/[a-z0-9/_-]+[.]jpg$'
    or p_front = p_back or (p_front2 is null) <> (p_back2 is null)
    or (p_front2 is not null and (
      p_front2 !~ '^https://xhulylksiexhtifyrokp[.]supabase[.]co/storage/v1/object/public/round-photos/tour/[a-z0-9/_-]+[.]jpg$'
      or p_back2 !~ '^https://xhulylksiexhtifyrokp[.]supabase[.]co/storage/v1/object/public/round-photos/tour/[a-z0-9/_-]+[.]jpg$'
      or p_front2 = p_back2)) then return false; end if;
  insert into travel_tour.scan(join_hash, day, front, back, front2, back2)
    values (b.join_hash, p_day, p_front, p_back, p_front2, p_back2);
  return true;
end;
$$;

create or replace function public.travel_tour_scan_jobs()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'day', s.day,
    'front', s.front, 'back', s.back, 'front2', s.front2, 'back2', s.back2, 'roster', b.roster)) from (
      select * from travel_tour.scan where status = '대기' order by created_at limit 3
    ) s join travel_tour.board b on b.join_hash = s.join_hash), '[]'::jsonb);
end;
$$;

create or replace function public.travel_tour_scan_complete(
  p_id bigint, p_status text, p_note text, p_result jsonb default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare s travel_tour.scan; b travel_tour.board; old_round jsonb; new_round jsonb;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
  select * into s from travel_tour.scan where id = p_id and status = '대기' for update;
  if not found then return false; end if;
  if p_status not in ('완료', '실패') or length(p_note) > 500 then raise exception 'Invalid status'; end if;
  if p_status = '완료' then
    select * into b from travel_tour.board where join_hash = s.join_hash for update;
    if jsonb_typeof(p_result->'scores') is distinct from 'array'
      or jsonb_array_length(p_result->'scores') <> cardinality(b.roster)
      or jsonb_typeof(p_result->'pars') is distinct from 'array'
      or jsonb_array_length(p_result->'pars') <> 18 then raise exception 'Invalid scorecard'; end if;
    old_round := coalesce(b.content->'rounds'->(s.day::text), b.content->'drafts'->(s.day::text), '{}'::jsonb);
    new_round := jsonb_build_object('scores', p_result->'scores', 'pars', p_result->'pars',
      'draw', coalesce(old_round->'draw', '[]'::jsonb),
      'pairs', coalesce(old_round->'pairs', '[]'::jsonb), 'published', true);
    update travel_tour.board set content = jsonb_set(content, array['rounds', s.day::text], new_round, true),
      revision = revision + 1 where join_hash = s.join_hash;
  end if;
  update travel_tour.scan set status = p_status, note = p_note where id = p_id;
  return true;
end;
$$;

revoke all on function public.travel_tour_read(text) from public, anon, authenticated;
revoke all on function public.travel_tour_predict(text, integer, integer) from public, anon, authenticated;
revoke all on function public.travel_tour_manage(text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.travel_tour_read(text) to anon;
grant execute on function public.travel_tour_predict(text, integer, integer) to anon;
grant execute on function public.travel_tour_manage(text, text, integer, jsonb) to anon;
revoke all on function public.travel_tour_scan_submit(text, text, integer, text, text, text, text) from public, anon, authenticated;
revoke all on function public.travel_tour_scan_jobs() from public, anon, authenticated;
revoke all on function public.travel_tour_scan_complete(bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.travel_tour_scan_submit(text, text, integer, text, text, text, text) to anon;
grant execute on function public.travel_tour_scan_jobs() to service_role;
grant execute on function public.travel_tour_scan_complete(bigint, text, text, jsonb) to service_role;

-- Bind the existing Japan tour to its source trip. Keep older tournament records intact.
update travel_tour.board
set content = jsonb_set(content, '{sourceTripId}', to_jsonb('trip-mxcoux4gpb2'::text), true),
    revision = revision + 1
where join_hash = '426aa88618fb57b67c67d7b41aa1741520b2e25b9461925c91408114bc087ff2'
  and content->>'sourceTripId' is distinct from 'trip-mxcoux4gpb2';
update travel_tour.board set owner_hash = encode(sha256(convert_to('0329', 'UTF8')), 'hex')
where join_hash = '426aa88618fb57b67c67d7b41aa1741520b2e25b9461925c91408114bc087ff2';
commit;
