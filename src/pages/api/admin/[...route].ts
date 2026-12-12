import type { APIRoute } from 'astro';
import { adminApiApp } from '@/server/admin-api';

export const ALL: APIRoute = async (context) => {
  const env = context.locals.runtime?.env;
  const ctx = context.locals.runtime?.ctx;
  return adminApiApp.fetch(context.request, env, ctx);
};
