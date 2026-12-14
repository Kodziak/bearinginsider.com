import type { ReactNode } from 'react';
import { OPENAPI } from '@/lib/api/openapi';
import { Table } from './parts';

/** The slice of JSON Schema the generated OpenAPI document uses. */
interface Schema {
  $ref?: string;
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  const?: unknown;
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
}

const SCHEMAS = (OPENAPI.components as { schemas: Record<string, Schema> }).schemas;
const refName = (s: Schema) => s.$ref?.split('/').pop();
const resolve = (s: Schema): Schema => (s.$ref ? (SCHEMAS[refName(s)!] ?? s) : s);

interface Row {
  name: string;
  type: string;
  text: string;
}

/** Short type label. `enums` collects what to add to the description. */
function typeOf(s: Schema): { type: string; nullable: boolean; note?: string } {
  if (s.anyOf || s.oneOf) {
    const all = (s.anyOf ?? s.oneOf)!;
    const nullable = all.some((x) => x.type === 'null');
    const rest = all.filter((x) => x.type !== 'null').map(typeOf);
    const type = rest.map((r) => r.type).join(' or ') || 'null';
    const note = rest.find((r) => r.note)?.note;
    return { type, nullable, note };
  }
  if (s.$ref) return { type: refName(s)!, nullable: false };
  if (s.const !== undefined) return { type: JSON.stringify(s.const), nullable: false };
  const t = Array.isArray(s.type) ? s.type : [s.type ?? 'object'];
  const nullable = t.includes('null');
  const base = t.find((x) => x !== 'null') ?? 'null';
  if (s.enum) {
    return {
      type: 'string',
      nullable,
      note: `One of ${s.enum.map(String).join(', ')}.`,
    };
  }
  if (base === 'array') {
    const inner = s.items ? typeOf(s.items) : { type: 'unknown', nullable: false };
    return { type: `${inner.type}[]`, nullable, note: inner.note };
  }
  if (base === 'string' && s.format === 'date-time') return { type: 'ISO time', nullable };
  if (base === 'string' && s.format === 'date') return { type: 'day', nullable };
  return { type: base, nullable };
}

/** Flatten an object schema into rows, inline objects to two levels, refs queued for their own table. */
function rows(s: Schema, prefix: string, depth: number, refs: Set<string>): Row[] {
  const out: Row[] = [];
  const props = resolve(s).properties ?? {};
  for (const [name, raw] of Object.entries(props)) {
    const t = typeOf(raw);
    const path = `${prefix}${name}`;
    const note = [raw.description, t.note].filter(Boolean).join(' ');
    out.push({
      name: path,
      type: t.nullable ? `${t.type} or null` : t.type,
      text: note,
    });
    // Descend into inline objects and arrays of inline objects.
    const inline = raw.items ?? raw;
    const target =
      inline.properties && depth < 2
        ? inline
        : (inline.anyOf ?? []).find((x) => x.properties && x.type !== 'null');
    if (target?.properties && depth < 2) {
      out.push(...rows(target, `${path}${raw.items ? '[]' : ''}.`, depth + 1, refs));
    }
    for (const r of collectRefs(raw)) refs.add(r);
  }
  return out;
}

function collectRefs(s: Schema): string[] {
  const out: string[] = [];
  const visit = (x: Schema | undefined) => {
    if (!x) return;
    if (x.$ref) out.push(refName(x)!);
    visit(x.items);
    for (const y of x.anyOf ?? []) visit(y);
  };
  visit(s);
  return out.filter((n) => SCHEMAS[n]?.properties);
}

function responseData(path: string): Schema {
  const op = (OPENAPI.paths as Record<string, { get: { responses: Record<string, unknown> } }>)[
    path
  ]!.get;
  const ok = op.responses['200'] as { content: { 'application/json': { schema: Schema } } };
  const envelope = resolve(ok.content['application/json'].schema);
  return envelope.properties!.data!;
}

export function responseMetaRows(path: string): Row[] {
  const op = (OPENAPI.paths as Record<string, { get: { responses: Record<string, unknown> } }>)[
    path
  ]!.get;
  const ok = op.responses['200'] as { content: { 'application/json': { schema: Schema } } };
  const meta = resolve(ok.content['application/json'].schema).properties!.meta!;
  const common = new Set(['source', 'asOf', 'generatedAt', 'docs', 'attribution', 'withheld']);
  const extra = Object.fromEntries(
    Object.entries(meta.properties ?? {}).filter(([k]) => !common.has(k)),
  );
  return rows({ properties: extra }, 'meta.', 1, new Set());
}

function asTable(caption: string, rs: Row[]): ReactNode {
  return (
    <Table
      caption={caption}
      head={['Field', 'Type', 'Description']}
      rows={rs.map((r) => ({ key: r.name, name: r.name, type: r.type, text: r.text }))}
    />
  );
}

/** Title of a oneOf branch: a status const, a $ref name, or its position. */
function branchTitle(b: Schema, i: number): string {
  const status = resolve(b).properties?.status;
  if (status?.const !== undefined) return `status: ${String(status.const)}`;
  return refName(b) ?? `Variant ${i + 1}`;
}

/** Response fields of one endpoint, from the OpenAPI document. */
export function ResponseFields({ path }: { path: string }) {
  const data = responseData(path);
  // data is an array of rows, a single object, or a oneOf of objects.
  const isList = data.type === 'array';
  const body = isList ? data.items! : data;
  const branches = body.oneOf ?? resolve(body).oneOf;
  const refs = new Set<string>();

  const main: ReactNode = branches ? (
    <div className="flex flex-col gap-5">
      {branches.map((b, i) => (
        <div key={branchTitle(b, i)}>
          <p className="mt-3 text-[14px] font-medium text-ink">{branchTitle(b, i)}</p>
          {asTable(`${path}, ${branchTitle(b, i)}`, rows(b, '', 0, refs))}
        </div>
      ))}
    </div>
  ) : (
    asTable(`Response fields of ${path}`, rows(body, '', 0, refs))
  );

  // One level of referenced objects (Incentive, VaultAccess, …) gets its own table.
  const nested = [...refs]
    .filter((n) => !branches?.some((b) => refName(b) === n))
    .toSorted()
    .map((n) => ({ name: n, rows: rows(SCHEMAS[n]!, '', 1, new Set()) }));
  const meta = responseMetaRows(path);

  return (
    <div>
      <p className="mt-5 text-[14px] font-medium text-ink">
        {isList ? 'Fields of each item in data' : 'Fields of data'}
      </p>
      {main}
      {nested.map((n) => (
        <details key={n.name} className="mt-3">
          <summary className="cursor-pointer text-[14px] text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink">
            Fields of {n.name}
          </summary>
          {asTable(`Fields of ${n.name}`, n.rows)}
        </details>
      ))}
      {meta.length > 0 ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-[14px] text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink">
            Extra keys in meta
          </summary>
          {asTable(`Extra meta keys of ${path}`, meta)}
        </details>
      ) : null}
    </div>
  );
}
