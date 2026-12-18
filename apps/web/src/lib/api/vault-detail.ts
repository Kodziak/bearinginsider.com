import 'server-only';
import type { ApiContractFactsDto, VaultDetailDto, VaultRowDto } from '@bearing/core/api';
import { PLUME_CHAIN_ID, type ContractFacts } from '@bearing/core';
import { NEST_VAULT_LISTING } from '@bearing/registry';
import { getProductFacts } from '@/lib/facts';
import { PROVIDERS } from '@/lib/providers';
import { chainLabel, EXPLORER } from '@/lib/format';
import type { VaultDetail } from '@/lib/vault';
import { fin, round } from './http';
import { toIso } from './guards';
import { vaultRow } from './vaults';
import {
  apySourceKey,
  gateSummary,
  LICENCE,
  priceSourceKey,
  tagsOf,
  type LicencePolicy,
} from './licensing';
import { applyLicence, type FieldRule, type SourceKey } from '@bearing/core/api';

const WAD = 1e18;

type Access = VaultDetailDto['access'];

/** Access pathway: what the issuer's API or contracts say about getting in and out. */
function access(d: VaultDetail): Access {
  const v = d.summary;
  const a = v.accountable;
  const provider = PROVIDERS[v.provider];
  const base: Access = {
    providerUrl: provider.url,
    note: 'Deposits and redemptions happen on the issuer’s or platform’s site.',
    source: null,
    asOf: null,
    deposits: null,
    depositAsset: null,
    permissionLevel: null,
    verificationLevel: null,
    maturesAt: null,
    depositClosesAt: null,
    performanceFee: null,
    minDepositTokens: null,
    instantRedemptionFee: null,
    instantRedemptionDailyLimitTokens: null,
  };
  if (a) {
    return {
      ...base,
      source: 'Accountable API',
      asOf: toIso(a.fetchedAt),
      deposits: a.isPaused
        ? 'paused'
        : a.canDeposit === null
          ? null
          : a.canDeposit
            ? 'open'
            : 'closed',
      depositAsset: a.assetSymbol,
      permissionLevel: a.permissionLevel,
      verificationLevel: a.verificationLevel,
      maturesAt: toIso(a.maturesAt),
      depositClosesAt: toIso(a.depositClosesAt),
      performanceFee: round(a.performanceFee, 6),
    };
  }
  if (v.provider === 'midas') {
    const roleOf = new Map(d.contracts.map((c) => [c.address.toLowerCase(), c.role]));
    const cfg = (event: string, role: string) =>
      d.config.find((c) => c.event === event && roleOf.get(c.vault) === role);
    const min = cfg('SetMinAmount', 'midas.deposit_vault');
    const fee = cfg('SetInstantFee', 'midas.redemption_vault');
    const limit = cfg('SetInstantDailyLimit', 'midas.redemption_vault');
    const item = (c: typeof min, scale: number) =>
      c
        ? {
            value: Number((Number(c.value) / scale).toFixed(6)),
            setAt: toIso(c.at) ?? c.at,
            txHash: c.txHash,
          }
        : null;
    return {
      ...base,
      source: 'On-chain (latest config event of the deposit and redemption vaults)',
      minDepositTokens: item(min, WAD),
      instantRedemptionFee: item(fee, 10_000),
      instantRedemptionDailyLimitTokens: item(limit, WAD),
    };
  }
  return base;
}

const explorer = (chainId: number, address: string) =>
  EXPLORER[chainId] ? `${EXPLORER[chainId]}${address}` : null;

/** Feed times are Unix seconds in @bearing/core; the API carries ISO. */
function apiFacts(f: ContractFacts): ApiContractFactsDto {
  if (f.kind !== 'feed') return f;
  return { ...f, updatedAt: f.updatedAt === null ? null : toIso(f.updatedAt * 1000) };
}

