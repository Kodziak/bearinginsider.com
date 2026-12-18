import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocsBody, FileLink, List, Mono, P } from '@/components/docs/parts';
import { PageHeader } from '@/components/page-header';
import { API_LAUNCH_DATE, MCP_DOCS_ON, SDK_DOCS_ON, SDK_PACKAGE } from '@/lib/docs-flags';
import { pageMetadata } from '@/lib/seo';
import { API_PUBLIC } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'API changelog',
  description:
    'Changes to the BearingInsider API and MCP server: releases, deprecations and sunsets.',
  path: '/docs/api/changelog',
});

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

export default function ChangelogPage() {
  if (!API_PUBLIC) notFound();
  return (
    <>
      <PageHeader
        exports={false}
        title="API changelog"
        subtitle="Releases, deprecations and sunsets of the API"
      />
      <DocsBody>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Lagoon and Accountable terms read on-chain
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            <Mono>capacityUsed</Mono> and the access fields of Lagoon and Accountable rows are read
            from the contracts where we read them; <Mono>sources</Mono> says which. Additive only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Nest catalogue and TVL read on Plume
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            <Mono>nest.address</Mono>, <Mono>accountant</Mono> and <Mono>teller</Mono> are found
            on-chain. <Mono>nest.tvlSource</Mono> <Mono>on-chain</Mono> now also covers boring
            vaults. New fields: <Mono>nest.heldSource</Mono>, <Mono>nest.apiFetchedAt</Mono> (when
            the fields only Nest&apos;s API has were read) and{' '}
            <Mono>nest.onchain.sharesPostedBy</Mono>, <Mono>sharesPostedAt</Mono> and{' '}
            <Mono>supply</Mono>. <Mono>nest.fetchedAt</Mono> is now the time of our chain reads.{' '}
            <Mono>nest.apiListed</Mono> is false for a vault Nest&apos;s public list does not
            include and <Mono>nest.partner</Mono> names the firm in the token&apos;s name; six such
            vaults are added to <Mono>/v1/vaults</Mono>. Additive only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Morpho read on-chain
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            Morpho markets are listed from Morpho Blue&apos;s CreateMarket logs; a market&apos;s{' '}
            <Mono>createdAt</Mono> is that block&apos;s time and is tagged <Mono>on-chain</Mono>.
            Vault names, curators, fees (a V2 management fee left unset reads 0), timelock (for V2,
            the longest per-function timelock) and creation time are read from the contracts. A
            vault&apos;s <Mono>tvlUsd</Mono> carries its asset&apos;s price source. Share-price and
            TVL series stay withheld until their days before 5 December 2026 roll off. Additive
            only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Lagoon and Accountable read on-chain
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            Lagoon and Accountable rows read from the vault contracts have <Mono>dataSource</Mono>{' '}
            <Mono>on-chain</Mono>. Their <Mono>tvlUsd</Mono>, price history and returns are tagged{' '}
            <Mono>on-chain</Mono> and served, unless the asset is priced by CoinGecko or, for
            Lagoon, by Lagoon&apos;s own figure. <Mono>netApy</Mono> and <Mono>apyWindows</Mono>{' '}
            have <Mono>apySource</Mono> <Mono>share-price-30d</Mono> when the window was read
            on-chain; a Lagoon vault with under 7 days between valuations keeps{' '}
            <Mono>lagoon-api</Mono>. Incentives, Accountable&apos;s capacity and the provider totals
            in <Mono>/providers</Mono> stay <Mono>lagoon-api</Mono> or <Mono>accountable-api</Mono>{' '}
            and withheld. Additive only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Upshift and Ember read on-chain
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            On Upshift and Ember rows for vaults on Ethereum, Monad and Base (and Ember on Sui),{' '}
            <Mono>tvlUsd</Mono>, <Mono>netApy</Mono>, <Mono>apyWindows</Mono>, price history and
            returns, and Ember&apos;s <Mono>capacityUsed</Mono> are served when they were read
            on-chain. <Mono>sources</Mono> tags each one; the rest stays <Mono>upshift-api</Mono> or{' '}
            <Mono>ember-api</Mono> and withheld. Ember rows on Sui and Base, and Upshift rows on
            Base, also take <Mono>tvlUsd</Mono> from chain reads where the coin has a Chainlink USD
            price. Additive only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            A new provider, Blockhouse
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            <Mono>provider</Mono> has a new value, <Mono>blockhouse</Mono>: the Bedrock credit vault
            and its Royco Senior and Junior tranches on Ethereum, read on-chain. The tranches&apos;
            TVL is inside Bedrock&apos;s and counted once. Clients should accept provider values
            they do not know. No field was added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Kamino read on Solana
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            Kamino rows read on Solana have <Mono>dataSource</Mono> <Mono>on-chain</Mono> and{' '}
            <Mono>tvlUsd</Mono> tagged <Mono>on-chain</Mono>. <Mono>apySource</Mono> has a new
            value, <Mono>kamino-share-price</Mono>, used once 30 days of our own reads exist; until
            then the APY stays <Mono>kamino-api</Mono>. <Mono>incentives</Mono> and{' '}
            <Mono>incentivesRate</Mono> are tagged <Mono>on-chain</Mono> when the farm reward APY is
            our Solana read and Kamino states no vault incentive; otherwise <Mono>kamino-api</Mono>.
            Additive only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Euler figures read on-chain are public
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            Euler market and vault figures are read from the vault contracts and tagged{' '}
            <Mono>on-chain</Mono>, so they are returned instead of null. <Mono>apySource</Mono> has
            a new value, <Mono>euler-onchain</Mono>, and Euler market rows carry{' '}
            <Mono>meta.blockNumber</Mono>. Rewards, intrinsic yield and <Mono>liveSince</Mono> stay{' '}
            <Mono>euler-api</Mono> and withheld, and so do <Mono>totalApy</Mono>,{' '}
            <Mono>incentives</Mono> and <Mono>incentivesRate</Mono> that depend on them. A withheld{' '}
            <Mono>incentivesRate</Mono> is now null for every provider, as documented, where it was
            sometimes 0. Clients should accept apySource values they do not know.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Nest read on Plume
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            The vault detail&apos;s <Mono>nest</Mono> object gains <Mono>tvlSource</Mono> and{' '}
            <Mono>onchain</Mono> (share token, rate, base asset and its USD price, last rate update,
            fees, pause flags, <Mono>historyFrom</Mono>). Nest&apos;s <Mono>tvlUsd</Mono> is tagged{' '}
            <Mono>on-chain</Mono> for hub vaults, and <Mono>apySource</Mono> is{' '}
            <Mono>share-price-30d</Mono> when the window was read on Plume. Additive only.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            More prices read on-chain
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            A token&apos;s USD price can now come from a Chainlink feed read directly or from its
            deepest Uniswap v3 or Curve pool, named with the pool address. Both are tagged{' '}
            <Mono>on-chain</Mono>, so more Morpho USD amounts are returned instead of withheld. No
            field was added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Morpho market figures read on-chain are public
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            Morpho market rows are now licensed figure by figure. When the totals, fee and rates
            were read from Morpho Blue (every row while Morpho&apos;s API is unavailable), the token
            amounts, utilization, APYs, fee and block are tagged <Mono>on-chain</Mono> and returned
            instead of being withheld. USD amounts also carry the loan token&apos;s price source:
            Chainlink is <Mono>on-chain</Mono>, a CoinGecko price is <Mono>coingecko</Mono> and
            stays withheld. A collateral price is its market&apos;s oracle times the loan price.{' '}
            <Mono>createdAt</Mono> still comes from Morpho&apos;s API. No field was added or
            removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Every lending market in /markets
            <time dateTime="2026-12-18" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-18')}
            </time>
          </h2>
          <P>
            <Mono>/api/v1/markets</Mono>, <Mono>/api/v1/markets/{'{id}'}</Mono> and the MCP tools{' '}
            <Mono>list_markets</Mono> and <Mono>get_market</Mono> now cover every market the site
            lists. The <Mono>protocol</Mono> field has five new values: <Mono>aave</Mono> (Aave v3
            pools on Ethereum, with a <Mono>pool</Mono> key such as <Mono>aave-core</Mono>),{' '}
            <Mono>spark</Mono> (SparkLend), <Mono>compound</Mono> (Compound v3, one Comet),{' '}
            <Mono>euler</Mono> (Euler v2 vaults) and <Mono>curvance</Mono> (one lend token). Ids of
            Morpho and Tydro rows are unchanged. Euler figures come from Euler&apos;s Data API and
            are null and listed in <Mono>withheld</Mono> while its terms do not allow
            redistribution. Clients should accept protocol values they do not know. No field was
            added to or removed from the Morpho and Tydro rows.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            A new provider, Wildcat
            <time dateTime="2026-12-16" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-16')}
            </time>
          </h2>
          <P>
            <Mono>provider</Mono> has a new value, <Mono>wildcat</Mono>, and the licence list a new
            source, <Mono>wildcat-onchain</Mono>. Its credit markets on Ethereum and Plasma are read
            on-chain and appear in the vault endpoints, the overview totals and its history like any
            other product, so totals are higher from this date. Clients should accept provider and
            chain ids they do not know. No field was added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            A new provider, Pareto
            <time dateTime="2026-12-16" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-16')}
            </time>
          </h2>
          <P>
            <Mono>provider</Mono> has a new value, <Mono>pareto</Mono>. Its credit vaults on
            Ethereum are read on-chain and appear in the vault endpoints, the overview totals and
            its history like any other product, so totals are higher from this date. Clients should
            accept provider ids they do not know. No field was added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            A new provider: Curvance
            <time dateTime="2026-12-16" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-16')}
            </time>
          </h2>
          <P>
            <Mono>provider</Mono> has a new value, <Mono>curvance</Mono>. Its High Yield AUSD Earn
            vault is read on-chain and appears in the vault endpoints, the overview totals and its
            history like any other product, so totals are higher from this date. Curvance&apos;s
            lending markets are shown on the site only; the markets endpoint is unchanged. Clients
            should accept provider ids they do not know. No field was added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            A new provider, Concrete
            <time dateTime="2026-12-16" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-16')}
            </time>
          </h2>
          <P>
            <Mono>provider</Mono> has a new value, <Mono>concrete</Mono>. Its Earn V2 vaults on
            Ethereum, Arbitrum and Stable are read on-chain and appear in the vault endpoints, the
            overview totals and its history like any other product, so totals are higher from this
            date. Vaults whose deposit asset has no USD price we read are listed without a USD
            value. Clients should accept provider ids they do not know. No field was added or
            removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Tydro’s Euro pool
            <time dateTime="2026-12-16" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-16')}
            </time>
          </h2>
          <P>
            <Mono>/api/v1/markets</Mono> now lists the reserves of Tydro&apos;s second pool, Euro
            (EURC, PST, sUSDai and mGLOeuro), and the overview totals include them. Their ids start
            with the pool: <Mono>tydro-euro-</Mono> and the asset address. Ids of the Core pool stay{' '}
            <Mono>chainId:assetAddress</Mono>. No field was added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Seven new providers
            <time dateTime="2026-12-15" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-15')}
            </time>
          </h2>
          <P>
            <Mono>provider</Mono> has seven new values: <Mono>sky</Mono>, <Mono>ethena</Mono>,{' '}
            <Mono>spark</Mono>, <Mono>maple</Mono>, <Mono>fluid</Mono>, <Mono>circle</Mono> and{' '}
            <Mono>centrifuge</Mono>. Their savings tokens are read on-chain and appear in the vault
            endpoints, the overview totals and its history like any other product, so totals are
            higher from this date. Clients should accept provider ids they do not know. No field was
            added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Any provider in the incident and event filters
            <time dateTime="2026-12-14" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-14')}
            </time>
          </h2>
          <P>
            <Mono>/api/v1/incidents/curated</Mono>, <Mono>/api/v1/events</Mono> and the MCP tools{' '}
            <Mono>list_incidents</Mono> and <Mono>list_events</Mono> now take any provider id in{' '}
            <Mono>provider</Mono>, the same list the vault endpoints use (it was limited to{' '}
            <Mono>midas</Mono>, <Mono>accountable</Mono> and <Mono>morpho</Mono>). A curated
            incident&apos;s <Mono>providers</Mono> can name any of them, so clients should accept
            any provider id there. <Mono>/api/v1/events</Mono> no longer lists a NAV drop recorded
            in a price feed&apos;s first five rounds, which replaces a set-up value. No field was
            added or removed.
          </P>
        </article>
        <article className="border-b border-rule py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            Rate limits
            <time dateTime="2026-12-10" className="text-[15px] font-normal text-muted">
              {dateLabel('2026-12-10')}
            </time>
          </h2>
          <P>
            Without a key the limit is now 20 requests a minute per IP, the same on every endpoint
            and on the MCP server (it was 60 for standard endpoints, 20 for heavy ones and 120 for
            MCP). Existing keys keep their limits. No change to endpoints or responses.
          </P>
        </article>
        <article className="py-8">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
            v1.0.0
            <time dateTime={API_LAUNCH_DATE} className="text-[15px] font-normal text-muted">
              {dateLabel(API_LAUNCH_DATE)}
            </time>
          </h2>
          <P>
            Initial release of the public API, <Mono>/api/v1</Mono>. Read-only, free, no key needed.
          </P>
          <List>
            <li>
              Twelve data endpoints: vaults (list, detail, history, returns), markets (list, detail,
              Tydro reserve history), events, documented incidents, providers, overview and
              benchmarks, plus the{' '}
              <FileLink href="/api/v1/openapi.json">OpenAPI 3.1 document</FileLink>.
            </li>
            <li>
              Envelope <Mono>{'{ data, meta }'}</Mono> with <Mono>source</Mono>, <Mono>asOf</Mono>,{' '}
              <Mono>generatedAt</Mono> and <Mono>docs</Mono> on every response. Errors are{' '}
              <Mono>{'{ error: { code, message, issues? } }'}</Mono>.
            </li>
            <li>
              camelCase keys; rates as fractions; instants as ISO 8601 UTC; calendar days as{' '}
              <Mono>YYYY-MM-DD</Mono>; unknown values as <Mono>null</Mono>.
            </li>
            <li>
              Lists take <Mono>limit</Mono> (default 50, at most 500) and <Mono>offset</Mono>.
              History ranges are at most 730 days.
            </li>
            <li>
              Rate limits at release: 60 requests a minute (standard) and 20 (heavy) per IP without
              a key; 600 and 200 with a key. Responses are cached for 60 or 300 seconds.
            </li>
            {SDK_DOCS_ON ? (
              <li>
                TypeScript SDK <Mono>{SDK_PACKAGE}</Mono>, built on the same contract.
              </li>
            ) : null}
            {MCP_DOCS_ON ? (
              <li>
                Remote MCP server at <Mono>/mcp</Mono>, built on the same contract.
              </li>
            ) : null}
          </List>
        </article>
        <section className="border-t border-rule py-8">
          <h2 className="text-[18px] font-medium tracking-[-0.02em] text-ink">Policy</h2>
          <P>
            New endpoints, new keys, new optional parameters and new enum values can arrive within
            v1; clients must ignore keys they do not know. Breaking changes go to v2, and v1 stays
            up for at least six months after v2 ships. A deprecated endpoint gets{' '}
            <Mono>deprecation</Mono> and <Mono>sunset</Mono> response headers and an entry on this
            page.
          </P>
        </section>
      </DocsBody>
    </>
  );
}
