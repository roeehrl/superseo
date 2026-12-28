-- The paid plan of an organization as NimerPay, which sells it, says that it stands (D47), and the one way of the main
-- role onto a plan. Chapter 20 section 3, chapter 27 sections 18 and 22. A plan is bought, changed and paid for on the
-- payment provider's page alone, so what is held here is a copy, and the plan follows from the copy and from nothing
-- else: no approval gives a plan any more, and no offer.
-- destructive

-- billing_state: the copy of the customer's state, with its `version` there. An event of the provider or a reading
-- replaces it, never a lower version. `gives` is the plan that it gives now, and `applied` the one that the
-- organization was put on because of it. Empty: it never was a customer.
-- billing_contact: who gets the provider's mail, as the membership and the hash of the address. Empty: nobody was
-- named here, or somebody else was named on the provider's page.
-- billing_paid, which it replaces, held what an earlier reading said of the end of the period.
-- billing_change keeps its column: what the owner approved, `pay`, `resume` or `end`, and how far it is.
-- billing_ref says that the organization is or was a customer there. It proves no plan.
alter table organizations drop column billing_paid;
alter table organizations
  add column billing_state jsonb
    constraint organizations_billing_state_check check (jsonb_typeof(billing_state) = 'object'),
  add column billing_contact jsonb
    constraint organizations_billing_contact_check check (jsonb_typeof(billing_contact) = 'object');

-- plan.assign, and what follows a new copy of the customer's state: puts the caller's organization on a plan and gives
-- it a copy of the plan's name and limits as they are now, so that a later change of the plan does not reach it before
-- the plan is assigned again (chapter 20). The main role reads the limits and never writes them. It gets its
-- organization on the plan that the copy gives, once the platform has saved that plan, because one that was never
-- saved has no limit at all. It gets it on Internal when there is a copy and it gives none. So the copy is written
-- first. A limit that the organization was given of its own stays, and so does plan_ends_on, which goes with the copy.
create or replace function app.assign_plan(new_plan text, limit_keys text[]) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if app.org_id() is null then
    raise exception 'A plan is assigned to one organization' using errcode = 'insufficient_privilege';
  end if;
  if not app.is_admin_app() and not exists (
    select from organizations o where o.id = app.org_id() and (
      (o.billing_state ->> 'gives' = new_plan
        and exists (select from platform_settings s where s.key = 'plan.' || new_plan))
      or (new_plan = 'internal' and o.billing_state is not null and o.billing_state ->> 'gives' is null))
  ) then
    raise exception 'The payment provider does not give this plan' using errcode = 'insufficient_privilege';
  end if;
  update organizations set plan = new_plan, plan_terms = (
    select jsonb_build_object('name', s.value -> 'name')
    from platform_settings s where s.key = 'plan.' || new_plan
  ) where id = app.org_id();
  delete from plan_limits where source = 'assigned' and org_id = app.org_id();
  insert into plan_limits (source, plan, org_id, key, value, set_by)
  select 'assigned', new_plan, app.org_id(), k.key, p.value, app.identity_id()
  from unnest(limit_keys) as k (key)
  left join plan_limits p on p.source = 'plan' and p.plan = new_plan and p.key = k.key;
end
$$;
