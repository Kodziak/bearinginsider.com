import { getEquities, getEquity, getEquityGroups, type Equity } from './equities';
import { hasSupply, tokens } from './equities-list';
import { usd } from './format';
import { issuerName } from './equity-issuers';
import { ogAsOf, ogCard, ogProduct } from './og';
import { homeOg } from './og-pages';

const SOURCE = (iso: string | null) =>
  `Backed public API and on-chain reads${iso ? ` · as of ${ogAsOf(iso)}` : ''}`;

/** Share card of /equities. Any failure falls back to the home card, so it never 500s. */
export async function equitiesOg() {
  try {
    const d = await getEquities();
    if (!d.equities.length) throw new Error('empty');
    const tvl = d.equities.reduce((s, e) => s + (e.tvl ?? 0), 0);
    return await ogCard({
      title: 'Tokenized',
      accent: 'equities',
      subtitle: 'xStocks by Backed: issuer-reported TVL and supply, by asset and chain',
      stats: [
        { label: 'Assets listed', value: String(d.equities.length) },
        { label: 'Issuer-reported TVL', value: usd(tvl) },
        { label: 'With circulating supply', value: String(d.equities.filter(hasSupply).length) },
      ],
      source: SOURCE(d.fetchedAt.market ?? d.fetchedAt.catalog),
    });
  } catch {
    return homeOg();
  }
}

/** Share card of one asset page. */
export async function equityOg(slug: string) {
  try {
    const e = await getEquity(slug);
    if (!e) throw new Error('unknown');
    return await ogProduct({
      kicker: `${e.symbol}${e.underlyingSymbol ? ` · ${e.underlyingSymbol}` : ''} · Backed Assets (JE) Limited`,
      name: e.name.replaceAll('₮', 'T'),
      sub: e.exchangeName ?? undefined,
      headline: {
        label: 'TVL, issuer-reported',
        value: usd(e.tvl),
        note: `${tokens(e.circulating)} circulating`,
      },
      rows: [
        { k: 'Quote', v: e.quote === null ? '—' : `$${e.quote.toFixed(2)}` },
        { k: 'Chains', v: String(e.chainsDeployed) },
        { k: 'Outside Backed wallets', v: tokens(e.outsideTotal) },
      ],
      source: SOURCE(e.quotesAt ?? e.porAt),
    });
  } catch {
    return homeOg();
  }
}

/** Share card of one stock page: its tokens across issuers. */
export async function stockOg(slug: string) {
  try {
    const g = await getEquityGroups();
    const group = g.bySlug.get(slug);
    if (!group) throw new Error('unknown');
    const rows = group.tokens.map((t) => g.tokens.get(t)).filter((e): e is Equity => !!e);
    if (!rows.length) throw new Error('empty');
    const issuers = [...new Set(rows.map((e) => e.issuer))];
    const priced = rows.filter((e) => e.tvl !== null);
    const tvl = priced.reduce((s, e) => s + (e.tvl ?? 0), 0);
    const chains = new Set(
      rows.flatMap((e) => (e.chains.length ? e.chains.map((c) => c.label) : e.networks)),
    );
    const at = rows
      .map((e) => e.quotesAt ?? e.porAt ?? e.chains.find((c) => c.blockTime)?.blockTime ?? null)
      .filter((v): v is string => !!v)
      .toSorted()
      .at(-1);
    return await ogProduct({
      kicker: `${group.ticker}${group.isin ? ` · ${group.isin}` : ''} · tokenized`,
      name: group.name.replaceAll('₮', 'T'),
      sub: issuers.map(issuerName).join(', '),
      headline: {
        label: 'TVL where priced',
        value: priced.length ? usd(tvl) : '—',
        note: priced.length
          ? `${[...new Set(priced.map((e) => issuerName(e.issuer)))].join(', ')} only`
          : 'No issuer gives a price',
      },
      rows: [
        { k: 'Issuers', v: String(issuers.length) },
        { k: 'Tokens', v: String(rows.length) },
        { k: 'Chains', v: String(chains.size) },
      ],
      source: `Issuer APIs and on-chain reads${at ? ` · as of ${ogAsOf(at)}` : ''}`,
    });
  } catch {
    return homeOg();
  }
}
