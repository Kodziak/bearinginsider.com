import { ChevronDown } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  DocsBody,
  Code,
  FileLink,
  H2,
  LINK,
  List,
  Mono,
  P,
  Section,
  Table,
} from '@/components/docs/parts';
import { ResponseFields } from '@/components/docs/schema-fields';
import { sdkSnippet } from '@/components/docs/sdk-snippets';
import { TryIt } from '@/components/docs/try-it';
import { PageHeader } from '@/components/page-header';
import { LIMITS, PREMIUM_USD_MONTH } from '@/lib/api/limits';
import { OPENAPI } from '@/lib/api/openapi';
import { SAMPLES } from '@/lib/api/samples';
import { MCP_DOCS_ON, MCP_URL, SDK_DOCS_ON, SDK_PACKAGE } from '@/lib/docs-flags';
import { pageMetadata } from '@/lib/seo';
import { API_PUBLIC, COMPANY, SITE_URL } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'API: free JSON data on tokenized yield',
  description:
    'Free JSON API for tokenized yield: vaults, history, returns, lending markets, incidents, T-bill and SOFR benchmarks. Every figure carries its source and as-of time.',
  path: '/docs/api',
});

interface Param {
  name: string;
  in: 'query' | 'path';
  required?: boolean;
  description: string;
  schema: {
    type?: string;
    enum?: unknown[];
    default?: unknown;
    minimum?: number;
    maximum?: number;
  };
}
interface Operation {
  summary: string;
  description?: string;
  parameters?: Param[];
}

/** Same anchors the API puts in meta.docs. */
const ANCHOR: Record<string, string> = {
  '/api/v1/vaults': 'vaults',
  '/api/v1/vaults/{slug}': 'vault',
  '/api/v1/vaults/{slug}/history': 'vault-history',
  '/api/v1/vaults/{slug}/returns': 'vault-returns',
  '/api/v1/markets': 'markets',
  '/api/v1/markets/{id}': 'market',
  '/api/v1/markets/aave/{id}/history': 'market-history',
  '/api/v1/events': 'events',
  '/api/v1/incidents/curated': 'curated-incidents',
  '/api/v1/providers': 'providers',
  '/api/v1/overview': 'overview',
  '/api/v1/benchmarks': 'benchmarks',
};

/** Heavy endpoints: vault detail, history, returns and Aave history. */
const HEAVY = new Set([
  '/api/v1/vaults/{slug}',
  '/api/v1/vaults/{slug}/history',
  '/api/v1/vaults/{slug}/returns',
  '/api/v1/markets/aave/{id}/history',
]);

const ENDPOINTS = Object.entries(OPENAPI.paths as Record<string, { get: Operation }>).map(
  ([path, v]) => ({ path, anchor: ANCHOR[path]!, op: v.get, sample: SAMPLES[path] }),
);

const typeOf = (p: Param) =>
  p.schema.enum ? p.schema.enum.join(' | ') : (p.schema.type ?? 'string');

