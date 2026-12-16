import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { Strategies } from '@/components/strategies/workspace';
import { Card, CardHeader } from '@/components/ui';
import { PAGE_HEADS } from '@/lib/page-heads';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  path: '/strategies',
  title: 'Strategy simulator',
  description:
    'Plan how to split an asset between vaults, lending markets, loans and loops. Net APY, interest, liquidation prices and free funds at today’s rates. No wallet.',
});

const LINK = 'text-accent hover:underline';

export default function StrategiesPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.strategies} exports={false} />
      <Strategies />
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="How it is counted" />
        <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-[14px] text-muted">
          <li>
            Places, rates and room come from the same data as{' '}
            <Link href="/routes" className={LINK}>
              By asset
            </Link>
            ,{' '}
            <Link href="/markets" className={LINK}>
              Markets
            </Link>{' '}
            and{' '}
            <Link href="/leveraged-yield" className={LINK}>
              Leveraged yield
            </Link>
            . Every step shows its source and its as-of date.
          </li>
          <li>
            Each rate is held for the whole period and compounded yearly. Vault APYs are past
            results, lending and borrowing rates are the rates now. Rewards are shown apart and
            never added.
          </li>
          <li>
            The plan opens at our prices. A deposit used as collateral keeps earning. Interest is
            added to the loan, so its LTV moves over time.
          </li>
          <li>
            The same plan in the past uses today’s amounts with the rates we stored: share prices
            for vaults, an average of the rates read over the period for markets. A period is left
            empty when one step has no rates that go back that far.
          </li>
          <li>
            Each loan is counted as its own position. On Aave style pools several loans of one
            account share their collateral, so the real liquidation price can differ.
          </li>
          <li>
            A strategy stays in this browser. A link carries the whole plan after the # sign, which
            browsers do not send to our server; anyone with the link can open a copy. For the past
            rates the page asks our server about the places in the plan, without the amounts.
          </li>
        </ul>
      </Card>
    </div>
  );
}
