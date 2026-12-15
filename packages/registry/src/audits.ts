import type { Provider } from './types';

/**
 * Smart-contract audit reports per provider, as the provider (or its GitHub repository) lists them.
 * Reviewed data: each entry was read at its listing page on `checkedAt`; reports link to the file
 * at that primary source. A provider without an entry has no audit recorded by us, which is not a
 * claim that none exists.
 */

export interface AuditReport {
  scope: string;
  auditor: string;
  /** YYYY-MM-DD or YYYY-MM, as precise as the source gives it. */
  date: string;
  reportUrl: string;
  /** Page the report is listed on. */
  listedAt: string;
  /** 'automated-scan': a tool's report, not a manual audit. */
  kind?: 'automated-scan';
}

export interface ProviderAudits {
  /** What the list covers and where the dates come from, one or two sentences. */
  note: string;
  checkedAt: string;
  reports: AuditReport[];
}

export const AUDITS_CHECKED_AT = '2026-12-15';

export const PROVIDER_AUDITS: Partial<Record<Provider, ProviderAudits>> = {
  morpho: {
    note: 'Vault V2, Vault V1.1 (MetaMorpho) and Morpho Blue, from the audits folders of Morpho’s GitHub repositories. Dates are those in the report file names.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Vault V2 (core)',
        auditor: 'ChainSecurity',
        date: '2025-09-15',
        reportUrl:
          'https://github.com/morpho-org/vault-v2/blob/main/audits/2025-09-15-chainsecurity.pdf',
        listedAt: 'https://github.com/morpho-org/vault-v2/tree/main/audits',
      },
      {
        scope: 'Vault V2 (core)',
        auditor: 'Blackthorn',
        date: '2025-09-15',
        reportUrl:
          'https://github.com/morpho-org/vault-v2/blob/main/audits/2025-09-15-blackthorn.pdf',
        listedAt: 'https://github.com/morpho-org/vault-v2/tree/main/audits',
      },
      {
        scope: 'Vault V2 (core)',
        auditor: 'Spearbit',
        date: '2025-09-15',
        reportUrl:
          'https://github.com/morpho-org/vault-v2/blob/main/audits/2025-09-15-spearbit.pdf',
        listedAt: 'https://github.com/morpho-org/vault-v2/tree/main/audits',
      },
      {
        scope: 'Vault V2 (core)',
        auditor: 'Zellic',
        date: '2025-07-15',
        reportUrl: 'https://github.com/morpho-org/vault-v2/blob/main/audits/2025-07-15-zellic.pdf',
        listedAt: 'https://github.com/morpho-org/vault-v2/tree/main/audits',
      },
      {
        scope: 'MetaMorpho V1.1 (Vault V1.1)',
        auditor: 'Spearbit (Cantina managed review)',
        date: '2025-02-20',
        reportUrl:
          'https://github.com/morpho-org/metamorpho/blob/main/audits/2025-02-20-metamorpho-v1.1-cantina-managed.pdf',
        listedAt: 'https://github.com/morpho-org/metamorpho/tree/main/audits',
      },
      {
        scope: 'MetaMorpho V1.1 (Vault V1.1)',
        auditor: 'OpenZeppelin',
        date: '2025-01-10',
        reportUrl:
          'https://github.com/morpho-org/metamorpho/blob/main/audits/2025-01-10-metamorpho-v1.1-open-zeppelin.pdf',
        listedAt: 'https://github.com/morpho-org/metamorpho/tree/main/audits',
      },
      {
        scope: 'Morpho Blue (core markets)',
        auditor: 'Spearbit (Cantina managed review)',
        date: '2023-11-13',
        reportUrl:
          'https://github.com/morpho-org/morpho-blue/blob/main/audits/2023-11-13-morpho-blue-cantina-managed-review.pdf',
        listedAt: 'https://github.com/morpho-org/morpho-blue/tree/main/audits',
      },
      {
        scope: 'Morpho Blue and Speed Jump IRM',
        auditor: 'OpenZeppelin',
        date: '2023-10-13',
        reportUrl:
          'https://github.com/morpho-org/morpho-blue/blob/main/audits/2023-10-13-morpho-blue-and-speed-jump-irm-open-zeppelin.pdf',
        listedAt: 'https://github.com/morpho-org/morpho-blue/tree/main/audits',
      },
    ],
  },
  euler: {
    note: 'Euler Vault Kit and Ethereum Vault Connector, from the audits folders of Euler’s GitHub repositories. Dates are from each report’s cover. Recent reports only; the folders hold more.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'EVK',
        auditor: 'Spearbit',
        date: '2024-07-05',
        reportUrl:
          'https://github.com/euler-xyz/euler-vault-kit/blob/master/audits/Spearbit_EVK_report.pdf',
        listedAt: 'https://github.com/euler-xyz/euler-vault-kit/tree/master/audits',
      },
      {
        scope: 'EVK',
        auditor: 'ChainSecurity',
        date: '2024-06-18',
        reportUrl:
          'https://github.com/euler-xyz/euler-vault-kit/blob/master/audits/ChainSecurity_EVK_report.pdf',
        listedAt: 'https://github.com/euler-xyz/euler-vault-kit/tree/master/audits',
      },
      {
        scope: 'EVK',
        auditor: 'OpenZeppelin',
        date: '2024-05-17',
        reportUrl:
          'https://github.com/euler-xyz/euler-vault-kit/blob/master/audits/OpenZeppelin_EVK_report.pdf',
        listedAt: 'https://github.com/euler-xyz/euler-vault-kit/tree/master/audits',
      },
      {
        scope: 'EVK (security assessment and formal verification)',
        auditor: 'Certora',
        date: '2024-08',
        reportUrl:
          'https://github.com/euler-xyz/euler-vault-kit/blob/master/audits/Certora_EVK_report.pdf',
        listedAt: 'https://github.com/euler-xyz/euler-vault-kit/tree/master/audits',
      },
      {
        scope: 'Euler v2 code competition (EVC, EVK and related)',
        auditor: 'Cantina (competition)',
        date: '2024-11-13',
        reportUrl:
          'https://github.com/euler-xyz/euler-vault-kit/blob/master/audits/Cantina_competition_report.pdf',
        listedAt: 'https://github.com/euler-xyz/euler-vault-kit/tree/master/audits',
      },
      {
        scope: 'EVK PR#288 setLTV() fix',
        auditor: 'Electisec',
        date: '2025-02-04',
        reportUrl:
          'https://github.com/euler-xyz/euler-vault-kit/blob/master/audits/Electisec_setLTV_report.pdf',
        listedAt: 'https://github.com/euler-xyz/euler-vault-kit/tree/master/audits',
      },
      {
        scope: 'EVC',
        auditor: 'Spearbit',
        date: '2024-05-17',
        reportUrl:
          'https://github.com/euler-xyz/ethereum-vault-connector/blob/master/audits/Euler%20Spearbit%20report.pdf',
        listedAt: 'https://github.com/euler-xyz/ethereum-vault-connector/tree/master/audits',
      },
      {
        scope: 'EVC',
        auditor: 'OpenZeppelin',
        date: '2024-04-16',
        reportUrl:
          'https://github.com/euler-xyz/ethereum-vault-connector/blob/master/audits/Euler%20OpenZeppelin%20report.pdf',
        listedAt: 'https://github.com/euler-xyz/ethereum-vault-connector/tree/master/audits',
      },
    ],
  },
  lagoon: {
    note: 'Lagoon vault releases, as listed in Lagoon’s docs. Auditor names are from each report’s cover.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Lagoon vault v0.5.2 (NM-1091)',
        auditor: 'Nethermind',
        date: '2026-10-02',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2FYIip33nXeS1Xxy1ndWNd%2FNM_1091_Lagoon.pdf?alt=media&token=2682fd5e-7915-4499-a94d-bca45663e612',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.6.0 (NM-0822)',
        auditor: 'Nethermind',
        date: '2026-05-25',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2Frk5VgBBMxx0fkaXD65tQ%2FNM_0822_Lagoon.pdf?alt=media&token=1afc48dd-0c6b-43aa-b358-946e87026279',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.6.0',
        auditor: 'Trail of Bits',
        date: '2026-05-11',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2F3Ig5AUs4tRCYQjsMIas1%2FToB-v0.6.0.pdf?alt=media&token=71eb59b5-e843-40df-a009-2a4354687fc9',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.5.0',
        auditor: 'Trail of Bits',
        date: '2026-03-04',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2FILDRIc5ZH9HblSRMBoLw%2FToB-v0.5.0.pdf?alt=media&token=de43990a-2cd4-4d7d-a216-d07aa493e03e',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.5.1 (NM-0581)',
        auditor: 'Nethermind',
        date: '2025-07-10',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2F9pXJSEmutn6clKhvly6m%2FNM_0581-FINAL_Lagoon.pdf?alt=media&token=b6e6194b-62ac-490c-a079-9805fb141d24',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.5.0 (NM-0534)',
        auditor: 'Nethermind',
        date: '2025-05-13',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2F8HkE2EU7hepf08gYGPsx%2FNM_0534_Lagoon.pdf?alt=media&token=5884c02c-9290-4e7e-bebf-07f9aad8ba51',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.4.0 (NM-0516)',
        auditor: 'Nethermind',
        date: '2025-04-17',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2F6ikCSitYVQQdDDcWfVdp%2FNM_0516_Lagoon.pdf?alt=media&token=87aeab5a-284c-4fc9-a210-e4ea168bac5e',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
      {
        scope: 'Lagoon vault v0.3.0 (NM-0499)',
        auditor: 'Nethermind',
        date: '2025-04-03',
        reportUrl:
          'https://2098527692-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F5vcVbvvRrtwZ0uaFrufF%2Fuploads%2Fcjt5DaNb1FBoKp1EL22z%2FNM_0499_Lagoon.pdf?alt=media&token=32994685-63a0-402e-804f-30170ec0733b',
        listedAt: 'https://docs.lagoon.finance/resources/audits',
      },
    ],
  },
  kamino: {
    note: 'Kamino Lend and Kamino vaults, from Kamino’s GitHub audits repository. Dates are from each report’s cover. Recent reports only; the repository holds more.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'klend 1.17.0 release',
        auditor: 'Certora',
        date: '2026-03',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_lend_certora_1.17.0.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'klend 1.16.0 and 1.17.0',
        auditor: 'OtterSec',
        date: '2026-03-30',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_lend_ottersec_1.16.0_and_1.17.0.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'klend 1.16.0 (term-based liquidation throttling, auto-rollover)',
        auditor: 'Certora',
        date: '2026-03',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_lend_certora_1.16.0.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'klend 1.15.0 (conditional liquidity)',
        auditor: 'OtterSec',
        date: '2026-03-16',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_lend_ottersec_1.15.0.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'klend 1.14.0 (withdraw queue)',
        auditor: 'Offside Labs',
        date: '2026-02',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_lend_offside_1.14.0.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'kvault vault rewards',
        auditor: 'OtterSec',
        date: '2026-03-19',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_vault_osec_vault_rewards.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'kvault 2.1.0 (redeem in kind)',
        auditor: 'OtterSec',
        date: '2026-03-19',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_vault_ottersec_2.1.0.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
      {
        scope: 'kvault 2.1.1 (vault rewards, PR78)',
        auditor: 'Certora',
        date: '2026-03',
        reportUrl:
          'https://github.com/Kamino-Finance/audits/blob/master/kamino_vault_certora_vault_rewards-2.1.1.pdf',
        listedAt: 'https://github.com/Kamino-Finance/audits',
      },
    ],
  },
  upshift: {
    note: 'Upshift vault contracts, as listed in Upshift’s docs, with month-level dates.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Stellar Vault',
        auditor: 'Halborn',
        date: '2026-04',
        reportUrl: 'https://docs.upshift.finance/audits/halborn-2026-04-stellar-vault.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'Atomic Vault',
        auditor: 'Hacken',
        date: '2026-04',
        reportUrl: 'https://docs.upshift.finance/audits/hacken-2026-04-atomic-vault.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'Instant Redemption Subaccount',
        auditor: 'Hacken',
        date: '2026-03',
        reportUrl:
          'https://docs.upshift.finance/audits/hacken-2026-03-instant-redemption-subaccount.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'AllocationWhitelist',
        auditor: 'Hacken',
        date: '2026-01',
        reportUrl: 'https://docs.upshift.finance/audits/hacken-2026-01-allocation-whitelist.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'Core Vault V2 + OFT receipt token',
        auditor: 'Hacken',
        date: '2025-12',
        reportUrl: 'https://docs.upshift.finance/audits/hacken-2025-12.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'Solana Vault',
        auditor: 'OtterSec',
        date: '2025-09',
        reportUrl: 'https://docs.upshift.finance/audits/ottersec-2025-09-solana-vault.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'Core Vault V2 (multi-asset)',
        auditor: 'Hacken',
        date: '2025-09',
        reportUrl: 'https://docs.upshift.finance/audits/hacken-2025-09.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
      {
        scope: 'Core Vault',
        auditor: 'ChainSecurity',
        date: '2025-01',
        reportUrl:
          'https://docs.upshift.finance/audits/chainsecurity-2025-01-august-core-vault.pdf',
        listedAt: 'https://docs.upshift.finance/resources/audits',
      },
    ],
  },
  nest: {
    note: 'Nest vault contracts, as listed in Nest’s docs; the last three are audits of the BoringVault code Nest vaults were first built on.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope:
          'Compliance and cross-chain updates: Morpho adapter and bundler, compliance proxy, CCTP refunds, composer controls',
        auditor: 'Cantina',
        date: '2026-09-16',
        reportUrl:
          'https://github.com/plumenetwork/nest-protocol/blob/main/audits/report_cantinacode_plume_2608.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'Nest protocol updates: accounting, CCTP, OVault, Morpho, Pendle, vault core',
        auditor: 'Cantina',
        date: '2026-07-03',
        reportUrl:
          'https://github.com/plumenetwork/nest-protocol/blob/main/audits/report_cantinacode_plume_2606.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'Integrated Nest vault stack: vault, share, accountant, cross-chain orchestration',
        auditor: 'Cantina',
        date: '2026-04-10',
        reportUrl:
          'https://github.com/plumenetwork/nest-protocol/blob/main/audits/report_cantinacode_2601.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'NestVault core: NestVault, NestAccountant, NestShare, NestVaultOFT',
        auditor: 'Cantina',
        date: '2026-01-07',
        reportUrl:
          'https://github.com/plumenetwork/nest-protocol/blob/main/audits/report-cantinacode-plume-2511.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'Cross-chain infrastructure: Nest CCTP relayer, OVault composer',
        auditor: 'Cantina',
        date: '2026-01-07',
        reportUrl:
          'https://github.com/plumenetwork/nest-protocol/blob/main/audits/report-cantinacode-plume-pr11.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'Legacy: Nucleus + Hyperlane integration (BoringVault)',
        auditor: 'Pashov',
        date: '2024-12-16',
        reportUrl:
          'https://github.com/Ion-Protocol/nucleus-boring-vault/blob/master/audit/pashov-hyperlane.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'Legacy: Nucleus cross-chain infrastructure (BoringVault)',
        auditor: 'Pashov',
        date: '2024-07-13',
        reportUrl:
          'https://github.com/Ion-Protocol/nucleus-boring-vault/blob/master/audit/pashov-boring-vault.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
      {
        scope: 'Legacy: BoringVault smart contracts',
        auditor: 'Spearbit',
        date: '2024-04-19',
        reportUrl:
          'https://github.com/Ion-Protocol/nucleus-boring-vault/blob/master/audit/spearbit-boring-vault-arctic-0.pdf',
        listedAt: 'https://docs.nest.credit/security-and-compliance/audits',
      },
    ],
  },
  accountable: {
    note: 'Accountable vault contracts, as listed in Accountable’s docs. The docs give no dates, so dates are from each report’s cover.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'NAV vault re-audit and deposit gateway (PR75)',
        auditor: 'Cyfrin',
        date: '2026-06-30',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2FTTow6ZmuGaj95pcGBUdf%2FAccountable_Cyfrin_pr75_2026-06-26.pdf?alt=media&token=fe0f4beb-8e83-43a1-8edd-442ca5cac9dc',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
      {
        scope: 'NAV vault and DVNPublisher (PR50)',
        auditor: 'Cyfrin',
        date: '2026-01-30',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2FXRzqYVrIbUsdL6pomQzE%2FAccountable_Cyfrin_pr50_2026-01-30.pdf?alt=media&token=5e750e01-eb02-4148-82e9-1bda97d60020',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
      {
        scope: 'Vaults protocol v1 re-audit',
        auditor: 'Cyfrin',
        date: '2026-01-30',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2FJH8JekBJPbpro4UZLYy8%2FAccountable_Cyfrin_2026-01-23.pdf?alt=media&token=92662b61-b57c-4b81-a8a9-412ce9a68131',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
      {
        scope: 'Vaults protocol v1 (Credit Vaults)',
        auditor: 'Quantstamp',
        date: '2025-10-16',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2FI1lzu3fVUD8alRDbl00g%2FAccountable_Quantstamp_2025-10-28.pdf?alt=media&token=48b64165-a342-4365-b589-4a31aebd5292',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
      {
        scope: 'Vaults protocol v1 (Credit Vaults)',
        auditor: 'Cyfrin',
        date: '2025-10-16',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2FN3QdwjHBJzlR6pAaE0Df%2FAccountable_Cyfrin_2025-10-16.pdf?alt=media&token=86eeb283-7fac-4b0b-bace-057d2f457c1d',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
      {
        scope: 'Vaults protocol v1 (Credit Vaults), formal verification',
        auditor: 'Cyfrin',
        date: '2025-10',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2Fyfhc5ZX1wP4SN63N3RNG%2FAccountable_Cyfrin_FV_2025-10-16.pdf?alt=media&token=0f0f24d0-8931-4393-b849-552e32acc7c5',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
      {
        scope: 'Vaults protocol v1 (Credit Vaults)',
        auditor: 'Alin Barbatei (ABA), independent',
        date: '2025-04-25',
        reportUrl:
          'https://3032054753-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F3cULuVMEbQOmkynE1mju%2Fuploads%2FodvulPShllzMSB3lFgcX%2FAccountable_ABA_2025-04-25.pdf?alt=media&token=a253d825-3219-4791-a329-681e7c87df76',
        listedAt:
          'https://docs.accountable.capital/accountable-documentation/vault-as-a-service/audits',
      },
    ],
  },
  avant: {
    note: 'Avant contracts, as listed in Avant’s docs. Dates are from each report’s cover.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'RequestManagerV2',
        auditor: 'Cyfrin',
        date: '2026-06-24',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FCcsm6eERNkzKwXOTE4QI%2FCyfrin-Avant-RequestManagerV2-Report-2026-06-24.pdf?alt=media&token=31b1a4df-2ceb-4eaa-977e-0f33154fea38',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'RequestManagerV2, formal verification (client repo Avant-Contracts-Max)',
        auditor: 'Cyfrin',
        date: '2026-06',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FFOfLp5biW5vzBzq7n7HK%2FCyfrin-Avant-RequestManagerV2-FV-Report-2026-06-24.pdf?alt=media&token=627fad52-88e8-4a91-bfa1-ff808d427ef7',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'Avant Max contracts',
        auditor: 'Cyfrin',
        date: '2025-08-27',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FmVn7SMlUpSDQgkeDdfpf%2FCyfrin-Avant-Contracts-Max-Report-2025-08-27..pdf?alt=media&token=e334d8b5-7ede-4d5d-acd5-0089804b3c86',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'Avant-Contracts-Max',
        auditor: 'Riley Holterhus (independent)',
        date: '2025-08-25',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FJRa5k4HyfKmlCmc5OEF8%2FRiley-Avant-Contracts-Max-Report-2025-08-26.pdf?alt=media&token=952297fc-9669-4b1f-9906-7b0d1b5a331c',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'Cross-chain ERC20 token bridge',
        auditor: 'Omniscia',
        date: '2025-04-01',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2F6gFfA5Y25KNKNS8N93ZC%2FOmniscia-Avant-Cross%3DChain-ERC20-Token-Bridge-Report-2025-04-01.pdf?alt=media&token=4bdf7851-1387-4348-928b-5e2ec8985338',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'avUSD Minting v2',
        auditor: 'Omniscia',
        date: '2025-03-31',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FyxLfLGfwlU7PWu0VBswY%2FOmniscia-Avant-AvUSD-Minting-v2-Report-2025-03-31.pdf?alt=media&token=c72fd487-f9e6-4426-ba30-a7790f4fbbd9',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'avUSD system',
        auditor: 'Omniscia',
        date: '2024-07-13',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FZxJC7e2hD0rgDb8RaWrt%2FOmniscia-Avant-avUSD-System-Report-2024-07-13.pdf?alt=media&token=cb46ec1f-c27a-4beb-8335-1c7bb9b1d3c3',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
      {
        scope: 'avUSD contracts',
        auditor: 'Dedaub',
        date: '2024-06-06',
        reportUrl:
          'https://3192817152-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FbHGCy9ZAt2CTConSzjAq%2Fuploads%2FGtOr3Rn7KQk2mvuQzdd1%2FDedaub-Avant-USD-Report-2024-06-06.pdf?alt=media&token=74a6764e-ba62-43ea-afaa-0da6e8d1ca3d',
        listedAt: 'https://docs.avantprotocol.com/security/contract-and-opsec-audits',
      },
    ],
  },
  atoma: {
    note: 'Atoma lists one report: an automated scan, which its own page says was not manually reviewed, so it is not a full audit.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope:
          'AtomaVault.sol (automated AI scan, not a manual audit; 12 findings: 4 medium, 7 low, 1 informational)',
        auditor: 'Nethermind AuditAgent (automated tool)',
        date: '2026-09-16',
        reportUrl:
          'https://1248180640-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fbixb58v1nJ6JAZwGeVWQ%2Fuploads%2Fgit-blob-376fc3a2ef16a13d2b903d6297a0d4f7420f4fc6%2Fnethermind_atoma_agentic_audit.pdf?alt=media',
        listedAt: 'https://docs.atoma.fi/security/agentic-audit',
        kind: 'automated-scan',
      },
    ],
  },
  midas: {
    note: 'Midas contracts, as listed in Midas’s docs. The eight most recent are shown; the page lists more.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope:
          'midas-apps/contracts branch feat/2026-q2-contracts-scope-extended (initial commit f29d830): DepositVault and RedemptionVault variants (Aave, MToken, Morpho, USTB), mToken, abstract, access, feeds, interfaces, libraries',
        auditor: 'Certora',
        date: '2026-09',
        reportUrl:
          'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FZ7VhBflvoHdjH5Q8moyI%2FCertora-Midas-FinalReport.pdf?alt=media&token=b1cc5262-2628-452e-a228-2c762d5ed47f',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope:
          'mTokenMinBalance and mTokenPermissionedMinBalance (PR#242, midas-apps/contracts), v2',
        auditor: 'Côme du Crest',
        date: '2026-07-29',
        reportUrl:
          'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FgIPe28FzRnYDaKxh3KSd%2F202607_Come_Audit_mtoken_min_v2.pdf?alt=media&token=78fd7da5-c26a-4155-8204-ae9f110dc74c',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope:
          'mToken burner integration fix: contracts updated by PR#234 (commit 0xa9d604a) of midas-apps/contracts',
        auditor: 'Côme du Crest',
        date: '2026-07-06',
        reportUrl:
          'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2Fjtf0Vy1cUZmEb4c3cIp0%2FMidas_Audit.pdf?alt=media&token=72d54f6a-df4e-46b3-a302-d2e339e7e007',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope: 'mTokenPermissioned contract (PR 194, midas-apps/contracts, commit 0xff4d994)',
        auditor: 'Côme du Crest',
        date: '2026-03-30',
        reportUrl:
          'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FuCVjcb3C61kVZAnOHzEh%2FMidas_Audit.pdf?alt=media&token=0597709f-58cc-47f6-9d41-3918e055adab',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope:
          'Vault strategy integration: deposit/redeem vaults for Aave, Morpho and mToken (PR 185, midas-apps/contracts)',
        auditor: 'Côme du Crest',
        date: '2026-03-26',
        reportUrl:
          'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FGYxwHFGmFreUK1Ba05vD%2FMidas_Audit.pdf?alt=media&token=51b6ad28-876b-463e-ab65-52f8a13d84f1',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope:
          'LayerZero OFT and Axelar bridge contracts in contracts/misc (commit 0x98da740, fixes 0x7d215c1)',
        auditor: 'Côme du Crest',
        date: '2025-11-15',
        reportUrl:
          'https://content.gitbook.com/content/MndxFHqGeA4nzBBeKDTV/blobs/cG2DzBqPRVpDArw2ZYQX/Midas_Audit.pdf',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope: 'Issuance vault max supply update (PR 80, midas-apps/contracts)',
        auditor: 'Côme du Crest',
        date: '2025-08-30',
        reportUrl:
          'https://content.gitbook.com/content/MndxFHqGeA4nzBBeKDTV/blobs/U7RgZG9XFxiT2xa58tV4/Midas_Audit.pdf',
        listedAt: 'https://docs.midas.app/security/audits',
      },
      {
        scope:
          'Growth oracle: CustomAggregatorV3CompatibleFeedGrowth.sol and IAggregatorV3CompatibleFeedGrowth.sol (midas-apps/contracts commit c215b378)',
        auditor: 'Sherlock',
        date: '2025-07-31',
        reportUrl:
          'https://content.gitbook.com/content/MndxFHqGeA4nzBBeKDTV/blobs/05NrCNRoaG6pUpNcSmCk/Midas_Sherlock_Audit.pdf',
        listedAt: 'https://docs.midas.app/security/audits',
      },
    ],
  },
  // On-chain savings tokens: scope and auditor come from the report file names, all the listing gives.
  sky: {
    note: 'sUSDS (Savings USDS) only, from the audit folder of the susds branch of sky-ecosystem/sdai. Dates are those in the file names.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'sUSDS (Savings USDS)',
        auditor: 'ChainSecurity',
        date: '2024-09-30',
        reportUrl:
          'https://github.com/sky-ecosystem/sdai/blob/susds/audit/20240930-ChainSecurity_MakerDAO_Savings_USDS_audit.pdf',
        listedAt: 'https://github.com/sky-ecosystem/sdai/tree/susds/audit',
      },
      {
        scope: 'sUSDS (Savings USDS)',
        auditor: 'Cantina',
        date: '2024-09-26',
        reportUrl:
          'https://github.com/sky-ecosystem/sdai/blob/susds/audit/20240926-cantina-report-maker-susds.pdf',
        listedAt: 'https://github.com/sky-ecosystem/sdai/tree/susds/audit',
      },
    ],
  },
  centrifuge: {
    note: 'Centrifuge protocol, from the docs/audits folder of centrifuge/protocol (pinned commit), which covers 2023 to 2026. Dates are the year and month in the file names; undated files and the out-of-scope folder are left out.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Centrifuge protocol',
        auditor: 'Sherlock',
        date: '2026-11',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-11-Sherlock.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Not named (file name: FV)',
        date: '2026-09',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-09-FV.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Sherlock',
        date: '2026-09',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-09-Sherlock.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2026-09',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-09-burraSec.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Not named (file name: FV)',
        date: '2026-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-08-FV.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Sherlock',
        date: '2026-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-08-Sherlock.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (ShareManager)',
        auditor: 'burraSec',
        date: '2026-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-08-burraSec-ShareManager.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (v3.3)',
        auditor: 'burraSec',
        date: '2026-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-08-burraSec-v3.3.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (bridge)',
        auditor: 'burraSec',
        date: '2026-07',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-07-burraSec-bridge.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (v3.3)',
        auditor: 'burraSec',
        date: '2026-07',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-07-burraSec-v3.3.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (v3.3)',
        auditor: 'yAudit',
        date: '2026-06',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-06-yAudit-v3.3.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (onchain-pm)',
        auditor: 'Sherlock',
        date: '2026-04',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-04-Sherlock-onchain-pm.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (onchain-pm)',
        auditor: 'burraSec',
        date: '2026-04',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-04-burraSec-onchain-pm.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (onchain-pm)',
        auditor: 'xmxanuel',
        date: '2026-03',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-03-xmxanuel-onchain-pm.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol (deployment)',
        auditor: 'Sherlock',
        date: '2026-02',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-02-Sherlock-deployment.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'yAudit',
        date: '2026-01',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2026-01-yAudit.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Sherlock (Blackthorn)',
        date: '2025-12',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-12-Sherlock-Blackthorn.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'xmxanuel',
        date: '2025-12',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-12-xmxanuel.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2025-10',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-10-burraSec.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'yAudit',
        date: '2025-10',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-10-yAudit.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2025-09',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-09-burraSec.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Cantina',
        date: '2025-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-08-Cantina.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2025-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-08-burraSec.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'xmxanuel',
        date: '2025-07',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-07-xmxanuel.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'yAudit',
        date: '2025-07',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-07-yAudit.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Cantina',
        date: '2025-05',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-05-Cantina.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2025-05',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-05-burraSec.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Recon',
        date: '2025-04',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-04-Recon.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2025-04',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-04-burraSec-1.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'burraSec',
        date: '2025-04',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-04-burraSec-2.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'xmxanuel',
        date: '2025-03',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-03-xmxanuel.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Cantina',
        date: '2025-02',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2025-02-Cantina.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Spearbit',
        date: '2024-08',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2024-08-Spearbit.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Cantina',
        date: '2023-10',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2023-10-Cantina.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'Code4rena',
        date: '2023-09',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2023-09-Code4rena.md',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
      {
        scope: 'Centrifuge protocol',
        auditor: 'SRLabs',
        date: '2023-09',
        reportUrl:
          'https://github.com/centrifuge/protocol/blob/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits/2023-09-SRLabs.pdf',
        listedAt:
          'https://github.com/centrifuge/protocol/tree/98c2e4b5e07d8e24340f6cf58f88fbfdcb8097c6/docs/audits',
      },
    ],
  },
};
