import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DocsBody, Code, LINK, List, Mono, P, Section, Table } from '@/components/docs/parts';
import { PageHeader } from '@/components/page-header';
import { LIMITS, PREMIUM_USD_MONTH } from '@/lib/api/limits';
import { SDK_DOCS_ON, SDK_PACKAGE } from '@/lib/docs-flags';
import { pageMetadata } from '@/lib/seo';
import { SITE_URL } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'TypeScript SDK for the BearingInsider API',
  description:
    'A typed TypeScript client for the BearingInsider API: install, quick start, every method, errors, retries and limits. Runs in Node, Bun, Deno, browsers and Workers.',
  path: '/docs/sdk',
});

const NAV = [
  { href: '#install', label: 'Install' },
  { href: '#quick-start', label: 'Quick start' },
  { href: '#methods', label: 'Methods' },
  { href: '#paging', label: 'Paging' },
  { href: '#errors', label: 'Errors and retries' },
  { href: '#limits', label: 'Limits' },
  { href: '#attribution', label: 'Attribution' },
];

const METHODS: [string, string, string][] = [
  ['bi.vaults.list(params?)', '/vaults', 'Vaults and products with their headline numbers.'],
  ['bi.vaults.get(slug)', '/vaults/{slug}', 'One vault with contracts, access and holders.'],
  ['bi.vaults.history(slug, params?)', '/vaults/{slug}/history', 'Daily price, TVL or flows.'],
  ['bi.vaults.returns(slug)', '/vaults/{slug}/returns', 'Returns over fixed windows.'],
  ['bi.markets.list(params?)', '/markets', 'Morpho markets and Tydro reserves.'],
  ['bi.markets.get(id)', '/markets/{id}', 'One market or reserve.'],
  ['bi.markets.history(id, params?)', '/markets/aave/{id}/history', 'Tydro reserve rate history.'],
  ['bi.events.list(params?)', '/events', 'Detected incidents and changes.'],
  ['bi.incidents.curated(params?)', '/incidents/curated', 'Documented incidents with sources.'],
  ['bi.providers.list(params?)', '/providers', 'Providers with TVL and curators.'],
  ['bi.overview(params?)', '/overview', 'Tracked TVL by provider, category and chain.'],
  ['bi.benchmarks(params?)', '/benchmarks', 'The 3-month T-bill and SOFR.'],
];

