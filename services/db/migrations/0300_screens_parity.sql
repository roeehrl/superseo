-- The build's own record that the screen Operations shows. Chapter 18b section 4.3, chapter 26 section 3.

-- parity_passed_at: when the test that fails the build for a route without a line passed on the commit of this release
-- of the servers. Empty: the deploy did not say.
alter table releases
  add column parity_passed_at timestamptz
    constraint releases_parity_check check (parity_passed_at is null or kind = 'server');