function Endpoint({ e }: { e: (typeof ENDPOINTS)[number] }) {
  const params = e.op.parameters ?? [];
  return (
    <section id={e.anchor} className="scroll-mt-8 border-t border-rule py-8 first:border-t-0">
      <h3 className="text-[18px] font-medium tracking-[-0.02em] text-ink sm:text-[20px]">
        {e.op.summary}
      </h3>
      <p className="mt-2 flex items-start gap-2">
        <span className="mt-px shrink-0 rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[12px] font-medium text-accent">
          GET
        </span>
        <code className="font-mono text-[14px] break-all text-ink">{e.path}</code>
      </p>
      {e.op.description ? (
        <p className="mt-1 text-[15px] leading-relaxed text-muted">{e.op.description}</p>
      ) : null}
      <p className="mt-2 text-[13px] text-muted">
        Rate class: {HEAVY.has(e.path) ? 'heavy' : 'standard'}. Cached{' '}
        {HEAVY.has(e.path) ? '300' : '60'} seconds.
      </p>

      {params.length > 0 ? (
        <>
          <h4 className="mt-5 text-[14px] font-medium text-ink">Parameters</h4>
          <Table
            caption={`Parameters of ${e.path}`}
            head={['Parameter', 'Type', 'Description']}
            rows={params.map((p) => ({
              key: p.name,
              name: (
                <>
                  {p.name}
                  <span className="block font-sans text-[12px] text-faint">
                    {p.in === 'path' ? 'in path' : 'optional'}
                  </span>
                </>
              ),
              type: typeOf(p),
              text: (
                <>
                  {p.description}
                  {p.schema.default !== undefined && !p.description.includes('Default')
                    ? ` Default ${String(p.schema.default)}.`
                    : ''}
                </>
              ),
            }))}
          />
        </>
      ) : (
        <p className="mt-3 text-[14px] text-muted">No parameters.</p>
      )}

      <h4 className="mt-6 text-[14px] font-medium text-ink">Try it</h4>
      <TryIt
        path={e.path}
        origin={SITE_URL}
        sample={e.sample?.json}
        params={params.map((p) => ({
          name: p.name,
          in: p.in,
          required: p.required,
          description: p.description,
          enum: p.schema.enum?.map(String),
          default: p.schema.default === undefined ? undefined : String(p.schema.default),
        }))}
        initial={{
          ...Object.fromEntries(new URLSearchParams(e.sample?.query ?? '')),
          ...e.sample?.params,
        }}
      />
      {SDK_DOCS_ON ? <Code label={`SDK example for ${e.path}`}>{sdkSnippet(e.path)}</Code> : null}
      <details className="group mt-5 rounded-2xl border border-rule">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-[14px] font-medium text-ink [&::-webkit-details-marker]:hidden">
          Response fields
          <ChevronDown
            size={16}
            className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="px-4 pb-4">
          <ResponseFields path={e.path} />
        </div>
      </details>
    </section>
  );
}

const NAV = [
  { label: 'Guide' },
  { href: '#about', label: 'Overview' },
  { href: '#authentication', label: 'Authentication' },
  { href: '#rate-limits', label: 'Rate limits' },
  { href: '#caching', label: 'Caching' },
  { href: '#conventions', label: 'Conventions' },
  { href: '#errors', label: 'Errors' },
  { href: '#versioning', label: 'Versioning' },
  { href: '#attribution', label: 'Licensing and attribution' },
  { href: '#clients', label: SDK_DOCS_ON ? 'SDK and MCP' : 'MCP server' },
  { href: '#feeds', label: 'Feeds for agents' },
  { label: 'Endpoints' },
  ...ENDPOINTS.map((e) => ({
    href: `#${e.anchor}`,
    label: e.path.replace('/api/v1', ''),
    mono: true,
  })),
];

