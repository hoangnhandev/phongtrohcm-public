export const STAGING_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n';

export const PRODUCTION_ROBOTS_TXT = [
  'User-agent: *',
  'Allow: /',
  'Disallow: /admin',
  'Disallow: /chu-nha/',
  'Disallow: /api/',
  'Disallow: /tai-khoan',
  'Disallow: /*?*',
  '',
  'Sitemap: https://phongtrohcm.com/sitemap.xml',
  '',
].join('\n');

export function resolveAppEnv(runtimeEnv?: string, processEnv?: string): string {
  if (runtimeEnv && runtimeEnv !== 'local') return runtimeEnv;
  return processEnv ?? runtimeEnv ?? 'local';
}

export function isStagingEnv(appEnv: string | undefined): boolean {
  return appEnv === 'staging';
}

export function getRobotsTxt(appEnv: string | undefined): string {
  return isStagingEnv(appEnv) ? STAGING_ROBOTS_TXT : PRODUCTION_ROBOTS_TXT;
}

export function getRobotsHeader(appEnv: string | undefined): string | null {
  return isStagingEnv(appEnv) ? 'noindex, nofollow' : null;
}
