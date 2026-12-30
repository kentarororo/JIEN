begin;

create table public.privacy_choices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  notice_version integer not null check (notice_version = 1),
  sync_allowed boolean not null,
  ai_allowed boolean not null check (not ai_allowed or sync_allowed),
  decided_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.privacy_choices enable row level security;
alter table public.privacy_choices force row level security;
revoke all on public.privacy_choices from anon, authenticated, public;
grant select on public.privacy_choices to authenticated;
create policy read_own_choices on public.privacy_choices for select to authenticated
  using ((select auth.uid()) = user_id);

-- Serialize decisions per account. A timed-out retry cannot overwrite a later withdrawal.
create function public.save_privacy_choices(
  p_user uuid, p_previous uuid, p_revision uuid, p_version integer,
  p_sync boolean, p_ai boolean, p_decided_at timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  current_choice public.privacy_choices;
begin
  if p_user is null or p_user is distinct from auth.uid() then
    raise insufficient_privilege;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text, 314));
  select * into current_choice from public.privacy_choices where user_id = p_user;
  if current_choice.revision = p_revision then
    if (current_choice.notice_version, current_choice.sync_allowed, current_choice.ai_allowed, current_choice.decided_at)
      is not distinct from (p_version, p_sync, p_ai, p_decided_at) then
      return p_revision;
    end if;
    return null;
  end if;
  if current_choice.revision is distinct from p_previous then return null; end if;
  insert into public.privacy_choices (user_id, revision, notice_version, sync_allowed, ai_allowed, decided_at)
    values (p_user, p_revision, p_version, p_sync, p_ai, p_decided_at)
    on conflict (user_id) do update set
      revision = excluded.revision, notice_version = excluded.notice_version,
      sync_allowed = excluded.sync_allowed, ai_allowed = excluded.ai_allowed,
      decided_at = excluded.decided_at, updated_at = now();
  -- Maintain the existing chat policy mirror without rewriting health fields
  -- or advancing the profile's client-side conflict clock.
  update public.users set ai_data_consent = p_ai,
    ai_data_consented_at = case when p_ai then p_decided_at else null end
    where id = p_user;
  return p_revision;
end;
$$;
revoke all on function public.save_privacy_choices(uuid,uuid,uuid,integer,boolean,boolean,timestamptz) from public, anon;
grant execute on function public.save_privacy_choices(uuid,uuid,uuid,integer,boolean,boolean,timestamptz) to authenticated;

do $$
declare
  target text;
  permission text;
begin
  foreach target in array array['users','exercises','workouts','sets','meals','food_items',
    'private_foods','nutrition_day_states','nutrition_targets','wellness_logs',
    'ai_conversations','ai_messages','notification_preferences']
  loop
    permission := 'exists (select 1 from public.privacy_choices c where c.user_id = (select auth.uid())
      and c.notice_version = 1 and c.sync_allowed'
      || case when target in ('ai_conversations','ai_messages') then ' and c.ai_allowed' else '' end || ')';
    execute format('create policy consent_insert on public.%I as restrictive for insert to authenticated with check (%s)', target, permission);
    execute format('create policy consent_update on public.%I as restrictive for update to authenticated using (%s) with check (%s)', target, permission, permission);
  end loop;
end;
$$;

commit;
