import type { APIRoute } from 'astro';

const HTML = `<!DOCTYPE html>
<html lang="en">

<head>
    <meta property="zalo-platform-site-verification" content="KuE-AgMrP0qceU4NrhKn8IR4Yd_Aib4eDJCo" />
</head>

<body>
There Is No Limit To What You Can Accomplish Using Zalo!
</body>

</html>`;

export const GET: APIRoute = () =>
  new Response(HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
