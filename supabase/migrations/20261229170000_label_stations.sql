-- Only the RPCs below can access station credentials, driver settings or label pixels.
create table private.label_stations(
  fingerprint text primary key check(fingerprint ~ '^[0-9a-f]{64}$'),
  title text not null check(length(title) between 1 and 60),
  seen timestamptz, devices text[] not null default '{}'
);
create table private.label_profiles(
  model text primary key check(model in ('sato','tsc')),
  mode64 text not null, enabled boolean not null default false
);
create table private.label_jobs(
  id uuid primary key, owner_id uuid not null, model text not null references private.label_profiles,
  created timestamptz not null default now(), station text, state text not null default 'waiting',
  pages jsonb, copies int not null
);
create index label_pending on private.label_jobs(model,created) where state='waiting';
alter table private.label_jobs enable row level security;
alter table private.label_profiles enable row level security;
alter table private.label_stations enable row level security;
revoke all on private.label_jobs,private.label_profiles,private.label_stations from public,anon,authenticated;

create function public.ilios_labels(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  role_name text := private.current_app_role();
  m text := args->>'model';
  n int;
  w int;
  page jsonb;
  j uuid;
begin
  if private.inspection_session_active() or coalesce(role_name,'') not in ('admin','seller') then raise exception 'Access denied'; end if;
  if action='status' then
    return jsonb_build_object(
      'profiles',(select jsonb_object_agg(model,jsonb_build_object('enabled',enabled,
        'online',exists(select from private.label_stations s where model=any(s.devices) and s.seen>now()-interval '25 seconds')))
        from private.label_profiles),
      'stations',case when role_name='admin' then (select jsonb_agg(to_jsonb(s) order by title) from private.label_stations s) end,
      'jobs',(select jsonb_agg(to_jsonb(t)) from (select id,model,copies,created,state from private.label_jobs
        where owner_id=auth.uid() or role_name='admin' order by created desc limit 10) t));
  elsif action='submit' then
    j := (args->>'id')::uuid;
    if not exists(select from private.label_profiles where model=m and enabled) or
       not exists(select from private.label_stations where m=any(devices) and seen>now()-interval '25 seconds')
       then raise exception 'Offline'; end if;
    w := case m when 'sato' then 3600 else 5760 end;
    n := 0;
    for page in select value from jsonb_array_elements(args->'pages') loop
      if coalesce((page->>'count')::int,0) not between 1 and 500 or
         coalesce(length(page->>'bits'),0)<>w*4/3 or page->>'bits' !~ '^[A-Za-z0-9+/]+$'
         then raise exception 'Invalid label'; end if;
      n := n+(page->>'count')::int;
    end loop;
    if n not between 1 and 500 then raise exception 'Invalid quantity'; end if;
    perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
    if (select count(*) from private.label_jobs where owner_id=auth.uid() and created>now()-interval '1 minute')>=15
      then raise exception 'Rate limit'; end if;
    insert into private.label_jobs(id,owner_id,model,pages,copies) values(j,auth.uid(),m,args->'pages',n)
      on conflict do nothing;
    return to_jsonb(j);
  elsif action='receipt' then
    return (select to_jsonb(state) from private.label_jobs where id=(args->>'id')::uuid and owner_id=auth.uid());
  elsif role_name='admin' then
    case action
      when 'pair' then insert into private.label_stations(fingerprint,title) values(args->>'key',trim(args->>'name'));
      when 'forget' then delete from private.label_stations where fingerprint=args->>'key';
      when 'toggle' then update private.label_profiles set enabled=(args->>'enabled')::boolean where model=m;
      else raise exception 'Invalid action';
    end case;
    return 'true';
  end if;
  raise exception 'Access denied';
end $$;

create function public.ilios_station(token text, action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  k text := encode(sha256(convert_to(token,'UTF8')),'hex');
  j private.label_jobs;
  ready text[];
begin
  if not exists(select from private.label_stations where fingerprint=k) then raise exception 'Unpaired'; end if;
  if action='profiles' then
    return (select jsonb_object_agg(model,mode64) from private.label_profiles);
  elsif action='poll' then
    ready := array(select model from private.label_profiles where (args->'devices') ? model);
    update private.label_stations set seen=now(),devices=ready where fingerprint=k;
    update private.label_jobs set state='expired',pages=null where state='waiting' and created<now()-interval '60 seconds';
    delete from private.label_jobs where created<now()-interval '7 days';
    select * into j from private.label_jobs where state='waiting' and model=any(ready)
      and model in (select model from private.label_profiles where enabled)
      order by created limit 1 for update skip locked;
    if found then
      update private.label_jobs set state='claimed',station=k,pages=null where id=j.id;
      return jsonb_build_object('id',j.id,'model',j.model,'pages',j.pages);
    end if;
  elsif action='finish' and args->>'state' in ('spooled','error') then
    update private.label_jobs set state=args->>'state' where id=(args->>'id')::uuid and station=k and state='claimed';
  else raise exception 'Invalid action';
  end if;
  return '{}'::jsonb;
end $$;
revoke all on function public.ilios_station(text,text,jsonb),public.ilios_labels(text,jsonb) from public,anon,authenticated;
grant execute on function public.ilios_station(text,text,jsonb) to anon;
grant execute on function public.ilios_labels(text,jsonb) to authenticated;
