import type { MetadataRoute } from 'next';
import { API_PUBLIC, METHODOLOGY_PUBLIC, SITE_URL } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // The docs under /docs are crawlable once the API is public; the endpoints and the MCP server never are.
      disallow: [
        '/api/',
        '/mcp',
        ...(API_PUBLIC ? [] : ['/docs/api']),
        ...(METHODOLOGY_PUBLIC ? [] : ['/methodology']),
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
