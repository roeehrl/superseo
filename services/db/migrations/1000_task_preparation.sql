-- Preparation can finish while a release is held. Keep it separate from owner notes and proof.
alter table tasks
  add column preparation text,
  add column prepared_at timestamptz,
  add constraint task_preparation_check check (
    (preparation is null) = (prepared_at is null) and length(preparation) <= 6000
  );
