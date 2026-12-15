import type { AdminFacts, TokenFacts, VaultFacts } from '@bearing/core';
import { isZeroAddress } from '@bearing/core';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Card, CardHeader, ChainTag } from '@/components/ui';
import { factKey, type FactRow, type ProductFacts } from '@/lib/facts';
import type { ProductRef } from '@/lib/vault';
import { CHAIN_SHORT, date, ROLE_LABEL } from '@/lib/format';
import { AddressRef as AddressLink } from '@/components/vault/address-ref';
import { FactSource, Unreadable } from './fact-source';
import { adminLabel, delay, isUnknown, PROXY_LABEL } from './format';

type Admins = ProductFacts['admins'];
/** Product behind an address (chain:address), and the slug of the page being shown. */
export type ProductLookup = { index: Map<string, ProductRef>; self: string };
type ContractRow = FactRow<VaultFacts | TokenFacts>;

const roleLabel = (f: VaultFacts | TokenFacts) =>
  f.role === 'morpho.v1'
    ? 'Vault (Morpho V1)'
    : f.role === 'morpho.v2'
      ? 'Vault (Morpho V2)'
      : (ROLE_LABEL[f.role ?? ''] ?? (f.kind === 'token' ? 'Token' : 'Vault'));

/** Safe signer addresses (getOwners), inline. More than 6 sit behind a native <details>. */
function Signers({ chainId, owners }: { chainId: number; owners: string[] }) {
  const list = (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-0.5">
      {owners.map((o) => (
        <AddressLink key={o} chainId={chainId} address={o} />
      ))}
    </span>
  );
  if (owners.length <= 6)
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 text-[13px]">
        <span className="text-muted">
          {owners.length === 1 ? 'Signer' : `Signers (${owners.length})`}
        </span>
        {list}
      </div>
    );
  return (
    <details className="text-[13px]">
      <summary className="flex min-h-11 cursor-pointer items-center text-muted sm:min-h-0">
        Signers ({owners.length})
      </summary>
      <div className="mt-1">{list}</div>
    </details>
  );
}

/** An address that holds power: link, what it is, and one level of who is behind a contract admin. */
function Holder({
  chainId,
  address,
  admins,
  lookup,
  depth = 1,
}: {
  chainId: number;
  address: string;
  admins: Admins;
  lookup?: ProductLookup;
  depth?: number;
}) {
  if (isZeroAddress(address)) return <span className="text-muted">Zero address (renounced)</span>;
  const admin = admins.get(factKey(chainId, address));
  const f: AdminFacts | undefined = admin?.facts;
  const owner = f?.owner && depth > 0 ? f.owner : null;
  // Other products this address has a role in (owner, curator, proxy admin...), one entry each.
  const others = new Map<string, { ref: ProductRef; relations: Set<string> }>();
  for (const r of f?.referencedBy ?? []) {
    const ref = lookup?.index.get(factKey(r.chainId, r.address));
    if (!ref || ref.slug === lookup?.self) continue;
    const e = others.get(ref.slug) ?? { ref, relations: new Set<string>() };
    e.relations.add(r.relation);
    others.set(ref.slug, e);
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-baseline gap-x-2">
        <AddressLink chainId={chainId} address={address} />
        {f ? <span className="text-ink">{adminLabel(f)}</span> : null}
        {!f ? <span className="text-faint">Type not read</span> : null}
        {owner ? (
          <span className="flex flex-wrap items-baseline gap-x-2 text-muted">
            owned by
            <Holder
              chainId={chainId}
              address={owner}
              admins={admins}
              lookup={lookup}
              depth={depth - 1}
            />
          </span>
        ) : null}
      </span>
      {f?.safe?.owners?.length ? <Signers chainId={chainId} owners={f.safe.owners} /> : null}
      {others.size > 0 ? (
        <p className="text-[13px] text-muted">
          Also holds a role in {others.size} other {others.size === 1 ? 'product' : 'products'}:{' '}
          {[...others.values()].slice(0, 8).map((o, i) => (
            <span key={o.ref.slug}>
              {i > 0 ? ', ' : ''}
              <Link href={`/vaults/${o.ref.slug}`} className="text-accent hover:underline">
                {o.ref.name}
              </Link>{' '}
              <span className="text-faint">({[...o.relations].join(', ')})</span>
            </span>
          ))}
          {others.size > 8 ? `, and ${others.size - 8} more` : ''}
        </p>
      ) : null}
    </div>
  );
}

