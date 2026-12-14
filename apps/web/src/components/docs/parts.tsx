import type { ReactNode } from 'react';
import { Card } from '@/components/ui';

export const LINK = 'text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink';

export function Code({ children, label }: { children: string; label: string }) {
  return (
    <pre
      aria-label={label}
      tabIndex={0}
      className="mt-2 overflow-x-auto overscroll-x-contain rounded-2xl bg-tile p-3 font-mono text-[13px] leading-relaxed text-ink sm:p-4"
    >
      {children}
    </pre>
  );
}

/** Link to a route handler (JSON, text, XML), not a page. */
export function FileLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    // oxlint-disable-next-line next/no-html-link-for-pages -- route handler, not a page
    <a href={href} className={LINK}>
      {children}
    </a>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <code className="rounded-lg bg-tile px-1.5 py-0.5 font-mono text-[13px]">{children}</code>;
}

export function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="scroll-mt-8 text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]"
    >
      {children}
    </h2>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[15px] leading-relaxed text-muted">{children}</p>;
}

export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-[15px] leading-relaxed text-muted">
      {children}
    </ul>
  );
}

/** A section of prose with a hairline above it (except the first). */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-rule py-8 first:border-t-0">
      <H2 id={id}>{title}</H2>
      {children}
    </section>
  );
}

/**
 * A simple table that fits its box: the second column drops below 480px of container width and its
 * facts fold into the first cell (the pattern of docs/DESIGN.md, Tables).
 */
export function Table({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: [string, string, string];
  rows: { key: string; name: ReactNode; type: ReactNode; text: ReactNode }[];
}) {
  return (
    <div className="@container mt-4">
      <table className="w-full text-left text-[14px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-rule text-muted">
            <th scope="col" className="py-2 pr-4 font-medium whitespace-nowrap">
              {head[0]}
            </th>
            <th
              scope="col"
              className="hidden py-2 pr-4 font-medium whitespace-nowrap @min-[480px]:table-cell"
            >
              {head[1]}
            </th>
            <th scope="col" className="py-2 font-medium">
              {head[2]}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-rule align-top last:border-0">
              <td className="min-w-[7.5rem] py-2 pr-4 font-mono text-[13px] wrap-anywhere text-ink">
                {r.name}
                <span className="block font-sans text-[12px] text-muted @min-[480px]:hidden">
                  {r.type}
                </span>
              </td>
              <td className="hidden py-2 pr-4 font-mono text-[13px] wrap-anywhere text-muted @min-[480px]:table-cell">
                {r.type}
              </td>
              <td className="py-2 wrap-anywhere text-muted">{r.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The page frame of every docs page: a card with a readable column and an optional side nav. */
export function DocsBody({
  nav,
  children,
}: {
  /** Items without href are group headings. */
  nav?: { href?: string; label: string; mono?: boolean }[];
  children: ReactNode;
}) {
  return (
    <div className={`mt-6 grid gap-10 sm:mt-8 ${nav ? 'xl:grid-cols-[220px_minmax(0,1fr)]' : ''}`}>
      {nav ? (
        <nav
          aria-label="On this page"
          className="hidden xl:sticky xl:top-24 xl:block xl:max-h-[calc(100dvh-128px)] xl:self-start xl:overflow-y-auto xl:pr-2"
        >
          <ul className="flex flex-col gap-0.5 text-[14px]">
            {nav.map((n) =>
              n.href ? (
                <li key={n.href}>
                  <a
                    href={n.href}
                    className={`block rounded-full px-2 py-1 text-muted transition-colors duration-150 hover:text-ink ${n.mono ? 'font-mono text-[13px]' : ''}`}
                  >
                    {n.label}
                  </a>
                </li>
              ) : (
                <li key={n.label} className="px-2 pt-4 pb-1 text-[12px] text-faint first:pt-0">
                  {n.label}
                </li>
              ),
            )}
          </ul>
        </nav>
      ) : null}
      <div className="min-w-0">
        <Card className="px-4 py-2 sm:px-6 lg:px-8">
          <div className="max-w-[740px]">{children}</div>
        </Card>
      </div>
    </div>
  );
}
