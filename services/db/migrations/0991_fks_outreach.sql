-- Foreign keys from the outreach tables (0110_outreach.sql) to the tables of other areas.

alter table mailboxes
  add constraint mailboxes_connection_fkey foreign key (org_id, connection_id)
    references connections (org_id, id) on delete set null (connection_id);

alter table leads
  add constraint leads_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint leads_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  add constraint leads_audience_fkey foreign key (org_id, audience_id)
    references audiences (org_id, id) on delete set null (audience_id);

alter table lead_facts
  add constraint lead_facts_capture_file_fkey foreign key (org_id, capture_file_id)
    references files (org_id, id) on delete set null (capture_file_id);

alter table sequences
  add constraint sequences_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  add constraint sequences_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  -- No action on delete: a released sequence never loses its approval.
  add constraint sequences_approval_fkey foreign key (org_id, approval_id) references approvals (org_id, id);

alter table mail_threads
  add constraint mail_threads_draft_fkey foreign key (org_id, draft_id)
    references drafts (org_id, id) on delete set null (draft_id),
  add constraint mail_threads_approval_fkey foreign key (org_id, approval_id)
    references approvals (org_id, id) on delete set null (approval_id);

alter table sequence_messages
  add constraint sequence_messages_link_fkey foreign key (org_id, link_id)
    references links (org_id, id) on delete set null (link_id);

alter table mail_messages
  add constraint mail_messages_body_file_fkey foreign key (org_id, body_file_id)
    references files (org_id, id) on delete set null (body_file_id);

alter table lead_events
  add constraint lead_events_run_fkey foreign key (org_id, run_id)
    references runs (org_id, id) on delete set null (run_id),
  add constraint lead_events_task_fkey foreign key (org_id, task_id)
    references tasks (org_id, id) on delete set null (task_id);

