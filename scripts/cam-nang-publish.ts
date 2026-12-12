/**
 * Cẩm nang publisher — `content/cam-nang/*.md` → D1 `articles` (+ covers to R2).
 *
 * There is no admin editor for articles (removed in PR #58): an agent authors
 * markdown with YAML frontmatter (schema: `src/lib/cam-nang-content.ts`) and
 * publishes with this script. See docs/handoff/CAM-NANG.md.
 *
 * Usage (from the repo root):
 *   pnpm cam-nang:publish -- --dry-run
 *   pnpm cam-nang:publish
 *   pnpm cam-nang:publish -- --only mau-cam-nang-khu-vuc-binh-thanh
 *   pnpm cam-nang:unpublish -- --slug mau-kinh-nghiem-thue-tro
 *
 * Staging / production (CLOUDFLARE_API_TOKEN lives ONLY on the VPS — see
 * docs/handoff/DEPLOY.md; copy content/, scripts/, src/, package.json,
 * wrangler.toml to the VPS checkout and run there):
 *   pnpm cam-nang:publish -- --env staging --remote
 *   pnpm cam-nang:publish -- --env staging --remote --dry-run
 *   pnpm cam-nang:publish -- --env staging --remote --only slug-a,slug-b
 *   pnpm cam-nang:unpublish -- --env staging --remote --slug slug-a
 *
 * Extra markdown dirs (e.g. e2e fixtures): repeat `--dir <path>`. The default
 * dir is `content/cam-nang` (top-level `*.md` only).
 *
 * Guards: `--env production` refuses fixture docs (`fixture: true`, `[MẪU]`
 * titles, "Nội dung mẫu để kiểm thử" bodies). A successful non-dry-run write
 * bumps `settings.cache_version` (global) so the edge HTML cache revalidates.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  EXISTING_MEDIA_KEY_RE,
  camNangDocSchema,
  isFixtureDoc,
  type CamNangDocFrontmatter,
  type ParsedCamNangDoc,
} from '@/lib/cam-nang-content';
import { ARTICLE_MIN_BODY_WORDS, countMarkdownWords } from '@/lib/cam-nang';
import { CACHE_VERSION_SETTINGS_KEY, parseCacheVersionState } from '@/lib/cache-version';

type CoverWidth = 480 | 960 | 1600;
const COVER_WIDTHS: CoverWidth[] = [480, 960, 1600];

// ---------------------------------------------------------------------------
// Frontmatter parsing (exported for unit tests)
// ---------------------------------------------------------------------------

/** Split `---\n<yaml>\n---\n<body>` and zod-validate the frontmatter. */
export function parseCamNangDoc(file: string, raw: string): ParsedCamNangDoc {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    throw new Error(`${file}: thiếu frontmatter YAML (file phải bắt đầu bằng khối --- ... ---).`);
  }
  let data: unknown;
  try {
    data = parseYaml(match[1]!);
  } catch (err) {
    throw new Error(`${file}: YAML frontmatter không đọc được — ${(err as Error).message}`);
  }
  const parsed = camNangDocSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const path = issue.path.length > 0 ? issue.path.join('.') : '(frontmatter)';
    throw new Error(`${file}: ${path}: ${issue.message}`);
  }
  return { file, frontmatter: parsed.data, bodyMd: match[2]!.trim() + '\n' };
}

function listMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    throw new Error(`Thư mục nội dung không tồn tại: ${dir}`);
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => join(dir, e.name))
    .sort();
}

function loadDocs(dirs: string[]): ParsedCamNangDoc[] {
  const docs: ParsedCamNangDoc[] = [];
  const seen = new Map<string, string>();
  for (const dir of dirs) {
    for (const file of listMarkdownFiles(dir)) {
      const doc = parseCamNangDoc(resolve(file), readFileSync(file, 'utf8'));
      const clash = seen.get(doc.frontmatter.slug);
      if (clash) {
        throw new Error(`Slug trùng nhau "${doc.frontmatter.slug}": ${clash} và ${doc.file}`);
      }
      seen.set(doc.frontmatter.slug, doc.file);
      docs.push(doc);
    }
  }
  if (docs.length === 0) {
    throw new Error(`Không tìm thấy file .md nào trong: ${dirs.join(', ')}`);
  }
  return docs;
}

// ---------------------------------------------------------------------------
// Wrangler subprocess helpers (same conventions as src/db/seed-geo.ts)
// ---------------------------------------------------------------------------

interface Targets {
  appEnv: 'local' | 'staging' | 'production';
  remote: boolean;
  dbName: string;
  bucket: string;
  baseArgs: string[];
}

