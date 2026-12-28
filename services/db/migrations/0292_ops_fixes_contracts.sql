-- What an answer lacked: the place and the size of a lead (chapter 18a section 11.3), and the fact that a conversation
-- still needs (chapter 13 section 5.1).

-- city: where the lead sits, as a public page says it. people_count: how many work there, by such a page. Each has the
-- page that it was read from. Empty beside a value: a person here said it.
alter table leads
  add column city text constraint leads_city_check check (city <> ''),
  add column city_source_url text constraint leads_city_source_check
    check (city_source_url is null or city is not null),
  add column people_count integer constraint leads_people_count_check check (people_count > 0),
  add column people_count_source_url text constraint leads_people_count_source_check
    check (people_count_source_url is null or people_count is not null);

-- missing_fact: what the Listener lacked on the fact sheet for an honest answer. Without it the fit of the conversation
-- stays at 0.5 at most, and nobody would know what to add. Chapter 13 section 5.1, step 3.
alter table opportunities
  add column missing_fact text constraint opportunities_missing_fact_check check (missing_fact <> '');