export default function ApiDocsPage() {
  if (!API_PUBLIC) notFound();
  return (
    <>
      <PageHeader
        exports={false}
        title="API"
        subtitle="Everything on BearingInsider as JSON. Free, read-only, no key needed. Every endpoint below has a console: fill the parameters and send a live request."
      />
      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 rounded-[20px] border border-rule bg-surface p-4 sm:p-5 lg:grid-cols-[minmax(0,1.3fr)_1fr_1fr_auto]">
        {[
          [
            'Base URL',
            <code key="b" className="font-mono text-[13px] wrap-anywhere">
              {SITE_URL}/api/v1
            </code>,
          ],
          ['Auth', `None needed. Premium key: $${PREMIUM_USD_MONTH} a month`],
          ['Rate limit', '20 requests a minute per IP'],
          [
            'Spec',
            <FileLink key="o" href="/api/v1/openapi.json">
              OpenAPI 3.1
            </FileLink>,
          ],
        ].map(([k, v], i) => (
          <div
            key={k as string}
            className={`flex min-w-0 flex-col gap-1 ${i === 0 ? 'max-lg:col-span-2' : ''}`}
          >
            <dt className="text-[12px] text-muted">{k}</dt>
            <dd className="text-[14px] text-ink">{v}</dd>
          </div>
        ))}
      </dl>

      <DocsBody nav={NAV}>
        <Section id="about" title="Overview">
          <P>
            The base URL is <Mono>{SITE_URL}</Mono>. Every endpoint is a <Mono>GET</Mono> returning
            JSON, with CORS open to any origin, so you can call it from a browser. The
            machine-readable description is{' '}
            <FileLink href="/api/v1/openapi.json">openapi.json</FileLink> (OpenAPI 3.1), generated
            from the same schemas that type the server.
          </P>
          <P>
            The API gives facts with a source and an as-of time. It does not rate, score or rank
            products by safety, and nothing in it is investment advice. Where a value is unknown it
            is <Mono>null</Mono>, never zero.
          </P>
          <h3 className="mt-5 text-[16px] font-medium text-ink">Freshness</h3>
          <P>
            Accountable, Morpho, Merkl and Tydro data are snapshots taken every hour; on-chain
            figures from our own indexer trail the chain by a few minutes (finalized blocks only);
            T-bill and SOFR update once a business day. <Mono>meta.asOf</Mono> is the time of the
            data behind a response, and vault summaries list each input with its own time under{' '}
            <Mono>meta.sources</Mono>.
          </P>
          <Code label="First request">{`curl "${SITE_URL}/api/v1/overview"`}</Code>
        </Section>

        <Section id="authentication" title="Authentication">
          <P>
            No key is needed. Without one, the per-IP limit below applies. The premium plan, $
            {PREMIUM_USD_MONTH} a month, gives you a key with higher limits. Send it in the{' '}
            <Mono>x-api-key</Mono> header, or as <Mono>?key=</Mono> when a client cannot set
            headers. Prefer the header: a key in a URL ends up in logs.
          </P>
          <Code label="Request with a key">{`curl -H "x-api-key: YOUR_KEY" "${SITE_URL}/api/v1/vaults?limit=10"`}</Code>
          <P>
            A key that does not exist or was revoked is answered with <Mono>401</Mono> and the code{' '}
            <Mono>invalid_key</Mono>; the request is not served as keyless. For a premium plan,
            write to{' '}
            <a href={`mailto:${COMPANY.email}`} className={LINK}>
              {COMPANY.email}
            </a>{' '}
            and say what you are building.
          </P>
        </Section>

        <Section id="rate-limits" title="Rate limits">
          <P>
            Without a key every endpoint shares one limit: 20 requests a minute per IP. That is
            enough to explore the data and to build on it at low volume.
          </P>
          <Table
            caption="Rate limits by plan"
            head={['Plan', 'Per minute', 'How to get it']}
            rows={[
              {
                key: 'free',
                name: 'free',
                type: '20 per IP',
                text: 'No key, no sign-up. Applies to every endpoint and to the MCP server.',
              },
              {
                key: 'premium',
                name: `premium, $${PREMIUM_USD_MONTH} a month`,
                type: `${LIMITS.standard.keyed} per key`,
                text: (
                  <>
                    ${PREMIUM_USD_MONTH} a month. {LIMITS.standard.keyed} requests a minute on
                    standard endpoints and on the MCP server, {LIMITS.heavy.keyed} on heavy ones
                    (vault detail, history, returns and Aave history). Keys are issued by hand:
                    write to{' '}
                    <a href={`mailto:${COMPANY.email}`} className={LINK}>
                      {COMPANY.email}
                    </a>
                    .
                  </>
                ),
              },
            ]}
          />
          <P>
            Over the limit the answer is <Mono>429</Mono> with the code <Mono>rate_limited</Mono>, a{' '}
            <Mono>retry-after</Mono> header in seconds and a <Mono>ratelimit-policy</Mono> header.
            Allowed requests carry <Mono>x-ratelimit-limit</Mono>. Data changes hourly at most, so
            polling more than once a minute buys you nothing; one call to <Mono>/vaults</Mono> with{' '}
            <Mono>limit=500</Mono> returns every product. Cached answers count against the limit
            too. We may throttle or block clients that abuse the service.
          </P>
        </Section>

        <Section id="caching" title="Caching">
          <P>
            Answers are cached at the edge: 60 seconds for lists and aggregates, 300 seconds for
            history, returns and vault detail. The <Mono>x-cache</Mono> header says <Mono>HIT</Mono>{' '}
            or <Mono>MISS</Mono>. If the data store is slow or down, the last good copy is served
            with <Mono>x-stale</Mono> set. The <Mono>key</Mono> parameter is not part of the cache
            key. Cache on your side too: <Mono>meta.generatedAt</Mono> tells you how old an answer
            is, and <Mono>meta.asOf</Mono> how old its data is.
          </P>
        </Section>

        <Section id="conventions" title="Conventions">
          <List>
            <li>
              Envelope:{' '}
              <Mono>
                {
                  '{ "data": …, "meta": { source, asOf, generatedAt, docs, attribution, withheld } }'
                }
              </Mono>
              . Lists add <Mono>total</Mono>, <Mono>limit</Mono> and <Mono>offset</Mono> to{' '}
              <Mono>meta</Mono>; <Mono>limit</Mono> defaults to 50 and is at most 500. History
              endpoints are not paged: they cover at most 730 days and report <Mono>from</Mono>,{' '}
              <Mono>to</Mono> and <Mono>count</Mono>.
            </li>
            <li>
              Keys are camelCase everywhere, in the response and in query parameters (
              <Mono>minTvl</Mono>, <Mono>sort=supplyApy</Mono>).
            </li>
            <li>
              Rates are fractions: <Mono>0.0642</Mono> is 6.42%. This holds for every APY, APR, fee,
              share, utilization, LTV, return and benchmark rate. The one exception is{' '}
              <Mono>Event.details</Mono>, the detector&rsquo;s own free-form evidence, which has
              keys such as <Mono>changePct</Mono>.
            </li>
            <li>
              A field names its kind: <Mono>netApy</Mono>, <Mono>baseApy</Mono>,{' '}
              <Mono>totalApy</Mono>, <Mono>supplyApy</Mono> are compounded APYs;{' '}
              <Mono>incentivesSupplyApr</Mono> and incentives with{' '}
              <Mono>unit: &quot;apr&quot;</Mono> are simple interest.
            </li>
            <li>
              Money is USD unless the name says otherwise (<Mono>tvlUsd</Mono>,{' '}
              <Mono>supplyAssets</Mono> is in token units). Instants are ISO 8601 UTC with
              milliseconds and end in <Mono>At</Mono>, or are <Mono>asOf</Mono>. Calendar days are{' '}
              <Mono>YYYY-MM-DD</Mono> in UTC.
            </li>
            <li>
              A key is never omitted: unknown or not applicable is <Mono>null</Mono>, and the
              description says when. Clients must ignore keys they do not know, because additive
              changes can come within v1.
            </li>
            <li>
              Ids: products by <Mono>slug</Mono> (<Mono>midas-mfone</Mono>); contracts and markets
              by <Mono>chainId:address</Mono>. Paths also accept the website form{' '}
              <Mono>chainId-address</Mono>.
            </li>
            <li>
              Unknown query parameters are ignored; invalid ones return 400. A query string over
              2048 bytes returns 414.
            </li>
            <li>
              Prefer a spreadsheet? <FileLink href="/vaults.csv">/vaults.csv</FileLink> has the
              headline fields of every vault.
            </li>
          </List>
        </Section>

        <Section id="errors" title="Errors">
          <P>
            Errors use the same JSON on every endpoint, with the matching HTTP status. Branch on{' '}
            <Mono>error.code</Mono>, not on the message.
          </P>
          <Table
            caption="Error codes"
            head={['Code', 'Status', 'Meaning']}
            rows={[
              [
                'invalid_request',
                '400',
                'A parameter is invalid, or a history range is longer than 730 days. issues lists each bad parameter.',
              ],
              ['invalid_key', '401', 'The key is unknown or was revoked.'],
              ['not_found', '404', 'No such vault, market or reserve.'],
              ['rate_limited', '429', 'Over the limit. Wait for retry-after seconds.'],
              [
                'unavailable',
                '503',
                'The data store is recovering. Retry after the retry-after header.',
              ],
              ['internal_error', '500', 'A fault on our side. Retry; tell us if it persists.'],
            ].map(([code, status, text]) => ({ key: code!, name: code, type: status, text }))}
          />
          <P>
            Also: <Mono>414</Mono> (<Mono>uri_too_long</Mono>) and <Mono>405</Mono> (
            <Mono>method_not_allowed</Mono>, anything but GET). A vault whose history is still being
            indexed is not an error: the response is <Mono>200</Mono> with <Mono>status</Mono> set
            to <Mono>backfilling</Mono>.
          </P>
          <Code label="Example error">{`curl "${SITE_URL}/api/v1/vaults?limit=0"

{
  "error": {
    "code": "invalid_request",
    "message": "limit: Too small: expected number to be >=1",
    "issues": [{ "param": "limit", "message": "Too small: expected number to be >=1" }]
  }
}`}</Code>
        </Section>

        <Section id="versioning" title="Versioning">
          <P>
            The version is in the path: <Mono>/api/v1</Mono>. Within v1 only additive changes
            happen: new endpoints, new keys, new optional parameters and new enum values. Breaking
            changes go to <Mono>/api/v2</Mono>, and v1 stays up for at least six months after v2
            ships. Deprecations are announced with <Mono>deprecation</Mono> and <Mono>sunset</Mono>{' '}
            response headers and in the{' '}
            <Link href="/docs/api/changelog" className={LINK}>
              changelog
            </Link>
            .
          </P>
        </Section>

        <Section id="attribution" title="Licensing and attribution">
          <P>
            Use is free. If you publish the data, credit it as{' '}
            <a href={SITE_URL} className={LINK}>
              Data: BearingInsider
            </a>{' '}
            with a link to <Mono>{SITE_URL}</Mono>.
          </P>
          <P>
            Most figures come from our own reading of public blockchains. Some come from third
            parties, whose terms differ: the U.S. Treasury (T-bill rates), the New York Fed (SOFR),
            Merkl (incentive rates) and the APIs of some providers. Where a source&rsquo;s terms do
            not let us pass a field on, the API withholds it: the value is <Mono>null</Mono>, the
            row&rsquo;s <Mono>withheld</Mono> names the source, and <Mono>meta.withheld</Mono> lists
            the sources left out of the response. <Mono>meta.attribution</Mono> is the list of lines
            to show when you use the data: always &ldquo;Data: BearingInsider&rdquo; with the link,
            plus one line for each third-party source whose figures are in the response. Pass them
            on when you publish a figure. Third-party logos and names belong to their owners. Read
            each source&rsquo;s own terms if you build something commercial on top. See also the{' '}
            <Link href="/terms#api" className={LINK}>
              terms
            </Link>
            .
          </P>
        </Section>

        <Section id="clients" title={SDK_DOCS_ON ? 'SDK and MCP' : 'MCP server'}>
          {SDK_DOCS_ON ? (
            <P>
              You do not have to write HTTP by hand. Every endpoint below shows its{' '}
              <Mono>{SDK_PACKAGE}</Mono> call next to the curl. See the{' '}
              <Link href="/docs/sdk" className={LINK}>
                SDK docs
              </Link>
              .
            </P>
          ) : null}
          {MCP_DOCS_ON ? (
            <P>
              AI agents can use the same data through the MCP server at <Mono>{MCP_URL}</Mono>. See
              the{' '}
              <Link href="/docs/mcp" className={LINK}>
                MCP docs
              </Link>
              .
            </P>
          ) : null}
        </Section>

        <div className="border-t border-rule">
          <div className="pt-8">
            <H2 id="endpoints">Endpoints</H2>
          </div>
          {ENDPOINTS.map((e) => (
            <Endpoint key={e.path} e={e} />
          ))}
        </div>

        <Section id="feeds" title="Feeds for agents and readers">
          <List>
            <li>
              <FileLink href="/llms.txt">/llms.txt</FileLink> and{' '}
              <FileLink href="/llms-full.txt">/llms-full.txt</FileLink>: a plain-text guide to the
              site and the full metric dictionary, for language models.
            </li>
            <li>
              <FileLink href="/incidents/feed.xml">/incidents/feed.xml</FileLink>: RSS 2.0 feed of
              detected events and documented incidents.
            </li>
            <li>
              <FileLink href="/api/v1/openapi.json">/api/v1/openapi.json</FileLink>: the OpenAPI 3.1
              document.
            </li>
          </List>
        </Section>
      </DocsBody>
    </>
  );
}