function resolveTargets(cliEnv: string | undefined, remote: boolean): Targets {
  const appEnv = (cliEnv ?? process.env.APP_ENV ?? 'local') as Targets['appEnv'];
  if (appEnv !== 'local' && appEnv !== 'staging' && appEnv !== 'production') {
    throw new Error(`--env không hợp lệ: ${appEnv} (local | staging | production).`);
  }
  if (remote && appEnv === 'local') {
    throw new Error('--remote cần --env staging hoặc --env production.');
  }
  const dbName = appEnv === 'staging' ? 'phongtrohcm-db-staging' : 'phongtrohcm-db';
  const bucket = appEnv === 'staging' ? 'phongtrohcm-media-staging' : 'phongtrohcm-media';
  const envFlags = remote && appEnv !== 'local' ? ['--env', appEnv] : [];
  return { appEnv, remote, dbName, bucket, baseArgs: [...(remote ? ['--remote'] : ['--local']), ...envFlags] };
}

/** `wrangler d1 execute … --json --command` → first result set. */
function d1Query(targets: Targets, sql: string): Record<string, unknown>[] {
  const out = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', targets.dbName, ...targets.baseArgs, '--json', `--command=${sql}`],
    { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 }
  ).toString();
  const start = out.indexOf('[');
  const end = out.lastIndexOf(']');
  if (start === -1 || end === -1) {
    throw new Error(`wrangler d1 execute --json trả về kết quả không đọc được: ${out.slice(0, 400)}`);
  }
  const parsed = JSON.parse(out.slice(start, end + 1)) as { results?: Record<string, unknown>[] }[];
  return parsed[0]?.results ?? [];
}

function d1ExecuteFile(targets: Targets, sqlPath: string): void {
  execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', targets.dbName, ...targets.baseArgs, `--file=${sqlPath}`],
    { stdio: 'inherit' }
  );
}

