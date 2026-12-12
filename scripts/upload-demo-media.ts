import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertStagingOnly, DEMO_MEDIA_ASSETS } from '@/db/seed-demo';

function parseArgs(argv: string[]) {
  let cliEnv: string | undefined;
  let remote = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--env' && argv[i + 1]) {
      cliEnv = argv[i + 1];
      i++;
    } else if (argv[i] === '--remote') {
      remote = true;
    }
  }
  return { cliEnv, remote };
}

const { cliEnv, remote } = parseArgs(process.argv.slice(2));
assertStagingOnly(process.env.APP_ENV, cliEnv);

const bucket = remote ? 'phongtrohcm-media-staging' : 'phongtrohcm-media';

for (const asset of DEMO_MEDIA_ASSETS) {
  const filePath = resolve(asset.sourceFile);
  if (!existsSync(filePath)) {
    throw new Error(`Missing demo image source file: ${filePath}`);
  }

  const args = [
    'wrangler',
    'r2',
    'object',
    'put',
    `${bucket}/${asset.r2Key}`,
    `--file=${filePath}`,
    '--content-type=image/webp',
    ...(remote ? ['--remote', '--env', 'staging'] : ['--local']),
  ];

  console.log(`Uploading ${asset.sourceFile} -> ${bucket}/${asset.r2Key}`);
  execFileSync('npx', args, { stdio: 'inherit' });
}

console.log(`Uploaded ${DEMO_MEDIA_ASSETS.length} demo images to ${bucket}.`);
