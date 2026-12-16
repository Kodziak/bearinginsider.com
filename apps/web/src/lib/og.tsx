import { ImageResponse } from 'next/og';
import type { ReactElement } from 'react';
import { MARK_HEADS, MARK_TAIL_OPACITY, MARK_TAILS, MARK_VIEWBOX } from './brand-mark';
import { INTER_400, INTER_500, INTER_600, MONO_400 } from './og-fonts';

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = 'image/png';

// The landing hero, as a card: graphite chrome, white type, pine only for
// a number above the T-bill, and every number with its source and as-of in mono.
const CHROME = '#141517';
const WHITE = '#ffffff';
const C_MUTED = '#ffffffa6';
const C_FAINT = '#ffffff73';
const C_RULE = '#ffffff1a';
const INK = '#141517';
const MUTED = '#6e7278';
const RULE = '#e7e8ea';
const PINE = '#0f6e56';
const BRIGHT = '#43b993';

const SANS = 'Inter Tight';
const MONO = 'IBM Plex Mono';

function bytes(b64: string): ArrayBuffer {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

type Font = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 500 | 600;
  style: 'normal';
};
let fonts: Font[] | undefined;
function loadFonts() {
  fonts ??= [
    { name: SANS, data: bytes(INTER_400), weight: 400, style: 'normal' },
    { name: SANS, data: bytes(INTER_500), weight: 500, style: 'normal' },
    { name: SANS, data: bytes(INTER_600), weight: 600, style: 'normal' },
    { name: MONO, data: bytes(MONO_400), weight: 400, style: 'normal' },
  ];
  return fonts;
}

function render(node: ReactElement) {
  return new ImageResponse(node, {
    ...OG_SIZE,
    fonts: loadFonts(),
    headers: { 'cache-control': 'public, max-age=3600, s-maxage=3600' },
  });
}

const PAPER = '#f6f5f2';
const GREY_ON_GRAPHITE = '#a3a7ad';

// The swirl of seven needles: paper on graphite.
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX}>
      <path d={MARK_HEADS} fill={PAPER} />
      <path d={MARK_TAILS} fill={PAPER} fillOpacity={MARK_TAIL_OPACITY} />
    </svg>
  );
}

function Top({ label }: { label?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <Mark size={42} />
        <div
          style={{
            display: 'flex',
            marginLeft: 12,
            fontFamily: SANS,
            fontWeight: 600,
            fontSize: 32,
            letterSpacing: '-0.04em',
            color: PAPER,
          }}
        >
          Bearing<span style={{ color: GREY_ON_GRAPHITE }}>Insider</span>
        </div>
      </div>
      {label ? (
        <div style={{ display: 'flex', fontFamily: MONO, fontSize: 20, color: C_FAINT }}>
          {label}
        </div>
      ) : null}
    </div>
  );
}

function SourceLine({ text, stacked }: { text: string; stacked?: boolean }) {
  // Product cards have a narrow column: source on one line, as-of on the next.
  const [src, asOf] =
    stacked && text.includes(' · as of ') ? text.split(' · as of ') : [text, null];
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        fontFamily: MONO,
        fontSize: 20,
        color: C_FAINT,
      }}
    >
      <div
        style={{
          display: 'flex',
          width: 8,
          height: 8,
          borderRadius: 8,
          background: BRIGHT,
          marginRight: 12,
          marginTop: 10,
        }}
      />
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <span>{src}</span>
        {asOf ? <span style={{ marginTop: 4 }}>as of {asOf}</span> : null}
      </div>
    </div>
  );
}

export interface OgStat {
  label: string;
  value: string;
  /** Bright pine: a number above the T-bill. */
  accent?: boolean;
}

/**
 * Page card: the page's own heading, one line of what it
 * holds, up to three live numbers and the source line.
 */
