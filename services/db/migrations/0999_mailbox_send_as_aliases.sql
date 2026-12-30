-- Allow a single Gmail connection to back multiple mailboxes rows (primary + verified sendAs aliases / Google Groups).
drop index if exists mailboxes_connection_idx;
create index mailboxes_connection_idx on mailboxes (org_id, connection_id) where state <> 'removed';