type FactRows = Awaited<ReturnType<typeof getProductFacts>>;
const factRow = (r: FactRows['contracts'][number]) => ({
  id: `${r.chainId}:${r.address}`,
  chainId: r.chainId,
  address: r.address,
  blockNumber: r.blockNumber,
  checkedAt: toIso(r.checkedAt) ?? r.checkedAt,
  facts: apiFacts(r.facts),
});

/** Rules for the fields the detail adds to the row. Paths are VaultDetail paths. */
export function detailRules(v: VaultDetail['summary']): FieldRule[] {
  const apy = apySourceKey(v);
  const price = priceSourceKey(v);
  const rules: FieldRule[] = [
    { path: 'yieldBasis.source', sources: [apy] },
    { path: 'yieldBasis.basis', sources: [apy] },
    { path: 'yieldBasis.merkl', sources: ['merkl'] },
    { path: 'price.source', sources: [price] },
    { path: 'price.change30d', sources: [price] },
    { path: 'price.points', sources: [price] },
    // Euler's creation time is the API's (the factory event, not read by us); a Kamino vault's is in
    // its account (chain snapshots), not its price series.
    {
      path: 'liveSince',
      sources: [v.provider === 'euler' ? 'euler-api' : v.kamino?.chain ? 'on-chain' : price],
    },
    { path: 'holders', sources: ['on-chain'] },
    { path: 'supplyTokens', sources: ['on-chain'] },
    { path: 'withdrawals', sources: ['on-chain'] },
    { path: 'contractFacts.contracts', sources: ['on-chain', 'sourcify'], blank: [] },
    { path: 'contractFacts.admins', sources: ['on-chain', 'sourcify'], blank: [] },
  ];
  if (v.provider === 'accountable') {
    // Read from the share vault, the loan or its FeeManager where accountable:vaults has them.
    const chain = new Set<string>(v.accountable?.onchainFields ?? []);
    for (const f of [
      'source',
      'asOf',
      'deposits',
      'depositAsset',
      'permissionLevel',
      'verificationLevel',
      'maturesAt',
      'depositClosesAt',
      'performanceFee',
    ])
      rules.push({
        path: `access.${f}`,
        sources: [chain.has(f) ? 'on-chain' : 'accountable-api'],
      });
  } else if (v.provider === 'midas') {
    for (const f of [
      'minDepositTokens',
      'instantRedemptionFee',
      'instantRedemptionDailyLimitTokens',
    ])
      rules.push({ path: `access.${f}`, sources: ['on-chain'] });
  }
  if (v.morpho) {
    // Fees and timelock are vault reads on rows with on-chain metadata (they carry `roles`), else
    // the Read API's; amounts and APY windows are on-chain reads on overlay rows.
    const amounts: SourceKey = v.morpho.onchainAt ? 'on-chain' : 'morpho-api';
    const meta: SourceKey = v.morpho.roles ? 'on-chain' : 'morpho-api';
    for (const f of ['performanceFee', 'managementFee', 'timelockSeconds'])
      rules.push({ path: `morpho.${f}`, sources: [meta] });
    rules.push({ path: 'morpho.withdrawableAssets', sources: [amounts] });
    for (const w of ['d1', 'd7', 'd30', 'd90'])
      rules.push({ path: `morpho.apy.${w}`, sources: [amounts] });
    rules.push({ path: 'morpho.allocations', sources: [amounts], blank: [] });
  }
  if (v.nest) {
    // The vault, its accountant and teller, holdings in other Nest vaults (heldSource) and
    // `onchain` are read on chain by our indexer; chains, deposit assets, holders, targets, the
    // schedule and Nest's own APY figures come from its API.
    for (const f of ['address', 'accountant', 'teller'])
      rules.push({ path: `nest.${f}`, sources: ['on-chain'] });
    rules.push({
      path: 'nest.heldInNest',
      sources: [v.nest.heldSource === 'on-chain' ? 'on-chain' : 'nest-api'],
    });
    // A vault outside Nest's list: its chains are the chains we read where the token has a
    // contract. The partner is the firm the token's name() names.
    rules.push({
      path: 'nest.chains',
      sources: [v.nest.apiListed === false ? 'on-chain' : 'nest-api'],
    });
    rules.push({ path: 'nest.partner', sources: ['on-chain'] });
    for (const f of [
      'depositAssets',
      'holders',
      'targetApy',
      'navApy',
      'compositionApy',
      'composition',
      'liquiditySchedule',
      'apiListed',
      'apiFetchedAt',
    ])
      rules.push({ path: `nest.${f}`, sources: ['nest-api'] });
    rules.push({ path: 'nest.onchain', sources: ['on-chain'] });
  }
  return rules;
}

