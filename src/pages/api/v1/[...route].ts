import type { APIRoute } from 'astro';
import { apiApp } from '@/server/app';

export const ALL: APIRoute = async (context) => {
  const env = context.locals.runtime?.env;
  const ctx = context.locals.runtime?.ctx;
  return apiApp.fetch(context.request, env, ctx);
};
