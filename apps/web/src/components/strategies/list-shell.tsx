import type { ReactNode } from 'react';
import { Bone } from '@/components/skeleton';
import { Card, CardHeader } from '@/components/ui';

/**
 * The card of the strategy list, drawn by the real list and by its placeholder (skeletons/
 * strategies.tsx), so both take the same box. Every row has one fixed height per card width
 * (`--plan-row-h`, globals.css), so the list is as tall as its number of plans and nothing else.
 */
export const LIST_COLUMNS = '@min-[860px]:grid-cols-[44px_minmax(0,1fr)_104px_136px_150px_168px]';
export const ROW_PAD = 'px-2 sm:px-3 lg:px-4';

export function ListShell({
  action,
  children,
  asOf,
}: {
  action: ReactNode;
  children: ReactNode;
  /** The oldest read behind the figures; null while they load. */
  asOf: string | null;
}) {
  return (
    <div className="@container">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Your strategies"
            subtitle="Kept in this browser, up to 50. Tick two or more to set them side by side"
          />
          {action}
        </div>
        <div
          aria-hidden
          className={`hidden gap-x-1 border-t border-rule bg-wash py-2.5 text-[13px] text-muted @min-[860px]:grid ${LIST_COLUMNS} ${ROW_PAD}`}
        >
          <span />
          <span className="pl-2">Strategy</span>
          <span className="text-right">Net APY</span>
          <span className="text-right">Earned in 365 days</span>
          <span className="text-right">Nearest liquidation</span>
          <span />
        </div>
        <ul className="plan-rows">{children}</ul>
        <div className="border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7">
          <p>
            Net APY and earnings are at today’s rates held for a year, in dollars, rewards not
            included. Sources are under Every step of each plan.
          </p>
          <p className="mt-1 min-h-[2lh]">
            {asOf === null ? (
              <Bone className="mt-1.5 h-3 w-[60%]" />
            ) : (
              `As of ${asOf}, the oldest read behind them.`
            )}
          </p>
        </div>
      </Card>
    </div>
  );
}