function Standards({ f }: { f: VaultFacts | TokenFacts }) {
  if (!f.hasCode) return <span className="text-muted">No code at this address</span>;
  const s = f.standards;
  const items: string[] = [];
  if (s.erc20) items.push(`ERC-20${s.erc20.symbol ? ` (${s.erc20.symbol})` : ''}`);
  if (s.erc4626) items.push('ERC-4626');
  if (s.erc7540) {
    const parts = [
      s.erc7540.asyncDeposit ? 'async deposit' : null,
      s.erc7540.asyncRedeem ? 'async redeem' : null,
      s.erc7540.operators ? 'operators' : null,
    ].filter(Boolean);
    items.push(`ERC-7540${parts.length ? ` (${parts.join(', ')})` : ''}`);
  }
  if (s.erc165) items.push('ERC-165');
  return (
    <div className="flex flex-col gap-0.5">
      {items.length === 0 ? <span className="text-muted">None detected</span> : null}
      {items.map((i) => (
        <span key={i} className="wrap-anywhere">
          {i}
        </span>
      ))}
      {isUnknown(f, 'standards') || isUnknown(f, 'standards.erc4626') ? <Unreadable /> : null}
    </div>
  );
}

/** Proxy pattern, with the implementation or beacon it points at. The upgrade admin is a role. */
function Upgrades({ row }: { row: ContractRow }) {
  const f = row.facts;
  const p = f.proxy;
  if (isUnknown(f, 'proxy') || p.pattern === 'unknown') return <Unreadable />;
  if (p.pattern === 'none') return <span>{PROXY_LABEL.none}</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <span>{PROXY_LABEL[p.pattern] ?? p.pattern}</span>
      {p.implementation ? (
        <span className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <span className="text-muted">Implementation</span>
          <AddressLink chainId={row.chainId} address={p.implementation} />
        </span>
      ) : null}
      {p.beacon ? (
        <span className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <span className="text-muted">Beacon</span>
          <AddressLink chainId={row.chainId} address={p.beacon} />
        </span>
      ) : null}
    </div>
  );
}

/** Everyone who can change the contract: upgrade admin, owner, Morpho roles, timelock. */
function roleRows(row: ContractRow, admins: Admins, lookup?: ProductLookup) {
  const f = row.facts;
  const c = row.chainId;
  const p = f.proxy;
  const rows: { label: string; value: ReactNode }[] = [];
  const add = (label: string, address: string | null | undefined) => {
    if (!address) return;
    rows.push({
      label,
      value: <Holder chainId={c} address={address} admins={admins} lookup={lookup} />,
    });
  };
  if (p.pattern !== 'none' && p.pattern !== 'unknown' && !isUnknown(f, 'proxy')) {
    if (p.admin) add('Upgrade admin', p.admin);
    else if (isUnknown(f, 'proxy.admin'))
      rows.push({ label: 'Upgrade admin', value: <Unreadable /> });
    else if (p.pattern === 'eip1967' || p.pattern === 'eip1967-beacon')
      rows.push({
        label: 'Upgrade admin',
        value: <span className="text-muted">None in the EIP-1967 admin slot</span>,
      });
  }
  add('Owner', f.owner);
  if (f.pendingOwner && !isZeroAddress(f.pendingOwner)) add('Pending owner', f.pendingOwner);
  if (f.morpho) {
    add('Curator', f.morpho.curator);
    add('Guardian', f.morpho.guardian);
    if (f.morpho.timelockSeconds !== null)
      rows.push({ label: 'Timelock', value: <span>{delay(f.morpho.timelockSeconds)}</span> });
    if (f.morpho.skimRecipient && !isZeroAddress(f.morpho.skimRecipient))
      add('Skim recipient', f.morpho.skimRecipient);
  }
  if (f.accessControl)
    rows.push({
      label: 'Access control',
      value: <AddressLink chainId={c} address={f.accessControl} />,
    });
  return rows;
}

function Paused({ f }: { f: VaultFacts | TokenFacts }) {
  if (isUnknown(f, 'paused')) return <Unreadable />;
  if (f.paused === null) return <span>No paused() function</span>;
  // A state at the read block, not an event: the pause history is in Incidents and changes.
  return <span>{f.paused ? 'Paused at the read' : 'Not paused at the read'}</span>;
}

const matchLabel = (m: string) =>
  m === 'full'
    ? 'Verified, full match'
    : m === 'partial'
      ? 'Verified, partial match'
      : m === 'none'
        ? 'Not verified'
        : null;

