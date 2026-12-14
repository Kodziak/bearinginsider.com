import type { CuratedIncident } from '@bearing/core';
import { ChevronDown, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { Avatar, CuratorMark } from '@/components/ui';
import { chainLabel, date, initials } from '@/lib/format';

const day = (iso: string) => date(`${iso}T00:00:00Z`);

const LINK = 'text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * One documented incident. Folded, it reads as a line in a timeline: date, title, two lines of
 * what happened and what it names. Open, impact and status sit side by side, then the names and
 * the sources.
 */
export function CuratedIncidentItem({
  i,
  nameOf,
  logoOf,
}: {
  i: CuratedIncident;
  nameOf: (slug: string) => string;
  /** Product mark by slug; initials when it returns null or is left out. */
  logoOf?: (slug: string) => string | null;
}) {
  const products = [
    ...i.productSlugs.map((s) => ({ slug: s, label: nameOf(s) })),
    ...i.morphoVaults.map((v) => ({ slug: v.slug, label: `${v.name} (${chainLabel(v.chainId)})` })),
  ];
  const named = [
    products.length ? plural(products.length, 'tracked product') : null,
    i.curators.length ? plural(i.curators.length, 'curator') : null,
    plural(i.sources.length, 'source'),
  ].filter(Boolean);
  return (
    <li className="border-t border-rule first:border-t-0">
      <details id={i.id} className="incident group scroll-mt-8">
        <summary className="-mx-2 grid cursor-pointer list-none grid-cols-[1fr_auto] gap-x-4 rounded-xl px-2 py-4 transition-colors duration-150 hover:bg-wash sm:grid-cols-[7.5rem_1fr_auto] [&::-webkit-details-marker]:hidden">
          <span className="col-span-2 text-[13px] text-muted tabular-nums sm:col-span-1 sm:pt-0.5">
            <time dateTime={i.date}>{day(i.date)}</time>
          </span>
          <span className="mt-1 min-w-0 sm:mt-0">
            <span className="block text-[16px] font-medium text-pretty text-ink">{i.title}</span>
            <span className="mt-1 line-clamp-2 text-[14px] leading-relaxed text-muted incident-open:hidden">
              {i.summary}
            </span>
            <span className="mt-1.5 block text-[12px] text-faint incident-open:hidden">
              {named.join(' · ')}
            </span>
          </span>
          <span
            aria-hidden
            className="mt-1 inline-flex size-8 items-center justify-center self-start rounded-full border border-rule text-muted transition-[rotate,color,border-color] duration-200 ease-(--ease-move) group-hover:border-s3 group-hover:text-ink sm:mt-0 incident-open:rotate-180"
          >
            <ChevronDown size={16} />
          </span>
        </summary>

        <div className="-mt-1 pb-6 sm:pl-[calc(7.5rem+1rem)]">
          <p className="text-[14px] leading-relaxed text-muted">{i.summary}</p>
          {i.dateNote ? (
            <p className="mt-2 text-[12px] text-faint">Date basis: {i.dateNote}</p>
          ) : null}

          <dl className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-wash p-4">
              <dt className="text-[12px] text-muted">Impact</dt>
              <dd className="mt-1 text-[14px] leading-relaxed text-ink">{i.impact}</dd>
            </div>
            <div className="rounded-xl bg-wash p-4">
              <dt className="text-[12px] text-muted">Status</dt>
              <dd className="mt-1 text-[14px] leading-relaxed text-ink">{i.status}</dd>
            </div>
          </dl>

          {products.length === 0 ? (
            <p className="mt-4 text-[13px] text-muted">
              Tracked products: none of the products we list is named in the sources, so there is no
              vault page to link.
            </p>
          ) : null}

          {products.length || i.curators.length ? (
            <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-[9rem_1fr]">
              {products.length ? (
                <>
                  <dt className="text-[13px] text-muted">Tracked products</dt>
                  <dd className="flex flex-wrap gap-x-3 gap-y-1">
                    {products.map((p) => (
                      <span key={p.slug} className="inline-flex items-center gap-1.5">
                        <Avatar
                          text={initials(p.label)}
                          src={logoOf?.(p.slug) ?? null}
                          tone="soft"
                          size={16}
                        />
                        <Link href={`/vaults/${p.slug}`} className={LINK}>
                          {p.label}
                        </Link>
                      </span>
                    ))}
                  </dd>
                </>
              ) : null}
              {i.curators.length ? (
                <>
                  <dt className="text-[13px] text-muted">Curators named</dt>
                  <dd className="flex flex-wrap gap-x-3 gap-y-1">
                    {i.curators.map((c) => (
                      <span key={c.name} className="inline-flex items-center gap-1.5">
                        <CuratorMark name={c.name} size={16} />
                        <Link
                          href={`/vaults?curator=${encodeURIComponent(c.name)}&all=1`}
                          className={LINK}
                        >
                          {c.name}
                        </Link>
                        {c.note ? <span className="text-muted"> ({c.note})</span> : null}
                      </span>
                    ))}
                  </dd>
                </>
              ) : null}
            </dl>
          ) : null}

          <ul className="mt-4 flex flex-col gap-1.5 text-[13px] sm:flex-row sm:flex-wrap sm:gap-x-4">
            {i.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {s.label}
                  <ExternalLink size={11} aria-hidden className="ml-1 inline align-baseline" />
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-faint">Verified {day(i.verifiedAt)}</p>
        </div>
      </details>
    </li>
  );
}

/** Vault page block: incidents naming this product, and a quieter note for curator-only mentions. */
export function CuratedForVault({
  direct,
  curatorOnly,
  curator,
}: {
  direct: CuratedIncident[];
  curatorOnly: { incident: CuratedIncident; note?: string }[];
  curator: string | null;
}) {
  if (direct.length === 0 && curatorOnly.length === 0) return null;
  return (
    <div className="mt-5">
      {direct.length > 0 ? (
        <>
          <h3 className="text-[13px] text-muted">Documented incidents ({direct.length})</h3>
          <ul className="mt-2">
            {direct.map((i) => (
              <li key={i.id} className="border-t border-rule py-3 text-[14px] first:border-t-0">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <p className="text-[12px] text-down">Documented incident</p>
                    <Link
                      href={`/incidents#${i.id}`}
                      className="mt-0.5 block text-[15px] font-medium text-ink hover:underline"
                    >
                      {i.title}
                    </Link>
                  </div>
                  <time
                    dateTime={i.date}
                    className="shrink-0 font-mono text-[12px] text-faint tabular-nums sm:pt-0.5"
                  >
                    {day(i.date)}
                  </time>
                </div>
                <p className="mt-0.5 text-[14px] text-muted">{i.status}</p>
                <p className="mt-1 text-[12px] text-faint">
                  Curated from public sources, verified {day(i.verifiedAt)}.
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {curatorOnly.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-1 text-[12px] text-muted">
          {curatorOnly.map(({ incident, note }) => (
            <li key={incident.id}>
              Curator {curator} was named in:{' '}
              <Link
                href={`/incidents#${incident.id}`}
                className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
              >
                {incident.title}
              </Link>
              {note ? ` (${note})` : ''}. The report does not list this vault as affected.
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
