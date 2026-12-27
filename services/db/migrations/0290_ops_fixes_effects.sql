-- What a change needs to know without asking anybody outside while its transaction is open, and what the trip
-- `sent_back` needs to count an item once. Chapter 20 section 3, chapter 21 section 8.2, chapter 28 section 2.4.

-- billing_paid: how the paid plan stood when the payment provider was read last: whether it ends with its period,
-- the last day that is paid for, whether nothing is paid for, and when that was read. `billing.apply`,
-- `billing.read` and `billing.period_end` write it. Empty: nobody has read it since the owner may have changed it
-- there, on the provider's own page.
alter table organizations
  add column billing_paid jsonb
    constraint organizations_billing_paid_check check (jsonb_typeof(billing_paid) = 'object');

-- missed_at: when the draft went to a person because of its checks, and counted for the standing approvals that it
-- is inside. One draft is one item, however often it is checked again after that.
alter table drafts add column missed_at timestamptz;
