import Link from 'next/link';
import { AppShell } from '@/components/shell/app-shell';
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from '@/components/page-header';
import { Card } from '@/components/ui';

export default function NotFound() {
  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
        <Card className="px-4 py-16 text-center sm:px-7 sm:py-20">
          <p className="text-[22px] font-medium tracking-[-0.02em] text-ink">Nothing here</p>
          <p className="mx-auto mt-2 max-w-[388px] text-[14px] text-muted">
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
    </AppShell>
  );
}
