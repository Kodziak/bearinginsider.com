import { chainConfig } from '@bearing/chains';
import {
  ACCOUNTABLE_LOANS_VERSION,
  DERIVED_ACCOUNTABLE_LOANS_SOURCE,
  EIP1967_IMPLEMENTATION_SLOT,
  LOAN_EVENT_TOPICS,
  LOAN_STRUCT_FIELDS,
  accountableListSchema,
  accountableLoansSnapshotSchema,
  decodeLoanTerms,
  matchLoanAbi,
  sumLoanFlows,
  type AccountableLoanEntry,
  type LoanVerification,
} from '@bearing/core';
import { apiSnapshots, rawLogs, sources } from '@bearing/db';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { parseAbi, type Abi, type PublicClient } from 'viem';
import { JSON_HEADERS } from '../http';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

const HOUR = 3_600_000;
const RECHECK_MS = 7 * 24 * HOUR;
const SOURCIFY_BASE = 'https://sourcify.dev/server/v2/contract';
const SOURCIFY_GAP_MS = 350;
const ZERO = '0x0000000000000000000000000000000000000000';

const struct = LOAN_STRUCT_FIELDS.map((f) => `uint256 ${f}`).join(', ');
const g = (name: string, out: string) => `function ${name}() view returns (${out})`;
/** The getters used, from the verified ABIs of AccountableOpenTerm, EarlyExitOpenTerm, AccountableYield. */
export const LOAN_READ_ABI: Abi = parseAbi([
  `function loan() view returns ((${struct}) terms)`,
  g('borrower', 'address'),
  g('loanState', 'uint8'),
  g('paused', 'bool'),
  g('asset', 'address'),
  g('vault', 'address'),
  g('lastPaidTime', 'uint256'),
  g('delinquencyStartTime', 'uint256'),
] as string[]);

export interface LoanTarget {
  id: number;
  name: string;
  chainId: number;
  address: string;
  implementationLabel: string;
  assetSymbol: string;
  assetDecimals: number;
}

export interface Verified {
  target: LoanTarget;
  optional: string[];
}

/** Calls for one verified loan, in a fixed order; `readLoan` consumes results in the same order. */
function callsFor(v: Verified) {
  const address = v.target.address as `0x${string}`;
  const names = ['loan', 'borrower', 'loanState', 'paused', 'asset', 'vault', ...v.optional];
  return names.map((functionName) => ({ address, abi: LOAN_READ_ABI, functionName }));
}

type CallResult = { status: 'success'; result?: unknown } | { status: 'failure'; error?: unknown };

/** Pure: turn the multicall answers of one loan into terms, or throw. */
export function readLoan(v: Verified, results: CallResult[]) {
  const names = ['loan', 'borrower', 'loanState', 'paused', 'asset', 'vault', ...v.optional];
  const out: Record<string, unknown> = {};
  names.forEach((n, i) => {
    const r = results[i];
    if (!r || r.status !== 'success') throw new Error(`${n}() failed`);
    out[n] = r.result;
  });
  return decodeLoanTerms({
    loan: out.loan as Record<string, unknown>,
    borrower: out.borrower as string,
    loanState: out.loanState as number,
    paused: out.paused as boolean,
    asset: out.asset as string,
    vault: out.vault as string,
    lastPaidTime: out.lastPaidTime as bigint | undefined,
    delinquencyStartTime: out.delinquencyStartTime as bigint | undefined,
  });
}

/** One multicall for every verified loan on a chain, at one block. */
export async function readChainLoans(
  client: PublicClient,
  verified: Verified[],
  blockNumber: bigint,
): Promise<Map<string, ReturnType<typeof readLoan> | Error>> {
  const contracts = verified.flatMap(callsFor);
  const res = (await client.multicall({
    contracts,
    allowFailure: true,
    blockNumber,
  })) as CallResult[];
  const out = new Map<string, ReturnType<typeof readLoan> | Error>();
  let i = 0;
  for (const v of verified) {
    const n = callsFor(v).length;
    try {
      out.set(v.target.address.toLowerCase(), readLoan(v, res.slice(i, i + n)));
    } catch (err) {
      out.set(v.target.address.toLowerCase(), err instanceof Error ? err : new Error(String(err)));
    }
    i += n;
  }
  return out;
}

/**
 * Terms of every Accountable loan contract, read on chain: one multicall per chain per run, at
 * most hourly. Only loans whose current implementation is verified on Sourcify and whose ABI
 * fits the decoder are read; the rest are listed as unverified, with no terms. Borrowed,
 * LoanRepaid and InterestPaid sums come from the logs the evm-logs pipeline already stores.
 * Snapshot source: derived:accountable-loans (latest only, see snapshot-retention).
 */
