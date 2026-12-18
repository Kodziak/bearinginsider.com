import { PageHeader } from '../page-header';
import { Bone, TextBone } from '../skeleton';
import { CardHeader } from '../ui';
import { ON_GREY, RowBones, Sized, SizedCard, TextBlock } from './parts';

const HEAD = 'shrink-0 px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6';

/** A 15 px text line that stays visible on the page background. */
function GreyLine({ w, className = '' }: { w: string; className?: string }) {
  return (
    <span aria-hidden className={`flex h-[22px] items-center ${className}`}>
      <Bone className="h-3" style={{ ...ON_GREY, width: w }} />
    </span>
  );
}

/**
 * An address page while it loads: the header and the three cards. The address, balances and rows
 * are data; titles and the explanatory copy are static. Heights follow a holder with one position
 * and a full page of transfers; an address with no position is 120 px shorter at 390 and 20 to 50
 * px at wider sizes, and one with no transfers is far shorter below that.
 */
export function AddressSkeleton() {
  return (
    <>
      <PageHeader
        title="Address holdings"
        exports={false}
        subtitle={
          <Sized h={[65, 22, 23, 23]} inline>
            <GreyLine w="100%" />
            <GreyLine w="85%" className="sm:hidden" />
            <GreyLine w="45%" className="sm:hidden" />
          </Sized>
        }
      />
      <SizedCard label="Loading the total value" h={[662, 440, 409, 409]}>
        <div className="flex flex-wrap items-end justify-between gap-6 px-4 py-5 sm:px-5 lg:px-7 lg:py-6">
          <div>
            <div className="text-[13px] text-muted">Total value in tracked products</div>
            <Bone className="mt-2.5 h-8 w-40 sm:h-9" />
            <Bone className="mt-2.5 h-3 w-24" />
          </div>
          <p className="text-[13px] text-muted">
            Covers products BearingInsider tracks: Midas, Accountable, Avant and Atoma share tokens
            from indexed Transfer events, plus Morpho, Lagoon and Euler vault shares, Upshift, Nest
            Ember, Pareto, Concrete and Blockhouse share tokens, Wildcat market tokens, savings
            tokens (Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge, Curvance) and Tydro
            supplied balances read from the chain now (balanceOf). This is a read-only view of
            public chain data, not advice.
          </p>
        </div>
      </SizedCard>
      <SizedCard label="Loading positions" h={[491, 291, 255, 255]}>
        <Sized h={[239, 142, 126, 126]} className={HEAD}>
          <CardHeader
            title="Positions"
            subtitle="Value: indexed tokens = balance × the product’s TVL ÷ circulating tokens; Morpho, Lagoon and Euler = shares × share price in USD; Upshift = share of token supply × the TVL its API states; Nest = shares × Nest’s latest daily share price; Tydro = balance × oracle price. Minted and burned are tokens issued to or destroyed from this address; received and sent or redeemed are transfers with any other address, so balance = minted + received − burned − sent. APY is the product’s 30-day figure where we compute one, else the provider’s, with its method on the badge. Exit is the redemption term the vault list shows, with what it rests on."
          />
        </Sized>
        <RowBones n={2} h={[162, 126, 86, 68]} headH={45} cols={4} />
      </SizedCard>
      <SizedCard label="Loading transfers" h={[900, 600, 500, 500]}>
        <Sized h={[122, 103, 87, 87]} className={HEAD}>
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">Recent transfers</h2>
          <TextBone w="100%" size={13} className="mt-0.5" />
          <TextBone w="60%" size={13} className="sm:hidden" />
        </Sized>
        <RowBones n={11} h={[141, 64, 47, 47]} headH={45} cols={4} />
      </SizedCard>
      <TextBlock h={[72, 36, 36, 36]} lines={2} size={12} />
    </>
  );
}
