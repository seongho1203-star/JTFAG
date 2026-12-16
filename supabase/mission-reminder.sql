-- 미수령 미션 알림. 수령 판정 규칙은 mission.js에서 구성 작업이 읽어 Vault에 저장한다.
-- 앱 payload에는 쓰지 않는다. 발송 이력은 서버 전용 스키마에서 기기별로 관리한다.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create schema if not exists mission_reminder;
revoke all on schema mission_reminder from public, anon, authenticated;

create table if not exists mission_reminder.delivery (
  round_no integer not null,
  round_date date not null,
  name text not null,
  endpoint text not null,
  lease uuid not null,
  lease_until timestamptz not null,
  status text not null check (status in ('pending', 'sent', 'expired')),
  attempts integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (round_no, round_date, name, endpoint)
);
alter table mission_reminder.delivery enable row level security;
revoke all on mission_reminder.delivery from public, anon, authenticated;

-- 날짜는 ISO, 시각은 일정 저장 창과 같은 오전/오후 형식이다. 자정·정오도 구분한다.
create or replace function mission_reminder.tee_at(p jsonb)
returns timestamptz language plpgsql immutable set search_path = '' as $$
declare m text[]; h integer; d date;
begin
  if coalesce(p->>'nextRoundISO', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(p->>'nextRoundNo', '') !~ '^[1-9][0-9]*$' then return null; end if;
  m := regexp_match(coalesce(p->>'nextRoundDate', ''), '(오전|오후)\s+([0-9]{1,2}):([0-9]{2})');
  if m is null or m[2]::int not between 1 and 12 or m[3]::int not between 0 and 59 then return null; end if;
  d := (p->>'nextRoundISO')::date;
  h := m[2]::int % 12 + case when m[1] = '오후' then 12 else 0 end;
  return (d + make_time(h, m[3]::int, 0)) at time zone 'Asia/Seoul';
exception when others then return null;
end;
$$;

create or replace function mission_reminder.due(p jsonb, p_now timestamptz)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_now >= mission_reminder.tee_at(p)-interval '1 hour'
    and p_now < mission_reminder.tee_at(p), false);
$$;

