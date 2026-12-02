import { test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { readFile } from 'node:fs/promises';

const url = process.env.SUPABASE_DB_URL;
if (!url) throw new Error('SUPABASE_DB_URL is required for database security regression tests');
const db = postgres(url, { max: 1, onnotice: () => {} });
const zero = '00000000-0000-0000-0000-000000000000';
const rollback = new Error('rollback test transaction');
async function isolated(run: (sql: postgres.TransactionSql) => Promise<void>) {
  try {
    await db.begin(async sql => { await run(sql); throw rollback; });
  } catch (error) { if (error !== rollback) throw error; }
}
async function caller(sql: postgres.TransactionSql, id = zero) {
  await sql`SELECT set_config('request.jwt.claims', ${JSON.stringify({ role: 'authenticated', sub: id, email: 'claimed@example.test' })}, true)`;
}
async function temporaryGuard(sql: postgres.TransactionSql, name: string) {
  // The restricted test connection cannot use auth.role(). Run the deployed
  // guard body unchanged except for stubbing that one trusted auth helper.
  const [row] = await sql`SELECT pg_get_functiondef(p.oid) AS definition FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=${name}`;
  assert.ok(row);
  await sql.unsafe(row.definition.replace(`public.${name}()`, `pg_temp.${name}()`)
    .replaceAll('auth.role()', "(current_setting('request.jwt.claims', true)::jsonb ->> 'role')"));
}

test('cross-business alert runner is automation-only', async () => {
  const [row] = await db`SELECT has_function_privilege('authenticated', 'public.check_sla_breaches()', 'EXECUTE') AS user_allowed,
    has_function_privilege('anon', 'public.check_sla_breaches()', 'EXECUTE') AS anon_allowed,
    has_function_privilege('service_role', 'public.check_sla_breaches()', 'EXECUTE') AS automation_allowed`;
  assert.equal(row.user_allowed, false);
  assert.equal(row.anon_allowed, false);
  assert.equal(row.automation_allowed, true);
});

test('response targets enforce business membership before reading policies', async () => {
  const [row] = await db`SELECT pg_get_functiondef('public.get_effective_sla_targets(uuid,public.priority_level,public.channel_type)'::regprocedure) AS definition`;
  assert.match(row.definition, /NOT public\.is_business_member\(auth\.uid\(\), p_business_id\)/);
  assert.ok(row.definition.indexOf('Business access denied') < row.definition.indexOf('FROM public.sla_policies'));
});

test('owners may dismiss but cannot rewrite generated bundle scores', async () => {
  await isolated(async sql => {
    // Exercise the deployed trigger on a temporary fixture without granting
    // this test connection extra access to production business records.
    await sql`CREATE TEMP TABLE suggestion_fixture (score numeric, is_dismissed boolean)`;
    await temporaryGuard(sql, 'guard_bundle_suggestion_fields');
    await sql`CREATE TRIGGER guard BEFORE UPDATE ON suggestion_fixture FOR EACH ROW EXECUTE FUNCTION pg_temp.guard_bundle_suggestion_fields()`;
    await sql`INSERT INTO suggestion_fixture VALUES (17, false)`;
    await caller(sql);
    const [dismissed] = await sql`UPDATE suggestion_fixture SET is_dismissed = true RETURNING score, is_dismissed`;
    assert.equal(dismissed.is_dismissed, true);
    assert.equal(Number(dismissed.score), 17);
    await assert.rejects(sql.savepoint(async sp => {
      await sp`UPDATE suggestion_fixture SET score = 999`;
    }), (e: unknown) => (e as { message?: string }).message === 'Only suggestion dismissal can be changed');
  });
});

test('unverified email claims cannot reveal invitations (both selected findings)', async () => {
  await isolated(async sql => {
    const [row] = await sql`SELECT pg_get_functiondef('public.has_verified_invitation_email(text)'::regprocedure) AS definition`;
    assert.match(row.definition, /u\.id = auth\.uid\(\) AND u\.email_confirmed_at IS NOT NULL/);
    assert.match(row.definition, /i\.identity_data ->> 'email_verified' = 'true'/);
    assert.doesNotMatch(row.definition, /auth\.jwt\(\)/);
    const policies = await sql`SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='team_invitations' AND policyname='Verified recipients can view their invitations'`;
    assert.equal(policies.length, 1);
    assert.match(policies[0].qual, /has_verified_invitation_email/);
  });
});

test('applicants cannot insert accepted applications', async () => {
  await isolated(async sql => {
    await sql`CREATE TEMP TABLE application_fixture (status public.application_status)`;
    await temporaryGuard(sql, 'guard_job_application_initial_status');
    await sql`CREATE TRIGGER guard BEFORE INSERT ON application_fixture FOR EACH ROW EXECUTE FUNCTION pg_temp.guard_job_application_initial_status()`;
    await caller(sql);
    await sql`INSERT INTO application_fixture VALUES ('pending')`;
    await assert.rejects(sql.savepoint(async sp => {
      await sp`INSERT INTO application_fixture VALUES ('accepted')`;
    }), (e: unknown) => (e as { message?: string }).message === 'New applications must start pending');
  });
});

test('Telegram setup denies ordinary members but permits owners and admins', async () => {
  const source = await readFile('supabase/functions/telegram-connect/index.ts', 'utf8');
  const start = source.indexOf('    const { data: owner, error: ownerError }');
  const end = source.indexOf('    const token =', start);
  assert.ok(start > 0 && end > start);
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const authorize = new AsyncFunction('auth', 'input', 'corsHeaders', source.slice(start, end) + '\nreturn true;');
  for (const [owner, admin, allowed] of [[false, false, false], [true, false, true], [false, true, true]]) {
    const filters: Record<string, string> = {};
    const query = {
      select: () => query,
      eq: (key: string, value: string) => { filters[key] = value; return query; },
      maybeSingle: async () => ({ data: owner ? { id: zero } : null, error: null }),
    };
    const auth = { user: { id: 'caller' }, supabase: {
      from: (table: string) => { assert.equal(table, 'businesses'); return query; },
      rpc: async (name: string, args: { _user_id: string }) => {
        assert.equal(name, 'is_admin'); assert.equal(args._user_id, 'caller');
        return { data: admin, error: null };
      },
    } };
    const result = await authorize(auth, { data: { business_id: zero } }, {});
    assert.equal(filters.id, zero);
    assert.equal(filters.owner_id, 'caller');
    if (allowed) assert.equal(result, true);
    else assert.equal(result.status, 403);
  }
});

test.after(async () => { await db.end(); });