export function ogCard(opts: {
  title: string;
  accent?: string;
  /** Words after the accent, e.g. "source." in "Every yield, with its source." */
  tail?: string;
  subtitle?: string;
  label?: string;
  stats?: OgStat[];
  source?: string;
}) {
  const { title, accent, tail, subtitle, label, stats = [], source } = opts;
  const len = title.length + (accent?.length ?? 0) + (tail?.length ?? 0);
  const size = len > 44 ? 64 : len > 30 ? 76 : 88;
  return render(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '60px 72px 56px',
        background: CHROME,
        fontFamily: SANS,
      }}
    >
      <Top label={label} />
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            fontSize: size,
            fontWeight: 500,
            lineHeight: 1.02,
            letterSpacing: '-0.035em',
            color: WHITE,
            maxWidth: 1000,
          }}
        >
          {[title, accent, tail].filter(Boolean).join(' ')}
        </div>
        {subtitle ? (
          <div
            style={{
              display: 'flex',
              marginTop: 24,
              fontSize: 28,
              lineHeight: 1.35,
              color: C_MUTED,
              maxWidth: 900,
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {stats.length ? (
          <div style={{ display: 'flex', marginBottom: 28 }}>
            {stats.map((s, i) => (
              <div
                key={s.label}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  paddingLeft: i ? 32 : 0,
                  marginLeft: i ? 32 : 0,
                  borderLeft: i ? `1px solid ${C_RULE}` : 'none',
                }}
              >
                <div style={{ display: 'flex', fontSize: 20, color: C_MUTED }}>{s.label}</div>
                <div
                  style={{
                    display: 'flex',
                    marginTop: 6,
                    fontSize: 44,
                    fontWeight: 500,
                    letterSpacing: '-0.02em',
                    color: s.accent ? BRIGHT : WHITE,
                  }}
                >
                  {s.value}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {source ? <SourceLine text={source} /> : null}
      </div>
    </div>,
  );
}

/**
 * Product card: name and context on graphite, the headline number in a white card like the
 * landing's featured card, with its fact rows and the source line.
 */
export function ogProduct(opts: {
  /** "Morpho · Ethereum · Lending" */
  kicker: string;
  name: string;
  sub?: string;
  label?: string;
  headline: { label: string; value: string; note?: string; noteUp?: boolean };
  /** The product's own series (30-day share price), drawn in pine as on the landing card. */
  spark?: number[];
  rows: { k: string; v: string }[];
  source: string;
}) {
  const { kicker, name, sub, label, headline, spark, rows, source } = opts;
  const nameSize = name.length > 34 ? 52 : name.length > 22 ? 62 : 72;
  return render(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: '60px 64px 56px 72px',
        background: CHROME,
        fontFamily: SANS,
      }}
    >
      <Top label={label} />
      <div style={{ display: 'flex', flex: 1, marginTop: 40 }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            flex: 1,
            paddingRight: 48,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 24, color: C_MUTED }}>{kicker}</div>
            <div
              style={{
                display: 'flex',
                marginTop: 14,
                fontSize: nameSize,
                fontWeight: 500,
                lineHeight: 1.04,
                letterSpacing: '-0.03em',
                color: WHITE,
              }}
            >
              {name}
            </div>
            {sub ? (
              <div style={{ display: 'flex', marginTop: 18, fontSize: 26, color: C_MUTED }}>
                {sub}
              </div>
            ) : null}
          </div>
          <SourceLine text={source} stacked />
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: 440,
            // Without a line the card would hold a gap: let it sit at its own height, on the
            // baseline of the source line.
            alignSelf: spark && spark.length > 2 ? 'stretch' : 'flex-end',
            background: WHITE,
            borderRadius: 28,
            padding: '30px 34px 14px',
            color: INK,
          }}
        >
          <div style={{ display: 'flex', fontSize: 22, color: MUTED }}>{headline.label}</div>
          <div
            style={{
              display: 'flex',
              marginTop: 4,
              fontSize: 92,
              fontWeight: 500,
              letterSpacing: '-0.04em',
              lineHeight: 1.05,
            }}
          >
            {headline.value}
          </div>
          {headline.note ? (
            <div
              style={{
                display: 'flex',
                marginTop: 2,
                fontFamily: MONO,
                fontSize: 20,
                color: headline.noteUp ? PINE : MUTED,
              }}
            >
              {headline.note}
            </div>
          ) : null}
          {spark && spark.length > 2 ? <Spark values={spark} /> : null}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              marginTop: spark && spark.length > 2 ? 'auto' : 24,
            }}
          >
            {rows.map((r) => (
              <div
                key={r.k}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderTop: `1px solid ${RULE}`,
                  padding: '13px 0',
                  fontSize: 21,
                }}
              >
                <span style={{ color: MUTED }}>{r.k}</span>
                <span style={{ fontFamily: MONO, fontSize: 20, color: INK }}>{r.v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
  );
}

function Spark({ values }: { values: number[] }) {
  const w = 372;
  const h = 70;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const d = values
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - 4 - ((v - min) / span) * (h - 8)).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ marginTop: 18 }}>
      <path
        d={d}
        fill="none"
        stroke={PINE}
        strokeWidth={3}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** "6 Dec 2026, 11:00 UTC" */
export function ogAsOf(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const t = d.toISOString().slice(11, 16);
  return `${day}, ${t} UTC`;
}