-- missionLive·missionSlots·missionEntry와 같은 초기화/취소/레거시/다시 뽑기 판정.
create or replace function mission_reminder.received(p jsonb, rules jsonb, r text, person text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare rec jsonb; slots jsonb; item jsonb; def jsonb; re jsonb; i integer := 0; re_i integer := -1;
  reset_at numeric; restored numeric;
begin
  rec := p->'missions'->r->person;
  if rec is null or jsonb_typeof(rec) <> 'object' then return false; end if;
  reset_at := coalesce((p->'missionResets'->>r)::numeric, 0);
  restored := coalesce((p->'missionRestores'->>r)::numeric, 0);
  reset_at := greatest((rules->>'resetAt')::numeric, case when restored >= reset_at then 0 else reset_at end);
  if coalesce((rec->>'at')::numeric, 0) < reset_at then return false; end if;
  slots := case when jsonb_typeof(rec->'ms') = 'array' then rec->'ms'
    when rec->>'id' is not null then jsonb_build_array(rec) else '[]'::jsonb end;
  re := rec->'re';
  if rules->'definitions' ? (re->>'id') then
    re_i := case when jsonb_typeof(re->'i')='number' and (re->>'i') ~ '^-?[0-9]+$'
      then (re->>'i')::int else 0 end;
  end if;
  for item in select value from jsonb_array_elements(slots) where jsonb_typeof(value) = 'object' loop
    if i = re_i then item := re; end if;
    i := i + 1;
    def := rules->'definitions'->(item->>'id');
    if def is null then continue; end if;
    if coalesce((def->>'who')::boolean, false) and
       (not coalesce(rules->'roster' ? (item->>'who'), false) or item->>'who' = person) then continue; end if;
    return true;
  end loop;
  return false;
exception when others then return false;
end;
$$;

create or replace function public.mission_reminder_configure(p_config jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare secret_id uuid;
begin
  if length(coalesce(p_config->>'vapidPublic', '')) < 80 or length(coalesce(p_config->>'vapidPrivate', '')) < 40
    or length(coalesce(p_config->>'serviceKey', '')) < 40
    or p_config->>'supabaseUrl' is distinct from 'https://xhulylksiexhtifyrokp.supabase.co'
    or jsonb_typeof(p_config->'rules'->'roster') is distinct from 'array'
    or jsonb_array_length(p_config->'rules'->'roster') is distinct from 4
    or jsonb_typeof(p_config->'rules'->'definitions') is distinct from 'object'
    or coalesce(p_config->'rules'->>'resetAt','') !~ '^[0-9]+$'
    then raise exception 'Invalid reminder configuration'; end if;
  select id into secret_id from vault.secrets where name = 'jtfag_mission_reminder';
  if secret_id is null then perform vault.create_secret(p_config::text, 'jtfag_mission_reminder');
  else perform vault.update_secret(secret_id, p_config::text); end if;
  return true;
end;
$$;

-- dry run은 발송 이력을 만들지 않는다. 실발송은 행을 원자적으로 선점하고 실패 건만 재시도한다.
create or replace function public.mission_reminder_jobs(p_dry_run boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cfg jsonb; p jsonb; tee timestamptz; r integer; s record; token uuid; jobs jsonb := '[]';
begin
  select decrypted_secret::jsonb into cfg from vault.decrypted_secrets where name = 'jtfag_mission_reminder';
  if cfg is null then raise exception 'Reminder configuration is missing'; end if;
  select payload into p from public.jtfag_league where id = 1;
  tee := mission_reminder.tee_at(p);
  if mission_reminder.due(p,now()) then
    r := (p->>'nextRoundNo')::int;
    for s in select ps.* from public.push_subscriptions ps
      where cfg->'rules'->'roster' ? ps.name
      and not mission_reminder.received(p, cfg->'rules', r::text, ps.name)
      and not exists (select 1 from mission_reminder.delivery d
        where d.round_no=r and d.round_date=(p->>'nextRoundISO')::date and d.name=ps.name and d.endpoint=ps.endpoint
          and (d.status in ('sent','expired') or d.lease_until > now()))
    loop
      token := null;
      if not p_dry_run then
        insert into mission_reminder.delivery as d(round_no,round_date,name,endpoint,lease,lease_until,status)
        values(r,(p->>'nextRoundISO')::date,s.name,s.endpoint,gen_random_uuid(),now()+interval '3 minutes','pending')
        on conflict(round_no,round_date,name,endpoint) do update
          set lease=gen_random_uuid(),lease_until=now()+interval '3 minutes',attempts=d.attempts+1,updated_at=now()
          where d.status='pending' and d.lease_until <= now()
        returning lease into token;
        if token is null then continue; end if;
      end if;
      jobs := jobs || jsonb_build_array(jsonb_build_object('name',s.name,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,
        'lease',token,'round',r,'tee',tee,'schedule',p->>'nextRoundDate'));
    end loop;
  end if;
  return jsonb_build_object('vapidPublic',cfg->>'vapidPublic','vapidPrivate',cfg->>'vapidPrivate',
    'subject',cfg->>'subject','jobs',jobs);
end;
$$;

-- 조회 직후 미션을 받거나 일정이 취소된 경우에도 발송 직전에 다시 확인한다.
create or replace function public.mission_reminder_confirm(p_lease uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p jsonb; cfg jsonb;
begin
  select payload into p from public.jtfag_league where id=1;
  select decrypted_secret::jsonb into cfg from vault.decrypted_secrets where name='jtfag_mission_reminder';
  return mission_reminder.due(p,now()) and exists(select 1 from mission_reminder.delivery d
    where d.lease=p_lease and d.status='pending' and d.lease_until > now()
    and d.round_no=(p->>'nextRoundNo')::int and d.round_date=(p->>'nextRoundISO')::date
    and not mission_reminder.received(p,cfg->'rules',d.round_no::text,d.name)
    and exists(select 1 from public.push_subscriptions ps where ps.endpoint=d.endpoint and ps.name=d.name));
end;
$$;

create or replace function public.mission_reminder_finish(p_lease uuid, p_status text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare changed boolean;
begin
  if p_status not in ('sent','expired','retry') then raise exception 'Invalid delivery status'; end if;
  update mission_reminder.delivery set status=case when p_status='retry' then 'pending' else p_status end,
    lease_until=now()+interval '1 minute', updated_at=now() where lease=p_lease and status='pending';
  changed := found;
  if changed and p_status='expired' then
    delete from public.push_subscriptions ps using mission_reminder.delivery d
      where d.lease=p_lease and ps.endpoint=d.endpoint;
  end if;
  return changed;
end;
$$;

revoke all on function public.mission_reminder_configure(jsonb), public.mission_reminder_jobs(boolean),
  public.mission_reminder_confirm(uuid),public.mission_reminder_finish(uuid,text) from public,anon,authenticated;
grant execute on function public.mission_reminder_configure(jsonb), public.mission_reminder_jobs(boolean),
  public.mission_reminder_confirm(uuid),public.mission_reminder_finish(uuid,text) to service_role;

create or replace function mission_reminder.tick()
returns bigint language plpgsql security definer set search_path = '' as $$
declare cfg jsonb; p jsonb; tee timestamptz;
begin
  select payload into p from public.jtfag_league where id=1;
  tee := mission_reminder.tee_at(p);
  if not mission_reminder.due(p,now()) then return null; end if;
  select decrypted_secret::jsonb into cfg from vault.decrypted_secrets where name='jtfag_mission_reminder';
  if cfg is null then return null; end if;
  if not exists(select 1 from public.push_subscriptions ps where cfg->'rules'->'roster' ? ps.name
    and not mission_reminder.received(p,cfg->'rules',p->>'nextRoundNo',ps.name)
    and not exists(select 1 from mission_reminder.delivery d where d.round_no=(p->>'nextRoundNo')::int
      and d.round_date=(p->>'nextRoundISO')::date and d.name=ps.name and d.endpoint=ps.endpoint
      and (d.status in ('sent','expired') or d.lease_until > now()))) then return null; end if;
  return net.http_post(url:=(cfg->>'supabaseUrl')||'/functions/v1/mission-reminder',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(cfg->>'serviceKey'),
      'apikey',cfg->>'serviceKey'),body:='{}'::jsonb,timeout_milliseconds:=10000);
end;
$$;
revoke all on all functions in schema mission_reminder from public,anon,authenticated;

select cron.schedule('jtfag-mission-reminder','* * * * *','select mission_reminder.tick();');
