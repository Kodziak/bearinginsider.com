'use client';

import { StableLabel } from '../stable-label';
import { Check, Copy, CornerDownLeft, LoaderCircle } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';

export interface TryParam {
  name: string;
  in: 'query' | 'path';
  required?: boolean;
  description: string;
  enum?: string[];
  default?: string;
}

interface Result {
  status: number;
  ms: number;
  bytes: number;
  headers: [string, string][];
  body: string;
}

/** Headers worth showing; the rest are transport noise. */
const SHOWN = ['content-type', 'x-cache', 'x-stale', 'x-ratelimit-limit', 'retry-after'];
/** Above this the body is cut, so a 500-row list cannot freeze the tab. */
const MAX_CHARS = 120_000;

function buildPath(path: string, values: Record<string, string>, params: TryParam[]) {
  let p = path;
  const q = new URLSearchParams();
  for (const prm of params) {
    const v = values[prm.name]?.trim() ?? '';
    if (prm.in === 'path') p = p.replace(`{${prm.name}}`, encodeURIComponent(v) || `{${prm.name}}`);
    else if (v) q.set(prm.name, v);
  }
  const qs = q.toString();
  return qs ? `${p}?${qs}` : p;
}

/** A small JSON colourer: keys ink, strings pine, numbers and literals muted-blue. No dependency. */
function highlight(json: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re =
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let last = 0;
  let i = 0;
  for (const m of json.matchAll(re)) {
    if (m.index > last) out.push(json.slice(last, m.index));
    const t = m[0];
    const cls = t.startsWith('"')
      ? m[2]
        ? 'text-white'
        : 'text-accent-bright'
      : t === 'null'
        ? 'text-chrome-faint'
        : 'text-[#9cc3ff]';
    out.push(
      <span key={i++} className={cls}>
        {t}
      </span>,
    );
    last = m.index + t.length;
  }
  if (last < json.length) out.push(json.slice(last));
  return out;
}

