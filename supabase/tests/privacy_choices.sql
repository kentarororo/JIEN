-- Run on an isolated test database only.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000314');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000314';
do $$
declare
  owner_id uuid := auth.uid();
  grant_id uuid := gen_random_uuid();
  ai_id uuid := gen_random_uuid();
  revoke_id uuid := gen_random_uuid();
begin
  assert owner_id is not null;
  assert (select count(*) from pg_policies where schemaname='public'
    and policyname in ('consent_insert','consent_update') and permissive='RESTRICTIVE') = 26;
  update public.users set timezone='UTC' where id=owner_id;
  assert not found;
  begin
    insert into public.wellness_logs(user_id, kind) values (owner_id, 'check_in');
    raise exception 'accepted health record without permission';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_privacy_choices(gen_random_uuid(),null,grant_id,1,true,false,now());
    raise exception 'accepted another owner';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_privacy_choices(owner_id,null,grant_id,1,false,true,now());
    raise exception 'accepted AI without storage';
  exception when check_violation then null;
  end;
  assert public.save_privacy_choices(owner_id,null,grant_id,1,true,false,now()) = grant_id;
  assert public.save_privacy_choices(owner_id,null,grant_id,1,true,false,now()) = grant_id;
  update public.users set timezone='UTC' where id=owner_id;
  assert found;
  insert into public.wellness_logs(user_id, kind) values (owner_id, 'check_in');
  update public.users set ai_data_consent=true, ai_data_consented_at=now() where id=owner_id;
  begin
    insert into public.ai_conversations(user_id) values(owner_id);
    raise exception 'legacy flag unlocked AI without current consent';
  exception when insufficient_privilege then null;
  end;
  assert public.save_privacy_choices(owner_id,grant_id,ai_id,1,true,true,now()) = ai_id;
  insert into public.ai_conversations(user_id) values(owner_id);
  assert public.save_privacy_choices(owner_id,ai_id,revoke_id,1,false,false,now()) = revoke_id;
  assert public.save_privacy_choices(owner_id,null,grant_id,1,true,false,now()) is null;
  update public.users set timezone='UTC' where id=owner_id;
  assert not found;
  begin
    insert into public.wellness_logs(user_id, kind) values (owner_id, 'check_in');
    raise exception 'accepted health record without permission';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
