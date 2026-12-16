-- Scale guardrail: stop a runaway browser query from holding a database
-- connection (and slowing every other user) at pilot traffic.
ALTER ROLE anon SET statement_timeout = '5s';
ALTER ROLE authenticated SET statement_timeout = '8s';
