'use client';

import { METRIC_GROUPS, METRICS, SOURCE_LABEL, type Metric } from '@bearing/core/metrics';
import { ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';

const haystack = (m: Metric) =>
  [m.label, m.id, m.definition, m.formula, m.unit, ...m.caveats, ...m.sources.map((s) => s.scope)]
    .join(' ')
    .toLowerCase();

/**
 * The metric dictionary: every entry collapsed to its name and one-line definition, a search box
 * over names, definitions, formulas and caveats, and open-all. A link to #<metric id> (the label
 * popovers use them) opens that entry, and search never hides it.
 */
export function Dictionary() {
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const [allOpen, setAllOpen] = useState(false);

  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!METRICS.some((m) => m.id === id)) return;
      setTarget(id);
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView();
      }
    };
    open();
    // After a client-side navigation the router writes the new URL after this page's effects
    // have run, so look at the hash once more on the next frame.
    const frame = requestAnimationFrame(open);
    window.addEventListener('hashchange', open);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', open);
    };
  }, []);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (m: Metric) => m.id === target || words.every((w) => haystack(m).includes(w));
  const count = METRICS.filter(shown).length;

  const toggleAll = () => {
    const next = !allOpen;
    setAllOpen(next);
    for (const m of METRICS) {
      const el = document.getElementById(m.id);
      if (el instanceof HTMLDetailsElement) el.open = next;
    }
  };

  return (
    <div className="mt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search metrics, for example TVL or utilization"
          aria-label="Search the metric dictionary"
          className="h-11 w-full min-w-0 rounded-full border border-rule bg-surface px-4 text-[16px] text-ink placeholder:text-faint sm:flex-1 md:text-[14px]"
        />
        <button
          type="button"
          onClick={toggleAll}
          aria-pressed={allOpen}
          className="h-11 shrink-0 rounded-full border border-rule bg-surface px-4 text-[14px] text-ink transition-[border-color,scale] duration-150 hover:border-s3 active:scale-[0.96]"
        >
          {allOpen ? 'Close all' : 'Open all'}
        </button>
      </div>
      <p className="mt-2 text-[13px] text-muted" aria-live="polite">
        {words.length
          ? `${count} of ${METRICS.length} metrics match`
          : `${METRICS.length} metrics in ${METRIC_GROUPS.length} groups`}
      </p>

      {METRIC_GROUPS.map((g) => {
        const ms = METRICS.filter((m) => m.group === g.id);
        const visible = ms.filter(shown);
        return (
          <section
            key={g.id}
            id={`group-${g.id}`}
            aria-labelledby={`group-${g.id}-title`}
            hidden={visible.length === 0}
            className="scroll-mt-24 pt-7 xl:scroll-mt-8"
          >
            <h3
              id={`group-${g.id}-title`}
              className="text-[19px] font-medium tracking-[-0.02em] text-ink"
            >
              {g.label}
            </h3>
            <p className="mt-1 text-[15px] text-muted">{g.blurb}</p>
            <div className="mt-3 border-t border-rule">
              {ms.map((m) => (
                <MetricEntry key={m.id} m={m} hidden={!shown(m)} />
              ))}
            </div>
          </section>
        );
      })}
      {words.length && count === 0 ? (
        <p className="mt-6 text-[15px] text-muted">
          No metric matches “{query}”. Try a shorter word.
        </p>
      ) : null}
    </div>
  );
}

function MetricEntry({ m, hidden }: { m: Metric; hidden: boolean }) {
  return (
    <details
      id={m.id}
      hidden={hidden}
      className="group scroll-mt-24 border-b border-rule xl:scroll-mt-8"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-4 py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-[16px] font-medium text-ink">{m.label}</span>
          <span className="mt-0.5 block text-[14px] leading-relaxed text-muted">
            {m.definition}
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden
          className="mt-1 shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
        />
      </summary>
      <div className="pb-6">
        <h4 className="mt-1 text-[13px] text-muted">Formula</h4>
        <pre className="mt-1 rounded-2xl bg-tile px-4 py-3 font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-ink">
          {m.formula}
        </pre>

        <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-0.5 text-[14px] sm:grid-cols-[auto_1fr] sm:gap-y-1">
          <dt className="text-muted">Unit</dt>
          <dd className="mb-1.5 text-ink sm:mb-0">{m.unit}</dd>
          {m.window ? (
            <>
              <dt className="text-muted">Window</dt>
              <dd className="mb-1.5 text-ink sm:mb-0">{m.window}</dd>
            </>
          ) : null}
        </dl>

        <h4 className="mt-5 text-[13px] text-muted">Sources</h4>
        <ul className="mt-1 flex flex-col gap-2 text-[14px] leading-relaxed">
          {m.sources.map((s) => (
            <li key={`${s.kind}-${s.scope}`}>
              <span className="font-medium text-ink">{s.scope}</span>
              <span className="text-muted"> · {SOURCE_LABEL[s.kind]}. </span>
              <span className="[overflow-wrap:anywhere] text-muted">{s.detail}</span>
            </li>
          ))}
        </ul>

        <h4 className="mt-5 text-[13px] text-muted">Caveats</h4>
        <ul className="mt-1 list-disc pl-5 text-[14px] leading-relaxed text-muted">
          {m.caveats.map((c) => (
            <li key={c} className="mt-1 first:mt-0">
              {c}
            </li>
          ))}
        </ul>
        <a
          href={`#${m.id}`}
          className="mt-4 inline-flex min-h-11 items-center text-[13px] text-muted underline decoration-s3 underline-offset-2 hover:text-ink sm:min-h-0"
        >
          Link to this definition
        </a>
      </div>
    </details>
  );
}
