-- Foreign keys from the tables of 0050_drafts_approvals.sql to tables of other areas.
--
-- product.delete removes the drafts of a product, with their versions and checks. What went out, the yes it
-- left under and its link stay, with the product emptied (20 section 3).

alter table standing_approvals
  add constraint standing_approvals_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint standing_approvals_venue_fkey foreign key (venue_id) references venues (id),
  add constraint standing_approvals_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete set null (account_id),
  add constraint standing_approvals_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete set null (mailbox_id),
  add constraint standing_approvals_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);

alter table drafts
  add constraint drafts_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint drafts_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  add constraint drafts_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint drafts_venue_fkey foreign key (venue_id) references venues (id),
  add constraint drafts_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete set null (account_id),
  add constraint drafts_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete set null (mailbox_id),
  add constraint drafts_mail_thread_fkey foreign key (org_id, mail_thread_id)
    references mail_threads (org_id, id) on delete set null (mail_thread_id),
  add constraint drafts_lead_person_fkey foreign key (org_id, lead_person_id)
    references lead_people (org_id, id) on delete set null (lead_person_id);

alter table draft_versions
  add constraint draft_versions_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table guardrail_checks
  add constraint guardrail_checks_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint guardrail_checks_asset_fkey foreign key (org_id, asset_id)
    references assets (org_id, id) on delete cascade,
  add constraint guardrail_checks_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id);

alter table approvals
  add constraint approvals_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint approvals_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  add constraint approvals_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint approvals_venue_fkey foreign key (venue_id) references venues (id),
  add constraint approvals_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete set null (account_id),
  add constraint approvals_mailbox_fkey foreign key (org_id, mailbox_id)
    references mailboxes (org_id, id) on delete set null (mailbox_id),
  add constraint approvals_asked_run_fkey foreign key (org_id, asked_run_id)
    references runs (org_id, id) on delete set null (asked_run_id);

alter table placements
  add constraint placements_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint placements_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  add constraint placements_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint placements_venue_fkey foreign key (venue_id) references venues (id),
  add constraint placements_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete set null (account_id),
  add constraint placements_capture_fkey foreign key (org_id, capture)
    references files (org_id, id) on delete set null (capture);
create index placements_capture_idx on placements (org_id, capture) where capture is not null;

alter table links
  add constraint links_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete set null (product_id),
  add constraint links_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  add constraint links_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id),
  add constraint links_minted_run_fkey foreign key (org_id, minted_run_id)
    references runs (org_id, id) on delete set null (minted_run_id);
