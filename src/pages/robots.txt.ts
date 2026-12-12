import type { APIRoute } from 'astro';
import { getRobotsTxt, resolveAppEnv } from '@/lib/robots';

export const GET: APIRoute = ({ locals }) => {
  const appEnv = resolveAppEnv(locals.runtime?.env?.APP_ENV, process.env.APP_ENV);
  return new Response(getRobotsTxt(appEnv), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
};