/** r2 object get → dest file; null when the object does not exist. */
function r2Get(targets: Targets, key: string, dest: string): string | null {
  try {
    execFileSync(
      'npx',
      ['wrangler', 'r2', 'object', 'get', `${targets.bucket}/${key}`, `--file=${dest}`, ...targets.baseArgs],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
  } catch {
    return null;
  }
  return existsSync(dest) ? createHash('sha256').update(readFileSync(dest)).digest('hex') : null;
}

function r2Put(targets: Targets, key: string, filePath: string): void {
  execFileSync(
    'npx',
    [
      'wrangler',
      'r2',
      'object',
      'put',
      `${targets.bucket}/${key}`,
      `--file=${filePath}`,
      '--content-type=image/webp',
      ...targets.baseArgs,
    ],
    { stdio: 'inherit' }
  );
}

// ---------------------------------------------------------------------------
// SQL builders
// ---------------------------------------------------------------------------

const esc = (s: string) => `'${s.replace(/'/g, "''")}'`;
const escOrNull = (s: string | null | undefined) => (s ? esc(s) : 'NULL');
const AGENT_SENTINEL = 'agent:cam-nang-publish';

export interface UpsertPlan {
  id: string;
  slug: string;
  areaId: string | null;
  schoolId: string | null;
  coverKey: string;
  coverUploadKeys: string[];
  status: 'draft' | 'published';
  now: number;
}

export function buildArticleUpsertSql(plan: UpsertPlan, doc: ParsedCamNangDoc, related: {
  areas: string[];
  schools: string[];
}): string {
  const fm = doc.frontmatter;
  const now = plan.now;
  const lines: string[] = [];
  lines.push(
    `INSERT INTO articles (id, slug, title, excerpt, body_md, cover_r2_key, cover_alt, category, area_id, school_id, status, published_at, created_by, seo_title, seo_description, created_at, updated_at) VALUES (${esc(plan.id)}, ${esc(plan.slug)}, ${esc(fm.title)}, ${esc(fm.excerpt)}, ${esc(doc.bodyMd)}, ${esc(plan.coverKey)}, ${escOrNull(fm.cover_alt)}, ${esc(fm.category)}, ${escOrNull(plan.areaId)}, ${escOrNull(plan.schoolId)}, ${esc(plan.status)}, ${plan.status === 'published' ? now : 'NULL'}, ${esc(AGENT_SENTINEL)}, ${escOrNull(fm.seo_title)}, ${escOrNull(fm.seo_description)}, ${now}, ${now}) ON CONFLICT(slug) DO UPDATE SET title=excluded.title, excerpt=excluded.excerpt, body_md=excluded.body_md, cover_r2_key=excluded.cover_r2_key, cover_alt=excluded.cover_alt, category=excluded.category, area_id=excluded.area_id, school_id=excluded.school_id, status=excluded.status, published_at=CASE WHEN excluded.status='published' THEN COALESCE(articles.published_at, excluded.published_at) ELSE NULL END, seo_title=excluded.seo_title, seo_description=excluded.seo_description, updated_at=excluded.updated_at;`
  );
  lines.push(`DELETE FROM article_related WHERE article_id=${esc(plan.id)};`);
  for (const refId of related.areas) {
    lines.push(
      `INSERT INTO article_related (article_id, ref_kind, ref_id, created_at) VALUES (${esc(plan.id)}, 'area', ${esc(refId)}, ${now}) ON CONFLICT(article_id, ref_kind, ref_id) DO NOTHING;`
    );
  }
  for (const refId of related.schools) {
    lines.push(
      `INSERT INTO article_related (article_id, ref_kind, ref_id, created_at) VALUES (${esc(plan.id)}, 'school', ${esc(refId)}, ${now}) ON CONFLICT(article_id, ref_kind, ref_id) DO NOTHING;`
    );
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Cover handling
// ---------------------------------------------------------------------------

async function coverVariantBuffers(sourcePath: string): Promise<Map<CoverWidth, Buffer>> {
  // Exception to the static-import rule: sharp ships prebuilt libvips and is
  // installed only on the laptop build machine — the VPS checkout (no compiler,
  // no sharp) must be able to load this script for staging publishes that reuse
  // existing R2 covers, so the module is resolved only when a file cover needs
  // conversion.
  const { default: sharp } = await import('sharp');
  const out = new Map<CoverWidth, Buffer>();
  for (const width of COVER_WIDTHS) {
    const buf = await sharp(sourcePath)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    out.set(width, buf);
  }
  return out;
}

/**
 * Resolve the cover for one doc.
 * - Existing R2 media key (`l/…`, `a/…`): reuse as-is, no upload.
 * - Repo file: convert to WebP 480/960/1600 and upload under a deterministic
 *   key `a/{articleId}/{slug}-cover{-width}.webp`, skipping unchanged objects.
 */
async function resolveCover(
  targets: Targets,
  doc: ParsedCamNangDoc,
  articleId: string,
  dryRun: boolean
): Promise<{ coverKey: string; uploadKeys: string[] }> {
  const cover = doc.frontmatter.cover;
  if (EXISTING_MEDIA_KEY_RE.test(cover)) {
    return { coverKey: cover, uploadKeys: [] };
  }
  const sourcePath = resolve(cover);
  if (!existsSync(sourcePath)) {
    throw new Error(`${doc.file}: cover file không tồn tại: ${cover}`);
  }
  const base = `a/${articleId}/${doc.frontmatter.slug}-cover.webp`;
  const keys = COVER_WIDTHS.map((w) => `${base.slice(0, -'.webp'.length)}-${w}.webp`);
  if (dryRun) {
    return { coverKey: base, uploadKeys: keys };
  }

  const tmp = mkdtempSync(join(tmpdir(), 'cn-cover-'));
  try {
    const variants = await coverVariantBuffers(sourcePath);
    const uploadKeys: string[] = [];
    for (const width of COVER_WIDTHS) {
      const key = `${base.slice(0, -'.webp'.length)}-${width}.webp`;
      const localFile = join(tmp, `${width}.webp`);
      writeFileSync(localFile, variants.get(width)!);
      const localHash = createHash('sha256').update(variants.get(width)!).digest('hex');
      if (r2Get(targets, key, join(tmp, `remote-${width}.webp`)) !== localHash) {
        r2Put(targets, key, localFile);
        uploadKeys.push(key);
      }
    }
    return { coverKey: base, uploadKeys };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Cache bump (DEPLOY.md: SQL file, read current value first)
// ---------------------------------------------------------------------------

function bumpCacheVersion(targets: Targets): void {
  const rows = d1Query(
    targets,
    `SELECT value_json FROM settings WHERE key=${esc(CACHE_VERSION_SETTINGS_KEY)} LIMIT 1`
  );
  const state = parseCacheVersionState((rows[0]?.value_json as string | undefined) ?? null);
  const next = { global: state.global + 1, areas: state.areas };
  const outDir = resolve('.wrangler');
  mkdirSync(outDir, { recursive: true });
  const sqlPath = join(outDir, 'bump-cache-version-cam-nang.sql');
  writeFileSync(
    sqlPath,
    `-- cam-nang-publish: invalidate edge HTML cache\nUPDATE settings\nSET value_json = ${esc(JSON.stringify(next))},\n    updated_at = strftime('%s','now')\nWHERE key = 'cache_version';\n`,
    'utf8'
  );
  d1ExecuteFile(targets, sqlPath);
  console.log(`Bumped cache_version global ${state.global} → ${next.global} (${sqlPath})`);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

interface CliArgs {
  cliEnv: string | undefined;
  remote: boolean;
  dryRun: boolean;
  unpublish: boolean;
  slug: string | undefined;
  only: string[];
  dirs: string[];
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { cliEnv: undefined, remote: false, dryRun: false, unpublish: false, slug: undefined, only: [], dirs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--') continue; // pnpm passes its separator through verbatim
    if (a === '--env' && argv[i + 1]) {
      args.cliEnv = argv[++i];
    } else if (a === '--remote') {
      args.remote = true;
    } else if (a === '--dry-run') {
      args.dryRun = true;
    } else if (a === '--unpublish') {
      args.unpublish = true;
    } else if (a === '--slug' && argv[i + 1]) {
      args.slug = argv[++i]!.trim();
    } else if (a === '--only' && argv[i + 1]) {
      args.only.push(...argv[++i]!.split(',').map((s) => s.trim()).filter(Boolean));
    } else if (a === '--dir' && argv[i + 1]) {
      args.dirs.push(argv[++i]!);
    } else if (a === '--help' || a === '-h') {
      console.log('See the header comment in scripts/cam-nang-publish.ts and docs/handoff/CAM-NANG.md.');
      process.exit(0);
    } else {
      throw new Error(`Flag không nhận diện: ${a}`);
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const targets = resolveTargets(args.cliEnv, args.remote);

  // Unpublish mode: flip one slug back to draft.
  if (args.unpublish) {
    if (!args.slug) throw new Error('--unpublish cần --slug <slug>.');
    const rows = d1Query(targets, `SELECT id, slug, status FROM articles WHERE slug=${esc(args.slug)} LIMIT 1`);
    const row = rows[0];
    if (!row) {
      throw new Error(`Không tìm thấy bài viết với slug "${args.slug}" — không gỡ gì.`);
    }
    if (row.status === 'draft') {
      console.log(`"${args.slug}" đã ở trạng thái draft — không cần gỡ, không bump cache.`);
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    if (args.dryRun) {
      console.log(`DRY-RUN — sẽ gỡ xuất bản "${args.slug}" (id=${row.id}) → draft, published_at=NULL.`);
      return;
    }
    const outDir = resolve('.wrangler');
    mkdirSync(outDir, { recursive: true });
    const sqlPath = join(outDir, 'cam-nang-unpublish.sql');
    writeFileSync(
      sqlPath,
      `UPDATE articles SET status='draft', published_at=NULL, updated_at=${now} WHERE slug=${esc(args.slug)};\n`,
      'utf8'
    );
    d1ExecuteFile(targets, sqlPath);
    bumpCacheVersion(targets);
    console.log(`Đã gỡ xuất bản "${args.slug}" (draft, 404 công khai).`);
    return;
  }

  // Publish mode: load + validate all docs (fail fast on the first bad file).
  const dirs = [resolve('content/cam-nang'), ...args.dirs.map((d) => resolve(d))];
  const allDocs = loadDocs(dirs);
  let docs = allDocs;
  if (args.only.length > 0) {
    const bySlug = new Map(allDocs.map((d) => [d.frontmatter.slug, d]));
    const unknown = args.only.filter((s) => !bySlug.has(s));
    if (unknown.length > 0) {
      throw new Error(`--only chứa slug không tồn tại: ${unknown.join(', ')}`);
    }
    docs = args.only.map((s) => bySlug.get(s)!);
  }

  const fixtures = docs.filter(isFixtureDoc);
  if (targets.appEnv === 'production' && fixtures.length > 0) {
    throw new Error(
      `REFUSED: các bài sau là fixture ([MẪU]/fixture:true) và không bao giờ được publish lên production: ${fixtures
        .map((d) => d.frontmatter.slug)
        .join(', ')}`
    );
  }

  // Resolve area/school slugs against D1.
  const areaRows = d1Query(targets, 'SELECT id, slug FROM areas');
  const schoolRows = d1Query(targets, 'SELECT id, slug FROM schools');
  const areaBySlug = new Map(areaRows.map((r) => [String(r.slug), String(r.id)]));
  const schoolBySlug = new Map(schoolRows.map((r) => [String(r.slug), String(r.id)]));

  interface Resolved {
    doc: ParsedCamNangDoc;
    id: string;
    areaId: string | null;
    schoolId: string | null;
    relatedAreaIds: string[];
    relatedSchoolIds: string[];
    existed: boolean;
    alreadyPublished: boolean;
    words: number;
  }

  const slugs = docs.map((d) => esc(d.frontmatter.slug)).join(', ');
  const existingRows = slugs
    ? d1Query(targets, `SELECT id, slug, status FROM articles WHERE slug IN (${slugs})`)
    : [];
  const existingBySlug = new Map(existingRows.map((r) => [String(r.slug), r]));

  function refId(map: Map<string, string>, slug: string | undefined, kind: string, file: string): string | null {
    if (!slug) return null;
    const id = map.get(slug);
    if (!id) {
      throw new Error(
        `${file}: ${kind} slug "${slug}" không tồn tại trong D1. Ví dụ slug hợp lệ: ${[...map.keys()].slice(0, 5).join(', ')}…`
      );
    }
    return id;
  }

  const resolved: Resolved[] = [];
  for (const doc of docs) {
    const fm: CamNangDocFrontmatter = doc.frontmatter;
    const existing = existingBySlug.get(fm.slug);
    resolved.push({
      doc,
      id: (existing?.id as string | undefined) ?? `art_${fm.slug.replace(/-/g, '_').slice(0, 80)}`,
      areaId: refId(areaBySlug, fm.area, 'area', doc.file),
      schoolId: refId(schoolBySlug, fm.school, 'school', doc.file),
      relatedAreaIds: (fm.related_areas ?? []).map((s) => refId(areaBySlug, s, 'related_areas', doc.file)!),
      relatedSchoolIds: (fm.related_schools ?? []).map((s) => refId(schoolBySlug, s, 'related_schools', doc.file)!),
      existed: Boolean(existing),
      alreadyPublished: existing?.status === 'published',
      words: countMarkdownWords(doc.bodyMd),
    });
  }

  // Plan + covers (dry-run never uploads).
  console.log(
    `cam-nang-publish: env=${targets.appEnv}${targets.remote ? ' (remote)' : ' (local)'} dry-run=${args.dryRun} — ${docs.length} bài.`
  );
  const plans: { plan: UpsertPlan; doc: ParsedCamNangDoc; related: { areas: string[]; schools: string[] } }[] = [];
  const now = Math.floor(Date.now() / 1000);
  for (const r of resolved) {
    const { coverKey, uploadKeys } = await resolveCover(targets, r.doc, r.id, args.dryRun);
    const plan: UpsertPlan = {
      id: r.id,
      slug: r.doc.frontmatter.slug,
      areaId: r.areaId,
      schoolId: r.schoolId,
      coverKey,
      coverUploadKeys: uploadKeys,
      status: r.doc.frontmatter.status,
      now,
    };
    plans.push({ plan, doc: r.doc, related: { areas: r.relatedAreaIds, schools: r.relatedSchoolIds } });

    const words = r.words;
    const thinNote = words < ARTICLE_MIN_BODY_WORDS ? ` ⚠ THIN (<${ARTICLE_MIN_BODY_WORDS} từ → noindex)` : '';
    const coverNote = uploadKeys.length > 0 ? `upload ${uploadKeys.length} variants` : `reuse ${coverKey}`;
    const pubNote = r.doc.frontmatter.status === 'published'
      ? r.alreadyPublished
        ? 'published (giữ published_at cũ)'
        : 'published (đặt published_at=mới)'
      : 'draft';
    console.log(`• ${plan.slug} [${pubNote}] words=${words}${thinNote} cover=${coverNote} → id=${plan.id}`);
    if (r.relatedAreaIds.length + r.relatedSchoolIds.length > 0) {
      console.log(
        `  related: areas=${r.relatedAreaIds.join(',') || '-'} schools=${r.relatedSchoolIds.join(',') || '-'}`
      );
    }
  }

  if (args.dryRun) {
    console.log('DRY-RUN — không ghi D1/R2, không bump cache. Chạy lại không có --dry-run để ghi.');
    return;
  }

  const outDir = resolve('.wrangler');
  mkdirSync(outDir, { recursive: true });
  const sqlPath = join(outDir, 'cam-nang-publish.sql');
  writeFileSync(
    sqlPath,
    plans.map((p) => buildArticleUpsertSql(p.plan, p.doc, p.related)).join('\n') + '\n',
    'utf8'
  );
  d1ExecuteFile(targets, sqlPath);
  bumpCacheVersion(targets);
  console.log(`Xong: ${plans.length} bài đã upsert (${sqlPath}).`);
}

const isMain = process.argv[1]?.endsWith('cam-nang-publish.ts');
if (isMain) {
  main().catch((err) => {
    console.error(`LỖI: ${(err as Error).message}`);
    process.exit(1);
  });
}