export class AccountableLoansPipeline extends Pipeline {
  readonly name = 'accountable-loans';
  readonly intervalMs = 10 * 60_000;
  private sourcifyNext = 0;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(DERIVED_ACCOUNTABLE_LOANS_SOURCE)) < HOUR - 60_000) return;
    const targets = await this.loadTargets();
    if (targets.length === 0) return;

    const prev = await this.latest(DERIVED_ACCOUNTABLE_LOANS_SOURCE);
    const prevParsed = accountableLoansSnapshotSchema.safeParse(prev);
    const prevVerification = new Map<string, LoanVerification>();
    if (prevParsed.success) {
      for (const l of prevParsed.data.loans) {
        prevVerification.set(`${l.chainId}:${l.address.toLowerCase()}`, l.verification);
      }
    }

    const byChain = Map.groupBy(targets, (t) => t.chainId);
    const chains: { chainId: number; blockNumber: number; blockTime: number }[] = [];
    const loans: AccountableLoanEntry[] = [];
    const errors: string[] = [];
    await Promise.all(
      [...byChain].map(async ([chainId, list]) => {
        try {
          const r = await this.runChain(chainId, list, prevVerification);
          chains.push(r.chain);
          loans.push(...r.loans);
        } catch (err) {
          errors.push(`chain ${chainId}: ${String(err).slice(0, 300)}`);
        }
      }),
    );
    if (loans.length > 0) {
      const payload = accountableLoansSnapshotSchema.parse({
        version: ACCOUNTABLE_LOANS_VERSION,
        computedAt: new Date().toISOString(),
        chains: chains.toSorted((a, b) => a.chainId - b.chainId),
        loans: loans.toSorted((a, b) => a.id - b.id),
      });
      await this.db
        .insert(apiSnapshots)
        .values({ source: DERIVED_ACCOUNTABLE_LOANS_SOURCE, status: 200, payload });
      this.logger.info(
        {
          pipeline: this.name,
          loans: loans.length,
          decoded: loans.filter((l) => l.terms).length,
        },
        'snapshot stored',
      );
    }
    if (errors.length > 0) throw new Error(errors.join(' | '));
  }

  private async latest(source: string): Promise<unknown> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return row?.payload ?? null;
  }

  /** Loan contracts from the stored Accountable API snapshot, on the chains we index. */
  private async loadTargets(): Promise<LoanTarget[]> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(and(eq(apiSnapshots.source, 'accountable'), eq(apiSnapshots.status, 200)))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = accountableListSchema.safeParse(row?.payload);
    if (!parsed.success) return [];
    const seen = new Set<string>();
    const out: LoanTarget[] = [];
    for (const l of [...parsed.data.items, ...parsed.data.private_items]) {
      if (!this.pools.has(l.chain_id) || !/^0x[0-9a-fA-F]{40}$/.test(l.loan_address)) continue;
      const key = `${l.chain_id}:${l.loan_address.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: l.id,
        name: l.loan_name,
        chainId: l.chain_id,
        address: l.loan_address,
        implementationLabel: l.loan_implementation,
        assetSymbol: l.asset_symbol,
        assetDecimals: l.asset_decimals,
      });
    }
    return out;
  }

  private async runChain(
    chainId: number,
    list: LoanTarget[],
    prevVerification: Map<string, LoanVerification>,
  ) {
    const pool = this.pools.get(chainId)!;
    const head = await pool.call('any', (c) => c.getBlock({ blockTag: 'latest' }));
    const blockNumber = head.number;
    const chain = {
      chainId,
      blockNumber: Number(blockNumber),
      blockTime: Number(head.timestamp),
    };

    // Which implementation is live, and is it verified (re-checked when it changes or weekly).
    const verified: Verified[] = [];
    const verification = new Map<string, LoanVerification>();
    for (const t of list) {
      const impl = await pool.call('any', (c) =>
        c.getStorageAt({
          address: t.address as `0x${string}`,
          slot: EIP1967_IMPLEMENTATION_SLOT as `0x${string}`,
          blockNumber,
        }),
      );
      const implementation =
        impl && impl.length >= 42 ? `0x${impl.slice(-40)}`.toLowerCase() : null;
      const live = implementation && implementation !== ZERO ? implementation : null;
      const key = `${chainId}:${t.address.toLowerCase()}`;
      const old = prevVerification.get(key);
      const fresh =
        old &&
        old.status !== 'unknown' &&
        old.implementation === live &&
        Date.now() - Date.parse(old.checkedAt) < RECHECK_MS;
      const v = fresh ? old : await this.verify(chainId, live ?? t.address, live);
      verification.set(key, v);
      if (v.status === 'verified') verified.push({ target: t, optional: v.optional });
    }

    const reads = verified.length
      ? await pool.call('any', (c) => readChainLoans(c, verified, blockNumber))
      : new Map<string, ReturnType<typeof readLoan> | Error>();
    const flows = await this.flows(chainId, verified, Number(blockNumber));

    const loans: AccountableLoanEntry[] = list.map((t) => {
      const addr = t.address.toLowerCase();
      const r = reads.get(addr);
      return {
        id: t.id,
        slug: `accountable-${t.id}`,
        name: t.name,
        chainId,
        address: t.address,
        implementationLabel: t.implementationLabel,
        assetSymbol: t.assetSymbol,
        assetDecimals: t.assetDecimals,
        verification: verification.get(`${chainId}:${addr}`)!,
        terms: r && !(r instanceof Error) ? r : null,
        flows: r && !(r instanceof Error) ? (flows.get(addr) ?? null) : null,
        error: r instanceof Error ? r.message.slice(0, 200) : null,
      };
    });
    return { chain, loans };
  }

  /** Sourcify lookup of the address whose code answers the calls (the implementation behind a proxy). */
  private async verify(
    chainId: number,
    address: string,
    implementation: string | null,
  ): Promise<LoanVerification> {
    const base = {
      implementation,
      contractName: null as string | null,
      optional: [] as string[],
      checkedAt: new Date().toISOString(),
    };
    const wait = this.sourcifyNext - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    this.sourcifyNext = Date.now() + SOURCIFY_GAP_MS;
    try {
      const res = await fetch(`${SOURCIFY_BASE}/${chainId}/${address}?fields=abi,compilation`, {
        headers: JSON_HEADERS,
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 404) return { ...base, status: 'unverified' };
      if (!res.ok) {
        if (res.status === 429) this.sourcifyNext = Date.now() + 3_000;
        return { ...base, status: 'unknown' };
      }
      const body = (await res.json()) as {
        abi?: unknown;
        compilation?: { name?: string };
      };
      const fit = matchLoanAbi(body.abi);
      if (!fit)
        return { ...base, status: 'unverified', contractName: body.compilation?.name ?? null };
      return {
        ...base,
        status: 'verified',
        contractName: body.compilation?.name ?? null,
        optional: fit.optional,
      };
    } catch {
      return { ...base, status: 'unknown' };
    }
  }

  /** Borrowed, LoanRepaid and InterestPaid sums from raw_logs, per loan address (lowercase). */
  private async flows(chainId: number, verified: Verified[], head: number) {
    const out = new Map<string, ReturnType<typeof sumLoanFlows>>();
    if (verified.length === 0) return out;
    const addrs = verified.map((v) => v.target.address.toLowerCase());
    const synced = await this.db
      .select({ address: sources.address, syncedTo: sources.syncedTo })
      .from(sources)
      .where(
        and(
          eq(sources.chainId, chainId),
          eq(sources.role, 'accountable.loan'),
          inArray(sources.address, addrs),
        ),
      );
    const logs = await this.db
      .select({
        address: rawLogs.address,
        topic0: rawLogs.topic0,
        data: rawLogs.data,
        blockTime: rawLogs.blockTime,
      })
      .from(rawLogs)
      .where(
        and(
          eq(rawLogs.chainId, chainId),
          inArray(rawLogs.address, addrs),
          inArray(rawLogs.topic0, Object.values(LOAN_EVENT_TOPICS)),
        ),
      );
    const slack = Math.ceil(7200 / chainConfig(chainId).blockTimeSec);
    const byAddr = Map.groupBy(logs, (l) => l.address.toLowerCase());
    for (const a of addrs) {
      const s = synced.find((x) => x.address.toLowerCase() === a);
      const through = s ? Number(s.syncedTo) : 0;
      out.set(
        a,
        sumLoanFlows(
          (byAddr.get(a) ?? []).map((l) => ({
            topic0: l.topic0,
            data: l.data,
            blockTime: Math.floor(l.blockTime.getTime() / 1000),
          })),
          { throughBlock: through, complete: s != null && head - through <= slack },
        ),
      );
    }
    return out;
  }
}
