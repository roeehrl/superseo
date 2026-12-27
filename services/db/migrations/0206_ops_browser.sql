-- The key that a page seals a sign-in secret to when it goes into a runner's vault. Chapter 24 sections 8 and 11.

-- `runners.public_key` proves who a runner is by a signature, and a key that signs opens no sealed box. So the
-- machine makes a second pair when it enrols and sends the public half of it too: an X25519 key of 32 bytes.
-- Empty: the machine has sent none yet, and nothing can be put into its vault.
alter table runners
  add column sealing_key bytea constraint runners_sealing_key_check check (octet_length(sealing_key) = 32);
comment on column runners.sealing_key is 'The public half of the X25519 key pair that opens its vault entries';

-- A reset of a sign-in: chapter 24 section 10, "deletes a cloud profile's file and key at once". A reset raises
-- `revision` and writes the same number here, so that no session that was copied before it can write its cookies
-- back. The profile holds cookies again only when its revision is higher than this one, whatever its state.
alter table browser_profiles
  add column reset_revision bigint not null default 0
    constraint browser_profiles_reset_revision_check check (reset_revision between 0 and revision);
comment on column browser_profiles.reset_revision is
  'The revision of its last reset. Nothing was written back since while the two are the same. 0: never reset';

-- Which of the profiles that lie on the cloud broker's volume have to go: their row is gone, or was reset and
-- nothing was written since. One whose sign-in is under way is left alone. The cloud broker serves every
-- organization and names what it holds, so no caller of one organization could ask.
create function app.cloud_profiles_to_forget(held uuid[]) returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select named.id from unnest(held) as named (id)
  where not exists (
    select from browser_profiles p
    where p.id = named.id and p.place = 'cloud'
      and (p.reset_revision = 0 or p.revision > p.reset_revision
        or exists (
          select from browser_sessions s
          where s.org_id = p.org_id and s.profile_id = p.id
            and s.state in ('starting', 'running', 'handoff', 'closing'))))
$$;
select app.expose('app.cloud_profiles_to_forget(uuid[])', 'superseo_api');