const nestWindows = (w: { d7: number | null; d30: number | null; sec30d: number | null }) => ({
  d7: round(w.d7, 6),
  d30: round(w.d30, 6),
  sec30d: round(w.sec30d, 6),
});

function nestDto(n: NonNullable<VaultDetail['summary']['nest']>): VaultDetailDto['nest'] {
  return {
    address: n.address,
    accountant: n.accountant,
    teller: n.teller,
    chains: n.chains,
    apiListed: n.apiListed !== false,
    partner: NEST_VAULT_LISTING[n.address]?.partner ?? null,
    depositAssets: n.depositAssets,
    holders: n.holders === null ? null : Math.round(n.holders),
    targetApy: round(n.targetApy, 6),
    navApy: nestWindows(n.navApy),
    compositionApy: nestWindows(n.compositionApy),
    composition: n.composition,
    heldInNest: n.heldInNest.map((h) => ({ slug: h.slug, usd: round(h.usd, 0) ?? 0 })),
    heldSource: n.heldSource ?? 'nest-api',
    liquiditySchedule: n.liquiditySchedule.map((l) => ({
      date: l.date.slice(0, 10),
      businessDays: l.businessDays,
      usd: round(l.usd, 0) ?? 0,
    })),
    tvlSource: n.tvlSource ?? 'nest-api',
    onchain: n.onchain
      ? {
          block: n.onchain.block,
          readAt: toIso(n.onchain.readAt) ?? n.onchain.readAt,
          family: n.onchain.family,
          shareName: n.onchain.shareName,
          shareSymbol: n.onchain.shareSymbol,
          decimals: n.onchain.decimals,
          plumeSupply: round(n.onchain.plumeSupply, 6) ?? 0,
          globalShares: round(n.onchain.globalShares, 6),
          sharesPostedBy: n.onchain.sharesPostedBy ?? null,
          sharesPostedAt: n.onchain.sharesPostedAt ?? null,
          supply: Object.fromEntries(
            Object.entries(n.onchain.supply ?? { [PLUME_CHAIN_ID]: n.onchain.plumeSupply }).map(
              ([id, v]) => [id, round(v, 6) ?? 0],
            ),
          ),
          rate: n.onchain.rate,
          base: n.onchain.base,
          baseUsd: n.onchain.baseUsd,
          lastRateUpdate: n.onchain.lastRateUpdate,
          accountantPaused: n.onchain.accountantPaused,
          tellerPaused: n.onchain.tellerPaused,
          managementFee: round(n.onchain.managementFee, 6),
          performanceFee: round(n.onchain.performanceFee, 6),
          hurdleRate: round(n.onchain.hurdleRate, 6),
          historyFrom:
            n.historyOnchainFrom === null || n.historyOnchainFrom === undefined
              ? null
              : new Date(n.historyOnchainFrom).toISOString().slice(0, 10),
        }
      : null,
    fetchedAt: toIso(n.fetchedAt) ?? n.fetchedAt,
    apiFetchedAt: n.apiFetchedAt ? (toIso(n.apiFetchedAt) ?? n.apiFetchedAt) : null,
  };
}

