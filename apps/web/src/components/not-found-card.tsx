import Link from 'next/link';
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from '@/components/page-header';
import { Card } from '@/components/ui';

/** The 404 card, without the app shell: routes under (app) already have one. */
export function NotFoundCard() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <Card className="px-4 py-16 text-center sm:px-7 sm:py-20">
        <p className="text-[22px] font-medium tracking-[-0.02em] text-ink">Nothing here</p>
        <p className="mt-2 text-[14px] text-muted">
          This page does not exist, or the product it pointed to is no longer tracked.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <Link href="/vaults" className={BUTTON_PRIMARY}>
            All vaults
          </Link>
          <Link href="/overview" className={BUTTON_SECONDARY}>
            Overview
          </Link>
        </div>
      </Card>
    </div>
  );
}
