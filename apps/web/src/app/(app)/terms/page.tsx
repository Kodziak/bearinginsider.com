import type { Metadata } from 'next';
import Link from 'next/link';
import { Contact, LegalPage } from '@/components/legal';
import { pageMetadata } from '@/lib/seo';
import { MCP_DOCS_ON, SDK_DOCS_ON, TERMS_API_UPDATED } from '@/lib/docs-flags';
import { API_PUBLIC, COMPANY } from '@/lib/site';

export const metadata: Metadata = pageMetadata({
  title: 'Terms of service',
  description: `The terms for using BearingInsider, a free read-only record of tokenized yield operated by ${COMPANY.name}.`,
  path: '/terms',
});

const A = 'text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink';

/** The API, MCP server and SDK section. Only shown while API_PUBLIC is on. */
const API_SECTION = {
  id: 'api',
  title: SDK_DOCS_ON ? 'API, MCP server and SDK' : 'API and MCP server',
  body: (
    <>
      <p>
        {SDK_DOCS_ON || MCP_DOCS_ON
          ? `We offer a read-only JSON API${MCP_DOCS_ON ? ', an MCP server' : ''}${SDK_DOCS_ON ? ' and a TypeScript SDK' : ''}`
          : 'We offer a read-only JSON API'}{' '}
        (together, the &ldquo;API&rdquo;), described in the{' '}
        <Link href="/docs/api" className={A}>
          documentation
        </Link>
        . These terms apply to it in addition to the rest of this page.
      </p>
      <ul>
        <li>
          <strong>Free use.</strong> You may use the API free of charge, within the limits below.
        </li>
        <li>
          <strong>Attribution.</strong> If you publish or pass on data from the API, you must credit
          it as &ldquo;Data: BearingInsider&rdquo; with a link to{' '}
          <Link href="/" className={A}>
            bearinginsider.com
          </Link>
          . Where a response names further sources to credit, credit them too.
        </li>
        <li>
          <strong>Fair use.</strong> The documentation lists the rate limits. Stay within them, and
          cache what you fetch. We may throttle or block traffic that is abusive or degrades the
          service for others, with or without notice.
        </li>
        <li>
          <strong>No warranty.</strong> The API is provided &ldquo;as is&rdquo;. Data may be wrong,
          incomplete or late, and the API may be down. Check a figure against its source before you
          rely on it.
        </li>
        <li>
          <strong>Not investment advice.</strong> Nothing the API returns is advice or a
          recommendation. It does not rate or rank products.
        </li>
        <li>
          <strong>Third-party data.</strong> Some data comes from third parties. We may withhold a
          field, or ask you to credit its source, where the owner&rsquo;s terms require it. Those
          owners&rsquo; terms apply to their data.
        </li>
        <li>
          <strong>Changes.</strong> We may change or end the API. We announce breaking changes and
          shutdowns in the{' '}
          <Link href="/docs/api/changelog" className={A}>
            changelog
          </Link>
          , and keep a replaced version available as the documentation says.
        </li>
        <li>
          <strong>Keys.</strong> API keys are personal to you. Do not share or resell them. We may
          revoke a key at any time, for example for abuse.
        </li>
      </ul>
    </>
  ),
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      updated={API_PUBLIC ? TERMS_API_UPDATED : undefined}
      summary={
        <ul>
          <li>BearingInsider is free and read-only. There are no accounts.</li>
          <li>Every number shows its source and when it was read.</li>
          <li>It is not advice, and we hold no one&rsquo;s assets.</li>
          <li>Data can be late or wrong: check the source before you act.</li>
        </ul>
      }
      sections={[
        {
          id: 'operator',
          title: 'Who runs BearingInsider',
          body: (
            <>
              <p>
                BearingInsider (the &ldquo;website&rdquo;) is operated by{' '}
                <strong>{COMPANY.name}</strong>, a limited liability company registered in Poland,
                NIP {COMPANY.nip} (&ldquo;we&rdquo;, &ldquo;us&rdquo;). You can reach us at{' '}
                <Contact />.
              </p>
              <p>
                These terms apply to everyone who uses the website (&ldquo;you&rdquo;). Using the
                website is free. By using it you accept these terms. You must be at least 18 years
                old.
              </p>
            </>
          ),
        },
        {
          id: 'service',
          title: 'What the website is',
          body: (
            <>
              <p>
                BearingInsider is an independent data aggregator for tokenized yield products:
                vaults, tokenized funds and lending markets. It reads public blockchains and the
                public APIs of product providers and shows the results, with the source and as-of
                time of each figure, plus records of incidents taken from public sources.
              </p>
              <p>
                There are no accounts. The service is provided electronically, starts when you open
                the website and ends when you leave it.
              </p>
              <p>
                BearingInsider is <strong>not</strong> a trading platform, exchange, broker or
                wallet. We do not hold, transfer or exchange crypto-assets, take orders, or arrange
                transactions. We do not provide crypto-asset services within the meaning of
                Regulation (EU) 2023/1114 (MiCA).
              </p>
            </>
          ),
        },
        {
          id: 'not-advice',
          title: 'Not advice',
          body: (
            <>
              <p>
                Everything on the website is for information only. Nothing on it is financial,
                investment, legal, tax or any other professional advice, or an offer, solicitation
                or recommendation to buy, sell or hold anything.
              </p>
              <p>
                We do not rate, score or rank products by quality, and the order of any list is not
                a recommendation. Yields change, and past yields do not indicate future results.
                Crypto-assets and on-chain products are volatile and can lose some or all of their
                value. Decisions you make are your own, at your own risk.
              </p>
            </>
          ),
        },
        {
          id: 'accuracy',
          title: 'Data and its limits',
          body: (
            <>
              <p>
                We try to show data accurately and to say where each figure comes from and when it
                was read. We cannot guarantee that it is accurate, complete or current. In
                particular:
              </p>
              <ul>
                <li>
                  provider APIs and on-chain sources can be delayed, change their methods or report
                  figures we cannot check;
                </li>
                <li>
                  our indexer can fall behind, and a figure can be shown after the state it
                  describes has changed;
                </li>
                <li>
                  documented incidents record what the cited public sources state; statements by a
                  party are labelled as such and are not verified by us.
                </li>
              </ul>
              <p>
                Before relying on any figure, check it against its source, which is linked or named
                beside it.
              </p>
            </>
          ),
        },
        {
          id: 'third-parties',
          title: 'Third-party products and links',
          body: (
            <p>
              The website describes and links to products, protocols, block explorers and websites
              run by others. We do not operate, control or endorse them and are not responsible for
              them, including for losses from smart contract failures, exploits, oracle errors,
              insolvency or a provider&rsquo;s actions.
            </p>
          ),
        },
        {
          id: 'use',
          title: 'Using the data',
          body: (
            <>
              <p>
                You may use the website and quote individual figures, for example in research,
                articles or posts, if you name BearingInsider as the source and link to the page.
              </p>
              <p>
                For data in bulk, use the files and feeds we publish (the{' '}
                <Link href="/vaults.csv" className={A}>
                  vaults CSV
                </Link>{' '}
                and the RSS feeds). Do not scrape the website at a rate that degrades it for others,
                try to break or bypass its security, or copy it to run a competing service. For
                commercial reuse of the data, write to us first.
              </p>
              <p>
                The website&rsquo;s design, software and compilations of data belong to us or are
                used under licence. Product names and logos belong to their owners and are shown to
                identify the products.
              </p>
            </>
          ),
        },
        ...(API_PUBLIC ? [API_SECTION] : []),
        {
          id: 'availability',
          title: 'Availability and requirements',
          body: (
            <p>
              You need an internet connection and a current web browser. We may change, suspend or
              stop any part of the website, including for maintenance, without notice. We do not
              promise that it will be available, uninterrupted or free of errors.
            </p>
          ),
        },
        {
          id: 'liability',
          title: 'Liability',
          body: (
            <>
              <p>
                To the extent permitted by law, we are not liable for any loss or damage arising
                from your use of the website or reliance on its data, including lost capital or
                profit.
              </p>
              <p>
                You are responsible for complying with the laws that apply to you, including
                sanctions and any local rules on crypto-assets. You may not use the website if you
                are subject to EU, UN or US sanctions.
              </p>
            </>
          ),
        },
        {
          id: 'consumers',
          title: 'Consumers',
          body: (
            <p>
              If you use the website as a consumer, nothing in these terms limits the rights that
              the law gives you and that cannot be excluded by contract. Any provision that would do
              so does not apply to you.
            </p>
          ),
        },
        {
          id: 'complaints',
          title: 'Complaints',
          body: (
            <p>
              You can send a complaint about the website to <Contact />. Please describe the
              problem, when it happened and what you expect. We reply by email within 14 days.
            </p>
          ),
        },
        {
          id: 'changes',
          title: 'Changes to these terms',
          body: (
            <p>
              We may change these terms for legal, regulatory or technical reasons. We publish the
              new version on this page with its date. Changes take effect 14 days after publication,
              unless the law requires an earlier change. If you keep using the website after that,
              the new terms apply.
            </p>
          ),
        },
        {
          id: 'law',
          title: 'Law and disputes',
          body: (
            <>
              <p>
                These terms are governed by Polish law, in particular the Civil Code and the Act on
                providing services by electronic means. If you are a consumer, this does not take
                away the protection of the mandatory law of the country where you live.
              </p>
              <p>
                Disputes with users who are not consumers go to the common court competent for our
                registered office. Consumers may also use out-of-court routes, such as a municipal
                or county consumer ombudsman (rzecznik konsumentów) or a consumer organisation.
              </p>
              <p>
                Read how we handle personal data in the{' '}
                <Link href="/privacy" className={A}>
                  privacy policy
                </Link>
                .
              </p>
            </>
          ),
        },
      ]}
    />
  );
}
