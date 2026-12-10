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
    )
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
    where length(p_join) = 48 and length(p_owner) = 64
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

revoke all on function public.travel_tour_read(text) from public, anon, authenticated;
revoke all on function public.travel_tour_predict(text, integer, integer) from public, anon, authenticated;
revoke all on function public.travel_tour_manage(text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.travel_tour_read(text) to anon;
grant execute on function public.travel_tour_predict(text, integer, integer) to anon;
grant execute on function public.travel_tour_manage(text, text, integer, jsonb) to anon;

-- Bind the existing Japan tour to its source trip. Keep older tournament records intact.
update travel_tour.board
set content = jsonb_set(content, '{sourceTripId}', to_jsonb('trip-mxcoux4gpb2'::text), true),
    revision = revision + 1
where join_hash = '426aa88618fb57b67c67d7b41aa1741520b2e25b9461925c91408114bc087ff2'
  and content->>'sourceTripId' is distinct from 'trip-mxcoux4gpb2';
commit;
