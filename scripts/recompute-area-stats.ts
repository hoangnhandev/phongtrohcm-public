import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildAreaStatsRecomputeSql } from '@/db/area-stats';

function parseCliArgs(argv: string[]) {
  let env: string | undefined;
  let remote = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--env' && argv[i + 1]) {
      env = argv[i + 1];
      i++;
    } else if (argv[i] === '--remote') {
      remote = true;
    }
  }
  return { env, remote };
}

const { env, remote } = parseCliArgs(process.argv.slice(2));

const outDir = resolve('.wrangler');
mkdirSync(outDir, { recursive: true });
const sqlPath = resolve(outDir, 'recompute-area-stats.sql');
writeFileSync(sqlPath, buildAreaStatsRecomputeSql(), 'utf8');

const dbName = env === 'staging' ? 'phongtrohcm-db-staging' : 'phongtrohcm-db';
const args = remote
  ? [
      'wrangler',
      'd1',
      'execute',
      dbName,
      '--remote',
      ...(env ? ['--env', env] : []),
      `--file=${sqlPath}`,
    ]
  : ['wrangler', 'd1', 'execute', dbName, '--local', `--file=${sqlPath}`];

execFileSync('npx', args, { stdio: 'inherit' });
console.log(`Area stats recompute complete (${remote ? `remote ${env ?? 'default'}` : 'local'}).`);