/** One vault with the sources that were withheld from it, for `meta.withheld` and attribution. */
export function vaultDetailLicensed(
  d: VaultDetail,
  facts: FactRows,
  policy: LicencePolicy = LICENCE,
): { dto: VaultDetailDto; gated: SourceKey[]; sources: SourceKey[] } {
  const v = d.summary;
  const rowTags = tagsOf(gateSummary(v, policy));
  const raw = buildDetail(d, facts, vaultRow(v, policy));
  const r = applyLicence(raw, detailRules(v), policy);
  r.row.withheld = [...rowTags.withheld, ...r.withheld];
  r.row.sources = [...rowTags.sources, ...r.sources];
  return {
    dto: r.row,
    gated: [...rowTags.gated, ...r.gated],
    sources: r.row.sources.map((s) => s.source),
  };
}

/** One vault: the list row plus yield basis, access pathway, contract facts. */
export const vaultDetailDto = (d: VaultDetail, facts: FactRows, policy: LicencePolicy = LICENCE) =>
  vaultDetailLicensed(d, facts, policy).dto;

function buildDetail(d: VaultDetail, facts: FactRows, row: VaultRowDto): VaultDetailDto {
  const v = d.summary;
  const y = v.yield;
  const m = v.morpho;
  return {
    ...row,
    backfillComplete: v.coverage.complete,
    yieldBasis: y
      ? {
          source: y.source,
          basis: y.basis,
          merkl: y.merkl
            ? {
                apr: round(y.merkl.apr, 6) ?? 0,
                endsAt: toIso(y.merkl.endsAt),
                nativeApr: round(y.merkl.nativeApr, 6),
                url: y.merkl.url,
                fetchedAt: toIso(y.merkl.fetchedAt) ?? y.merkl.fetchedAt,
              }
            : null,
        }
      : null,
    access: access(d),
    price: {
      label: d.priceLabel,
      source: d.priceSource,
      change30d: round(d.change30d, 6),
      points: d.priceSeries.length,
    },
    holders: d.holders
      ? {
          count: d.holders.count,
          top10Share: round(d.holders.top10Share, 4) ?? 0,
          largestShare: round(d.holders.largestShare, 4) ?? 0,
        }
      : null,
    supplyTokens: fin(d.supply),
    liveSince: toIso(d.liveSince),
    withdrawals: d.withdrawals
      ? { count: d.withdrawals.count, last: toIso(d.withdrawals.last) }
      : null,
    morpho: m
      ? {
          version: m.version,
          address: m.address,
          chainId: m.chainId,
          asset: { symbol: m.asset.symbol, address: m.asset.address, decimals: m.asset.decimals },
          performanceFee: m.performanceFee,
          managementFee: m.managementFee,
          timelockSeconds: m.timelockSeconds,
          withdrawableAssets: fin(m.withdrawableAssets),
          apy: m.apy,
          allocations: m.allocations.map((x) => ({
            marketId: x.marketId,
            loanSymbol: x.loanSymbol,
            collateralSymbol: x.collateralSymbol,
            supplyAssets: x.supplyAssets,
            share: round(x.share, 6) ?? 0,
            supplyCap: fin(x.supplyCap),
          })),
        }
      : null,
    nest: v.nest ? nestDto(v.nest) : null,
    contracts: d.contracts.map((c) => ({
      id: `${c.chainId}:${c.address}`,
      chainId: c.chainId,
      chain: chainLabel(c.chainId),
      role: c.role,
      address: c.address,
      explorerUrl: explorer(c.chainId, c.address),
      startBlock: c.startBlock,
      syncedToBlock: c.syncedTo,
      backfillProgress: round(c.progress, 4) ?? 0,
    })),
    contractFacts: {
      note: 'Read from the chain and Sourcify at a block. A null field means the read failed or does not apply.',
      contracts: facts.contracts.map(factRow),
      admins: [...facts.admins.values()].map(factRow),
    },
  };
}