function fmtBytes(n: number) {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`;
}

/**
 * The endpoint tester: fill the parameters, send a real GET from the browser (the API is CORS-open
 * and keyless), read status, timing, cache headers and the JSON. Starts with the trimmed sample.
 */
export function TryIt({
  path,
  params,
  initial,
  sample,
  origin,
}: {
  path: string;
  params: TryParam[];
  initial: Record<string, string>;
  sample?: string;
  origin: string;
}) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const rel = buildPath(path, values, params);
  const missing = params.filter((p) => p.in === 'path' && !values[p.name]?.trim());
  const curl = `curl "${origin}${rel}"`;

  async function send() {
    if (missing.length) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    setError(null);
    const t0 = performance.now();
    try {
      const res = await fetch(rel, {
        signal: ctrl.signal,
        headers: { accept: 'application/json' },
      });
      const text = await res.text();
      const ms = Math.round(performance.now() - t0);
      let body = text;
      try {
        body = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // not JSON: show as is
      }
      setResult({
        status: res.status,
        ms,
        bytes: new TextEncoder().encode(text).length,
        headers: SHOWN.flatMap((h) => {
          const v = res.headers.get(h);
          return v ? [[h, v] as [string, string]] : [];
        }),
        body,
      });
    } catch (e) {
      if ((e as Error).name !== 'AbortError')
        setError('The request did not reach the API. Check your connection and try again.');
    } finally {
      if (abort.current === ctrl) setLoading(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(curl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const body = result?.body ?? sample ?? '';
  const cut = body.length > MAX_CHARS;
  const shown = useMemo(() => highlight(cut ? body.slice(0, MAX_CHARS) : body), [body, cut]);
  const ok = result ? result.status < 400 : true;

  return (
    <div className="mt-5 overflow-hidden rounded-2xl bg-chrome text-white">
      {/* Request line */}
      <div className="flex flex-col gap-3 border-b border-chrome-rule p-3 sm:flex-row sm:items-center sm:p-4">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="mt-px shrink-0 rounded-md bg-accent-bright/15 px-1.5 py-0.5 font-mono text-[12px] font-medium text-accent-bright">
            GET
          </span>
          <code className="min-w-0 font-mono text-[13px] leading-relaxed break-all text-chrome-muted">
            {rel}
          </code>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={copy}
            aria-label="Copy as curl"
            className="inline-flex h-11 items-center gap-1.5 rounded-full border border-chrome-rule px-3.5 text-[13px] text-chrome-muted transition-[color,border-color,scale] duration-150 hover:border-white/30 hover:text-white active:scale-[0.96] sm:h-9"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <StableLabel text={copied ? 'Copied' : 'curl'} all={['Copied', 'curl']} />
          </button>
          <button
            type="button"
            onClick={send}
            disabled={loading || missing.length > 0}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-medium text-ink transition-[opacity,scale] duration-150 active:scale-[0.96] disabled:opacity-50 sm:h-9"
          >
            {loading ? <LoaderCircle size={14} className="animate-spin" /> : null}
            Send request
            <CornerDownLeft size={13} className="hidden text-muted sm:block" aria-hidden />
          </button>
        </div>
      </div>

      {/* Parameters */}
      {params.length > 0 ? (
        <form
          className="grid gap-3 border-b border-chrome-rule p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {params.map((p) => {
            const id = `try-${path}-${p.name}`;
            const cls =
              'h-11 w-full min-w-0 rounded-xl border border-chrome-rule bg-chrome-2 px-3 font-mono text-[16px] text-white placeholder:text-chrome-faint focus:border-white/40 focus:outline-none md:h-9 md:text-[13px]';
            return (
              <label key={p.name} htmlFor={id} className="flex min-w-0 flex-col gap-1.5">
                <span className="flex items-baseline gap-2 font-mono text-[12px] text-chrome-muted">
                  {p.name}
                  <span className="font-sans text-chrome-faint">
                    {p.in === 'path' ? 'required' : 'optional'}
                  </span>
                </span>
                {p.enum ? (
                  <select
                    id={id}
                    value={values[p.name] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [p.name]: e.target.value }))}
                    className={cls}
                  >
                    <option value="">{p.default ? `Default (${p.default})` : 'Any'}</option>
                    {p.enum.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    value={values[p.name] ?? ''}
                    placeholder={p.default ?? ''}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setValues((v) => ({ ...v, [p.name]: e.target.value }))}
                    className={cls}
                  />
                )}
              </label>
            );
          })}
          {/* Enter in any field sends */}
          <button type="submit" className="hidden" tabIndex={-1} aria-hidden />
        </form>
      ) : null}

      {/* Response */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 pt-3 text-[12px] text-chrome-faint sm:px-4">
        {result ? (
          <>
            <span
              className={`inline-flex items-center gap-1.5 font-mono text-[12px] ${ok ? 'text-accent-bright' : 'text-[#ff8a7a]'}`}
            >
              <span
                className={`size-1.5 rounded-full ${ok ? 'bg-accent-bright' : 'bg-[#ff8a7a]'}`}
              />
              {result.status}
            </span>
            <span className="font-mono tabular-nums">{result.ms} ms</span>
            <span className="font-mono tabular-nums">{fmtBytes(result.bytes)}</span>
            {result.headers
              .filter(([h]) => h !== 'content-type')
              .map(([h, v]) => (
                <span key={h} className="font-mono">
                  {h}: <span className="text-chrome-muted">{v}</span>
                </span>
              ))}
          </>
        ) : (
          <span>
            {sample
              ? 'Sample response, trimmed. Send the request to see live data.'
              : 'Send the request to see the response.'}
          </span>
        )}
      </div>
      {error ? <p className="px-3 pt-2 text-[13px] text-[#ff8a7a] sm:px-4">{error}</p> : null}
      {missing.length ? (
        <p className="px-3 pt-2 text-[13px] text-chrome-muted sm:px-4">
          Fill in {missing.map((m) => m.name).join(', ')} to send.
        </p>
      ) : null}
      <pre
        tabIndex={0}
        aria-label={`Response of ${path}`}
        aria-live="polite"
        className={`max-h-[420px] overflow-y-auto overscroll-contain p-3 font-mono text-[12.5px] leading-relaxed break-all whitespace-pre-wrap text-chrome-muted sm:p-4 ${loading ? 'opacity-60' : ''} transition-opacity duration-150`}
      >
        {shown}
        {cut ? (
          <span className="block pt-2 font-sans text-chrome-faint">
            Cut at {fmtBytes(MAX_CHARS)}.{' '}
            {/* oxlint-disable-next-line next/no-html-link-for-pages -- route handler, not a page */}
            <a
              href={rel}
              target="_blank"
              rel="noopener"
              className="underline underline-offset-2 hover:text-white"
            >
              Open the full response
            </a>
          </span>
        ) : null}
      </pre>
    </div>
  );
}
