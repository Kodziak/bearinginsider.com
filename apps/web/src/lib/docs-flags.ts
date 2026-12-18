import { API_PUBLIC, SITE_URL } from '@/lib/site';

/**
 * Switches for the developer docs, in the same style as API_PUBLIC. While off, the page answers 404,
 * nothing links to it and it is left out of the sitemap and llms.txt. Both depend on API_PUBLIC:
 * the MCP server and the SDK are clients of the API.
 */
export const MCP_DOCS_PUBLIC = true;
export const SDK_DOCS_PUBLIC = false;

/** The flags with API_PUBLIC applied. Use these, not the raw constants. */
export const MCP_DOCS_ON = API_PUBLIC && MCP_DOCS_PUBLIC;
export const SDK_DOCS_ON = API_PUBLIC && SDK_DOCS_PUBLIC;

/** Placeholder: set to the real launch day (YYYY-MM-DD, UTC) when API_PUBLIC goes on. */
export const API_LAUNCH_DATE = '2026-12-08';

/** Legal text with the API, MCP and SDK section is dated from here (shown only when API_PUBLIC is on). */
export const TERMS_API_UPDATED = '15 December 2026';

export const MCP_URL = `${SITE_URL}/mcp`;
/** BearingInsider in Claude's connector directory: one click adds the MCP server to Claude. */
export const CLAUDE_CONNECTOR_URL = 'https://claude.ai/plugins/id/plugin_01LRoHuSY2NmZbsQJw3sfRHA';
export const SDK_PACKAGE = '@bearinginsider/sdk';
export const MCP_PACKAGE = '@bearinginsider/mcp';
/** The stdio package is not published yet. Flip when it is. */
export const MCP_STDIO_PUBLISHED = false;

export interface DocsTab {
  href: string;
  label: string;
}

/** The pages of the docs that are on, in nav order. Empty while API_PUBLIC is off. */
export function docsTabs(): DocsTab[] {
  if (!API_PUBLIC) return [];
  return [
    { href: '/docs/api', label: 'API' },
    ...(SDK_DOCS_ON ? [{ href: '/docs/sdk', label: 'SDK' }] : []),
    ...(MCP_DOCS_ON ? [{ href: '/docs/mcp', label: 'MCP server' }] : []),
    { href: '/docs/api/changelog', label: 'Changelog' },
  ];
}