export default function SdkDocsPage() {
  if (!SDK_DOCS_ON) notFound();
  return (
    <>
      <PageHeader
        exports={false}
        title="TypeScript SDK"
        subtitle="A typed client for the API, with no runtime dependencies"
      />
      <DocsBody nav={NAV}>
        <Section id="install" title="Install">
          <Code label="Install command">{`npm install ${SDK_PACKAGE}`}</Code>
          <P>
            Also works with <Mono>pnpm add</Mono>, <Mono>yarn add</Mono> and <Mono>bun add</Mono>.
            The package ships ESM and CommonJS builds with type declarations. Types come from the
            same OpenAPI contract as the{' '}
            <Link href="/docs/api" className={LINK}>
              API docs
            </Link>
            .
          </P>
        </Section>

        <Section id="quick-start" title="Quick start">
          <Code label="Quick start">{`import { BearingInsider } from '${SDK_PACKAGE}';

const bi = new BearingInsider();

const { data, meta } = await bi.vaults.list({ provider: 'midas', sort: 'tvl', limit: 5 });
for (const v of data) console.log(v.slug, v.tvlUsd, v.netApy);
console.log(meta.source, meta.asOf);`}</Code>
          <P>
            Every call returns the full <Mono>{'{ data, meta }'}</Mono> envelope, so the source and
            the as-of time always travel with the number. Rates are fractions: <Mono>0.0642</Mono>{' '}
            is 6.42%.
          </P>
          <h3 className="mt-6 text-[16px] font-medium text-ink">Options</h3>
          <Code label="Client options">{`const bi = new BearingInsider({
  apiKey: process.env.BEARING_KEY, // optional, sent as x-api-key
  baseUrl: '${SITE_URL}',          // default
  timeoutMs: 15_000,               // per attempt
  maxRetries: 2,                   // after the first attempt
  fetch: customFetch,              // optional
});`}</Code>
        </Section>

        <Section id="methods" title="Methods">
          <P>
            Each method maps to one endpoint. Parameters are the endpoint&rsquo;s query parameters,
            plus an optional <Mono>signal</Mono> (an <Mono>AbortSignal</Mono>).
          </P>
          <Table
            caption="SDK methods"
            head={['Method', 'Endpoint', 'Returns']}
            rows={METHODS.map(([m, e, t]) => ({
              key: m,
              name: m,
              type: `GET ${e}`,
              text: t,
            }))}
          />
          <P>
            <Mono>bi.openapi()</Mono> fetches the OpenAPI document.
          </P>
        </Section>

        <Section id="paging" title="Paging">
          <P>
            Lists are paged: 50 rows by default, at most 500. <Mono>pages()</Mono> yields one
            envelope per page and <Mono>iterate()</Mono> yields single items, fetching the next page
            as needed (100 rows a page unless you set <Mono>limit</Mono>). Both exist on vaults,
            markets, events, incidents and providers.
          </P>
          <Code label="Paging example">{`for await (const v of bi.vaults.iterate({ provider: 'morpho' })) {
  console.log(v.slug, v.netApy);
}`}</Code>
        </Section>

        <Section id="errors" title="Errors and retries">
          <P>
            Every failure throws <Mono>BearingInsiderError</Mono> with <Mono>status</Mono> (0 when
            no response arrived), <Mono>code</Mono>, <Mono>message</Mono>, <Mono>issues</Mono> and{' '}
            <Mono>retryAfter</Mono>. The codes are the API&rsquo;s (<Mono>invalid_request</Mono>,{' '}
            <Mono>not_found</Mono>, <Mono>rate_limited</Mono>, <Mono>invalid_key</Mono>,{' '}
            <Mono>unavailable</Mono>, <Mono>internal_error</Mono>), plus <Mono>network_error</Mono>,{' '}
            <Mono>timeout</Mono> and <Mono>aborted</Mono> raised by the SDK.
          </P>
          <Code label="Error handling">{`import { BearingInsider, BearingInsiderError } from '${SDK_PACKAGE}';

try {
  await bi.vaults.get('no-such-vault');
} catch (e) {
  if (e instanceof BearingInsiderError && e.code === 'not_found') {
    // handle it
  } else throw e;
}`}</Code>
          <P>
            The SDK retries <Mono>429</Mono> and 5xx answers and network failures with exponential
            backoff, up to <Mono>maxRetries</Mono> times, and waits for <Mono>retry-after</Mono>{' '}
            when the server sends it. Other errors are not retried.
          </P>
        </Section>

        <Section id="limits" title="Limits">
          <List>
            <li>Without a key: 20 requests a minute per IP, on every endpoint.</li>
            <li>
              Premium key, ${PREMIUM_USD_MONTH} a month: {LIMITS.standard.keyed} requests a minute,{' '}
              {LIMITS.heavy.keyed} on heavy endpoints. Pass it as <Mono>apiKey</Mono>.
            </li>
            <li>
              Heavy endpoints are vault detail, history, returns and Aave history. Answers are
              cached for 60 or 300 seconds, so repeating a call sooner returns the same data.
            </li>
            <li>In browsers, a key in your page source is public. Use a key only on a server.</li>
          </List>
        </Section>

        <Section id="attribution" title="Attribution">
          <P>
            Use is free. If you publish the data, credit it as{' '}
            <a href={SITE_URL} className={LINK}>
              Data: BearingInsider
            </a>{' '}
            with a link. Some third-party fields can be withheld, and <Mono>meta.attribution</Mono>{' '}
            names sources to credit; see{' '}
            <Link href="/docs/api#attribution" className={LINK}>
              licensing and attribution
            </Link>
            . The SDK returns facts with a source and an as-of time. It does not rate or recommend
            products, and nothing it returns is investment advice.
          </P>
        </Section>
      </DocsBody>
    </>
  );
}
