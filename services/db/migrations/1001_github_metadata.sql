-- Exact settings confirmed by an administrator, and the result of the GitHub write.
alter table tasks add column repository_update jsonb;

-- Measured totals from a user-selected test folder. No file names or file contents.
alter table tasks add column folder_measurement jsonb;