function Match({ s }: { s: { match: string; verifiedAt: string | null } }) {
  const text = matchLabel(s.match);
  return text ? (
    <span title={s.verifiedAt ? `Verified ${date(s.verifiedAt)}` : undefined}>{text}</span>
  ) : (
    <Unreadable />
  );
}

function Sourcify({ f }: { f: VaultFacts | TokenFacts }) {
  const c = f.sourcify.contract;
  const i = f.sourcify.implementation;
  if (!i) return <Match s={c} />;
  return (
    <div className="flex flex-col gap-0.5">
      <span>
        <span className="text-muted">Proxy </span>
        <Match s={c} />
      </span>
      <span>
        <span className="text-muted">Implementation </span>
        <Match s={i} />
      </span>
    </div>
  );
}

/** One contract: what it is, four short facts, then everyone who can change it. */
function Contract({
  row,
  admins,
  lookup,
}: {
  row: ContractRow;
  admins: Admins;
  lookup?: ProductLookup;
}) {
  const f = row.facts;
  const roles = roleRows(row, admins, lookup);
  const facts: { label: string; value: ReactNode }[] = [
    { label: 'Upgrade rights', value: <Upgrades row={row} /> },
    { label: 'Standards', value: <Standards f={f} /> },
    { label: 'Pause switch', value: <Paused f={f} /> },
    { label: 'Source on Sourcify', value: <Sourcify f={f} /> },
  ];
  return (
    <article className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="text-[15px] font-medium text-ink">{roleLabel(f)}</h3>
          <ChainTag label={CHAIN_SHORT[row.chainId] ?? String(row.chainId)} chainId={row.chainId} />
          <AddressLink chainId={row.chainId} address={row.address} />
        </div>
        <FactSource
          chainId={row.chainId}
          address={row.address}
          block={row.blockNumber}
          checkedAt={row.checkedAt}
        />
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-rule bg-rule @min-[480px]:grid-cols-2 @min-[880px]:grid-cols-4">
        {facts.map((x) => (
          <div key={x.label} className="min-w-0 bg-surface px-4 py-3">
            <dt className="text-[12px] text-muted">{x.label}</dt>
            <dd className="mt-1 text-[14px] text-ink">{x.value}</dd>
          </div>
        ))}
      </dl>

      <h4 className="mt-6 text-[13px] text-muted">Who can change it</h4>
      {roles.length ? (
        <dl className="mt-2 text-[14px]">
          {roles.map((r) => (
            <div
              key={r.label}
              className="grid gap-x-6 gap-y-1 border-t border-rule py-3 first:border-t-0 first:pt-1 @min-[560px]:grid-cols-[9rem_minmax(0,1fr)]"
            >
              <dt className="text-muted">{r.label}</dt>
              <dd className="min-w-0">{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-[14px] text-muted">
          {isUnknown(f, 'owner') ? 'Could not read' : 'No owner or role getters'}
        </p>
      )}
    </article>
  );
}

/**
 * Contracts and control: standards, proxy and upgrade rights, role holders, paused state and
 * Sourcify verification, each contract with the block it was read at. Facts, not a rating.
 */
export function ContractsControlCard({
  facts,
  lookup,
}: {
  facts: ProductFacts;
  lookup?: ProductLookup;
}) {
  const rows = facts.contracts.filter(
    (r): r is ContractRow => r.facts.kind === 'vault' || r.facts.kind === 'token',
  );
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Contracts and control"
        subtitle="What each contract is, who can change it, and whether its source is public. Read on-chain; no rating."
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          No contract facts have been read for this product yet.
        </p>
      ) : (
        <div className="@container mt-5 flex flex-col gap-8">
          {rows.map((r, i) => (
            <div
              key={factKey(r.chainId, r.address)}
              className={i ? 'border-t border-rule pt-8' : ''}
            >
              <Contract row={r} admins={facts.admins} lookup={lookup} />
            </div>
          ))}
        </div>
      )}
      <p className="mt-6 border-t border-rule pt-4 text-[12px] text-faint">
        Source: contract calls and storage reads at the block shown, plus Sourcify. “Also holds a
        role” lists the products among up to 20 contracts read per address that name it as owner,
        curator, guardian or proxy admin. A Safe or timelock is read from the address itself. “Could
        not read” means the read failed, not that the value is absent.
      </p>
    </Card>
  );
}
