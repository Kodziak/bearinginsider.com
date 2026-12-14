import { buildOpenApi } from '@bearing/core/api';
import { SITE_URL } from '@/lib/site';

/**
 * OpenAPI 3.1 description of /api/v1, generated from the zod schemas in @bearing/core/api (the
 * same ones that type the route builders). The docs page and /api/v1/openapi.json render this.
 * The committed copy is packages/core/openapi.json: run `bun run --cwd packages/core openapi`.
 */
export const OPENAPI = buildOpenApi(SITE_URL);
