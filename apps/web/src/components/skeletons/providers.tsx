import { ArrowUpRight } from 'lucide-react';
import { providerLogo } from '@/lib/logos';
import { PROVIDER_ORDER, PROVIDERS } from '@/lib/providers';
import { Avatar } from '../ui';
import { Bone, TextBone } from '../skeleton';
import { PAD, SizedCard, type H4 } from './parts';

/** Loaded card height per provider, in PROVIDER_ORDER, at 390, 820, 1180 and 1440. */
const HEIGHTS: H4[] = [
  [516, 328, 319, 483],
  [520, 328, 319, 483],
  [590, 328, 344, 537],
  [614, 352, 344, 537],
  [663, 377, 368, 561],
  [540, 352, 344, 561],
  [613, 377, 368, 532],
  [593, 352, 344, 532],
];

/** The provider cards: name, role, link and description are static and render for real. */
export function ProvidersSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      {PROVIDER_ORDER.map((id, i) => {
        const p = PROVIDERS[id];
        return (
          <SizedCard
            key={id}
            label={`Loading ${p.name}`}
            h={HEIGHTS[i] ?? HEIGHTS[0]!}
            className={PAD}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-4">
                <Avatar
                  text={p.name.slice(0, 2)}
                  src={providerLogo(id)}
                  tone={id === 'midas' ? 'accent' : 'soft'}
                />
                <div>
                  <h2 className="text-[20px] font-medium tracking-[-0.01em]">{p.name}</h2>
                  <div className="text-[14px] text-muted">{p.role}</div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[14px] text-muted">
                {p.url.replace('https://', '')} <ArrowUpRight size={14} />
              </span>
            </div>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">{p.about}</p>
            <div aria-hidden className="mt-6 grid grid-cols-2 gap-2.5 min-[1180px]:grid-cols-4">
              {Array.from({ length: 4 }, (_, k) => (
                <span
                  key={k}
                  className="flex flex-col gap-2 rounded-2xl border border-rule px-4 py-3.5"
                >
                  <Bone className="h-3 w-20" />
                  <Bone className="h-6 w-24" />
                  <TextBone w={90} size={13} />
                </span>
              ))}
            </div>
          </SizedCard>
        );
      })}
    </div>
  );
}
