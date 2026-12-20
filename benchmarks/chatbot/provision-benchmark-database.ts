import { randomBytes } from 'node:crypto';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const databaseName = 'smart_classroom_benchmark';
const appRole = 'smart_classroom_benchmark_app';
const adminDatabaseName = 'smart_classroom';
const benchmarkEnvPath = path.resolve('.env.benchmark');
const benchmarkFileDirectory = path.resolve(
  path.dirname(process.cwd()),
  'smart-classroom-benchmark-private-ai-files',
);

const provisionerUrl = process.env.BENCHMARK_PROVISIONER_DATABASE_URL?.trim();
if (!provisionerUrl) {
  throw new Error('Set BENCHMARK_PROVISIONER_DATABASE_URL explicitly; DATABASE_URL is never used as a fallback.');
}

let adminUrl: URL;
try {
  adminUrl = new URL(provisionerUrl);
} catch {
  throw new Error('BENCHMARK_PROVISIONER_DATABASE_URL is not a valid PostgreSQL URL.');
}
const adminDatabase = decodeURIComponent(adminUrl.pathname.replace(/^\/+/, ''));
if (
  !['localhost', '127.0.0.1', '::1'].includes(adminUrl.hostname) ||
  (adminUrl.port && adminUrl.port !== '5432') ||
  adminDatabase !== adminDatabaseName
) {
  throw new Error('Provisioning is permitted only against the verified local smart_classroom PostgreSQL cluster.');
}

for (const outputPath of [benchmarkEnvPath]) {
  try {
    await access(outputPath);
    throw new Error(`Refusing to overwrite existing benchmark configuration: ${outputPath}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

const admin = new pg.Client({ connectionString: provisionerUrl });
await admin.connect();
let roleCreated = false;
let databaseCreated = false;
let envWritten = false;

const appPassword = randomBytes(36).toString('base64url');
const lecturerPassword = randomBytes(24).toString('base64url');
const studentPassword = randomBytes(24).toString('base64url');
const runtimeUrl = new URL(provisionerUrl);
runtimeUrl.username = appRole;
runtimeUrl.password = appPassword;
runtimeUrl.pathname = `/${databaseName}`;
runtimeUrl.search = '';
runtimeUrl.hash = '';

try {
  const identity = await admin.query(`
    SELECT current_database() AS database,
           current_user AS role,
           inet_server_addr()::text AS server_address,
           inet_server_port() AS server_port,
           current_setting('server_version_num') AS server_version_num,
           (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
           (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS can_create_database,
           to_regclass('public.smart_classroom_state')::text AS existing_application_state_table
  `);
  const identityRow = identity.rows[0];
  if (
    identityRow.database !== adminDatabaseName ||
    !identityRow.is_superuser ||
    !identityRow.can_create_database ||
    Number(identityRow.server_port) !== 5432 ||
    !identityRow.existing_application_state_table ||
    !String(identityRow.server_version_num).startsWith('16')
  ) {
    throw new Error('The active PostgreSQL server did not match the previously verified local source cluster.');
  }

  const target = await admin.query('SELECT datname FROM pg_database WHERE datname = $1', [databaseName]);
  if (target.rowCount !== 0) {
    throw new Error(`Target database ${databaseName} already exists; refusing to reuse or modify it.`);
  }
  const existingRole = await admin.query('SELECT rolname FROM pg_roles WHERE rolname = $1', [appRole]);
  if (existingRole.rowCount !== 0) {
    throw new Error(`Target role ${appRole} already exists; refusing to reuse or modify it.`);
  }

  await writeFile(benchmarkEnvPath, [
    `BENCHMARK_EXPECTED_DATABASE=${databaseName}`,
    `BENCHMARK_DATABASE_URL=${runtimeUrl.toString()}`,
    `BENCHMARK_AI_FILES_DIR=${benchmarkFileDirectory}`,
    'BENCHMARK_LECTURER_USERNAME=demo_lecturer_82dc6c',
    `BENCHMARK_LECTURER_PASSWORD=${lecturerPassword}`,
    'BENCHMARK_STUDENT_USERNAME=benchmark_student',
    `BENCHMARK_STUDENT_PASSWORD=${studentPassword}`,
    '',
  ].join('\n'), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  envWritten = true;

  await admin.query(
    `CREATE ROLE ${appRole} LOGIN PASSWORD '${appPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION`,
  );
  roleCreated = true;
  await admin.query(`CREATE DATABASE ${databaseName} OWNER ${appRole} TEMPLATE template0`);
  databaseCreated = true;
  await admin.query(`REVOKE ALL ON DATABASE ${databaseName} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${databaseName} TO ${appRole}`);

  const runtime = new pg.Client({ connectionString: runtimeUrl.toString() });
  await runtime.connect();
  try {
    const runtimeIdentity = await runtime.query(`
      SELECT current_database() AS database,
             current_user AS role,
             inet_server_addr()::text AS server_address,
             inet_server_port() AS server_port,
             (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
             (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS can_create_database
    `);
    const runtimeRow = runtimeIdentity.rows[0];
    if (
      runtimeRow.database !== databaseName ||
      runtimeRow.role !== appRole ||
      runtimeRow.is_superuser ||
      runtimeRow.can_create_database ||
      Number(runtimeRow.server_port) !== 5432
    ) {
      throw new Error('Benchmark runtime credentials failed the database/least-privilege identity check.');
    }
  } finally {
    await runtime.end();
  }

  const productionProbe = new pg.Client({
    connectionString: adminUrl.toString(),
    options: '-c default_transaction_read_only=on',
  });
  await productionProbe.connect();
  try {
    await productionProbe.query('BEGIN READ ONLY');
    await productionProbe.query(`SET ROLE ${appRole}`);
    const accessResult = await productionProbe.query(`
      SELECT has_table_privilege(current_user, 'public.smart_classroom_state', 'SELECT') AS can_read,
             has_table_privilege(current_user, 'public.smart_classroom_state', 'INSERT,UPDATE,DELETE') AS can_write,
             has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_in_public
    `);
    if (
      accessResult.rows[0].can_read ||
      accessResult.rows[0].can_write ||
      accessResult.rows[0].can_create_in_public
    ) {
      throw new Error('Benchmark role has privileges in the existing application database; refusing to proceed.');
    }
    await productionProbe.query('ROLLBACK');
  } finally {
    await productionProbe.end();
  }

  console.log(JSON.stringify({
    status: 'DATABASE_CREATED_AND_ISOLATION_CHECKED',
    target: {
      host: 'localhost',
      port: 5432,
      database: databaseName,
      serverVersionMajor: 16,
    },
    sourceDatabaseUntouched: adminDatabaseName,
    runtimeRole: appRole,
    runtimeRoleSuperuser: false,
    runtimeRoleCanCreateDatabase: false,
    runtimeRoleCanReadOrWriteProductionState: false,
    runtimeRoleCanCreateObjectsInProductionPublicSchema: false,
    benchmarkConfigWritten: true,
    benchmarkFileDirectory,
    credentialsPrinted: false,
  }, null, 2));
} catch (error) {
  if (databaseCreated) {
    const cleanup = new pg.Client({ connectionString: provisionerUrl });
    await cleanup.connect();
    try {
      await cleanup.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
    } finally {
      await cleanup.end();
    }
  }
  if (roleCreated) {
    await admin.query(`DROP ROLE ${appRole}`);
  }
  if (envWritten) {
    const { unlink } = await import('node:fs/promises');
    await unlink(benchmarkEnvPath);
  }
  throw error;
} finally {
  await admin.end();
}
