-- Reversible TSPL engine configuration and calibration jobs for TSC TTP-244.
-- Existing stations without TSPL support continue receiving print jobs via Windows driver.

alter table private.label_profiles
  add column if not exists config jsonb not null default '{}'::jsonb;

alter table private.label_jobs
  add column if not exists kind text not null default 'print';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'label_jobs_kind_check'
      and conrelid = 'private.label_jobs'::regclass
  ) then
    alter table private.label_jobs
      add constraint label_jobs_kind_check check (kind in ('print','calibrate'));
  end if;
end $$;

create or replace function public.ilios_labels(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  role_name text := private.current_app_role();
  m text := args->>'model';
  n int;
  w int;
  page jsonb;
  j uuid;
  cfg jsonb;
  eng text;
  gap_mm numeric;
  pitch_mm numeric;
  spd numeric;
  dens int;
  sx int;
  sy int;
  dir int;
begin
  if private.inspection_session_active() or coalesce(role_name,'') not in ('admin','seller') then raise exception 'Access denied'; end if;
  if action='status' then
    return jsonb_build_object(
      'profiles',(select jsonb_object_agg(model,jsonb_build_object(
        'enabled',enabled,
        'online',exists(select from private.label_stations s where model=any(s.devices) and s.seen>now()-interval '25 seconds'),
        'config',config))
        from private.label_profiles),
      'stations',case when role_name='admin' then (select jsonb_agg(to_jsonb(s) order by title) from private.label_stations s) end,
      'jobs',(select jsonb_agg(to_jsonb(t)) from (select id,model,kind,copies,created,state from private.label_jobs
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
    insert into private.label_jobs(id,owner_id,model,kind,pages,copies) values(j,auth.uid(),m,'print',args->'pages',n)
      on conflict do nothing;
    return to_jsonb(j);
  elsif action='receipt' then
    return (select to_jsonb(state) from private.label_jobs where id=(args->>'id')::uuid and owner_id=auth.uid());
  elsif role_name='admin' then
    case action
      when 'pair' then insert into private.label_stations(fingerprint,title) values(args->>'key',trim(args->>'name'));
      when 'forget' then delete from private.label_stations where fingerprint=args->>'key';
      when 'toggle' then update private.label_profiles set enabled=(args->>'enabled')::boolean where model=m;
      when 'configure' then
        if m <> 'tsc' then raise exception 'Invalid model'; end if;
        cfg := coalesce(args->'config', '{}'::jsonb);
        eng := coalesce(cfg->>'engine', 'driver');
        if eng not in ('driver','tspl_gap','tspl_pitch') then raise exception 'Invalid engine'; end if;
        gap_mm := coalesce((cfg->>'gapMm')::numeric, 2.5);
        pitch_mm := coalesce((cfg->>'pitchMm')::numeric, 12.5);
        spd := coalesce((cfg->>'speed')::numeric, 2);
        dens := coalesce((cfg->>'density')::int, 10);
        sx := coalesce((cfg->>'shiftX')::int, 0);
        sy := coalesce((cfg->>'shiftY')::int, 0);
        dir := coalesce((cfg->>'direction')::int, 1);
        if gap_mm < 0.5 or gap_mm > 10 then raise exception 'Invalid gap'; end if;
        if pitch_mm < 8 or pitch_mm > 25 then raise exception 'Invalid pitch'; end if;
        if spd < 1.5 or spd > 5 then raise exception 'Invalid speed'; end if;
        if dens < 1 or dens > 15 then raise exception 'Invalid density'; end if;
        if sx < -80 or sx > 80 then raise exception 'Invalid shiftX'; end if;
        if sy < -40 or sy > 40 then raise exception 'Invalid shiftY'; end if;
        if dir not in (0,1) then raise exception 'Invalid direction'; end if;
        update private.label_profiles
        set config = jsonb_build_object(
          'engine', eng,
          'gapMm', round(gap_mm, 2),
          'pitchMm', round(pitch_mm, 2),
          'speed', round(spd, 1),
          'density', dens,
          'shiftX', sx,
          'shiftY', sy,
          'direction', dir
        )
        where model = m;
      when 'calibrate' then
        if m <> 'tsc' then raise exception 'Invalid model'; end if;
        if not exists(select from private.label_stations where m=any(devices) and seen>now()-interval '25 seconds')
          then raise exception 'Offline'; end if;
        j := gen_random_uuid();
        insert into private.label_jobs(id,owner_id,model,kind,pages,copies)
          values(j,auth.uid(),m,'calibrate','[]'::jsonb,0);
        return to_jsonb(j);
      else raise exception 'Invalid action';
    end case;
    return 'true';
  end if;
  raise exception 'Access denied';
end $$;

create or replace function public.ilios_station(token text, action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  k text := encode(sha256(convert_to(token,'UTF8')),'hex');
  j private.label_jobs;
  ready text[];
  supports_tspl boolean;
  cfg jsonb;
begin
  if not exists(select from private.label_stations where fingerprint=k) then raise exception 'Unpaired'; end if;
  if action='profiles' then
    return (select jsonb_object_agg(model,mode64) from private.label_profiles);
  elsif action='poll' then
    ready := array(select model from private.label_profiles where (args->'devices') ? model);
    supports_tspl := coalesce((args->>'tspl')::boolean, false);
    update private.label_stations set seen=now(),devices=ready where fingerprint=k;
    update private.label_jobs set state='expired',pages=null where state='waiting' and created<now()-interval '60 seconds';
    delete from private.label_jobs where created<now()-interval '7 days';
    select * into j from private.label_jobs
      where state='waiting' and model=any(ready)
        and (
          (kind='print' and model in (select model from private.label_profiles where enabled))
          or (kind='calibrate' and supports_tspl)
        )
      order by created limit 1 for update skip locked;
    if found then
      select config into cfg from private.label_profiles where model=j.model;
      update private.label_jobs set state='claimed',station=k,pages=null where id=j.id;
      return jsonb_build_object('id',j.id,'model',j.model,'kind',j.kind,'pages',j.pages,'config',coalesce(cfg,'{}'::jsonb));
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
