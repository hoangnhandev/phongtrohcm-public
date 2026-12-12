import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ params, locals }) => {
  const env = locals.runtime?.env as { INDEXNOW_KEY?: string } | undefined;
  const key = env?.INDEXNOW_KEY?.trim();
  if (!key || params.key !== key) {
    return new Response('Not Found', { status: 404 });
  }
  return new Response(key, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
};
