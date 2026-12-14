import { OPENAPI_SITE_URL } from './generate-config';
import { buildOpenApi } from './openapi';

const file = new URL('../../openapi.json', import.meta.url);
await Bun.write(file, `${JSON.stringify(buildOpenApi(OPENAPI_SITE_URL), null, 2)}\n`);
console.log(`wrote ${file.pathname}`);
