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
  ember: {
    note: 'Ember vault contracts on EVM chains, Sui and Solana, as listed on Ember’s security page. Dates are those on the report covers.',
    checkedAt: '2026-12-16',
    reports: [
      {
        scope: 'Solana vaults',
        auditor: 'OtterSec',
        date: '2026-11-10',
        reportUrl: 'https://ember.so/documents/solana_ember_vaults.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Share token bridging over Chainlink CCIP (EVM)',
        auditor: 'OtterSec',
        date: '2026-10-29',
        reportUrl: 'https://ember.so/documents/ember_vaults_chainlink_ccip_final.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Ember Atomic liquidity vault (Sui)',
        auditor: 'OtterSec',
        date: '2026-10-05',
        reportUrl: 'https://ember.so/documents/ember_vaults_sui_atomic_liquidity_vault_audit.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Ember Atomic liquidity vault (EVM)',
        auditor: 'OtterSec',
        date: '2026-08-12',
        reportUrl: 'https://ember.so/documents/ember_vaults_evm_atomic_liquidity_vault_audit.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Asynchronous deposits (EVM)',
        auditor: 'OtterSec',
        date: '2026-07-06',
        reportUrl: 'https://ember.so/documents/ember_vaults_evm_async_deposits_audit.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Timelock and guardian (EVM)',
        auditor: 'OtterSec',
        date: '2026-06-09',
        reportUrl: 'https://ember.so/documents/ember_vaults_evm_timelock_audit.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Share token bridging over LayerZero (EVM)',
        auditor: 'OtterSec',
        date: '2026-05-05',
        reportUrl: 'https://ember.so/documents/ember_vaults_evm_oft_audit.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Vault contracts (EVM)',
        auditor: 'OtterSec',
        date: '2026-01-12',
        reportUrl: 'https://ember.so/documents/evm_ottersec_vaults_audit_jan_25.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Vaults with several deposit coins (Sui)',
        auditor: 'Asymptotic',
        date: '2026-01-05',
        reportUrl: 'https://ember.so/documents/ember_asymptotic_jan_25.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Vaults with several deposit coins (Sui)',
        auditor: 'OtterSec',
        date: '2025-12-19',
        reportUrl: 'https://ember.so/documents/ember_vaults_multi_collat.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Vault contracts (Sui)',
        auditor: 'Asymptotic',
        date: '2025-12-10',
        reportUrl: 'https://ember.so/documents/Asymptotic_Audit_of_Bluefin_Ember.pdf',
        listedAt: 'https://ember.so/security',
      },
      {
        scope: 'Vault contracts (Sui)',
        auditor: 'OtterSec',
        date: '2025-09-09',
        reportUrl: 'https://ember.so/documents/ember_otterSec_sep_25.pdf',
        listedAt: 'https://ember.so/security',
      },
    ],
  },
  pareto: {
    note: 'Credit vault contracts, as listed on Pareto’s audits page (docs.pareto.credit). The reports are PDFs on Google Drive; each link was opened on 2026-12-16 and its file name read. Dates are the ones in the file names, which are not always the month the docs page gives: the page lists the 2026-06-03 report as May 2026. Pareto says the index does not state which source revision each report covers. Three reports on USP, which we do not list, are left out.',
    checkedAt: '2026-12-16',
    reports: [
      {
        scope: 'Credit vaults, default management',
        auditor: 'Sherlock (0x52)',
        date: '2026-09-04',
        reportUrl: 'https://drive.google.com/file/d/1lOnEgk9CKCFZ-GXictLkcj4yC4vO7hb5/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock (0x52)',
        date: '2026-06-17',
        reportUrl: 'https://drive.google.com/file/d/1tkpk3Rl-O5JWPN0jT2717DtFUnpksRlB/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock (0x52)',
        date: '2026-06-03',
        reportUrl: 'https://drive.google.com/file/d/1K8K84VQrejNZnRzvjuIFMPHMw2ReWoQH/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock (0x52)',
        date: '2026-03-16',
        reportUrl: 'https://drive.google.com/file/d/1UwmUQX-9VwK-2FIkKOu_62k4Lm-gC1K-/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock (0x52)',
        date: '2026-02-23',
        reportUrl: 'https://drive.google.com/file/d/1B5VFcZMcf8KVbBkslmfutIzHmraOkdUX/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock (0x52)',
        date: '2026-01-21',
        reportUrl: 'https://drive.google.com/file/d/1V1LP5WR01QxHN8M51OXG6N7vrG9b2d0Y/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock (0x52)',
        date: '2025-08-20',
        reportUrl: 'https://drive.google.com/file/d/1n8RNsqN7hXcQHwtmksKHYhW8zXVfiDB5/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Sherlock',
        date: '2025-01-22',
        reportUrl: 'https://drive.google.com/file/d/1ONqxBgT1GvdYoA-QBAQ7OGlBDicQ4xcI/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults, withdraw queue contract',
        auditor: 'Hans Friese',
        date: '2024-11-06',
        reportUrl: 'https://drive.google.com/file/d/1bu-K45CsMWeIST676uEyIgTSAOImDtXe/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults, deposit queue contract',
        auditor: 'Hans Friese',
        date: '2024-10-16',
        reportUrl: 'https://drive.google.com/file/d/1aIGWfo1-WXTgE3DfLfZYyJ6NNs8-esNT/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Hans Friese',
        date: '2024-10-08',
        reportUrl: 'https://drive.google.com/file/d/1rTfKCkQbhVEk6qgYsluuHD2acXRxA4e1/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
      {
        scope: 'Credit vaults',
        auditor: 'Hans Friese',
        date: '2024-08-06',
        reportUrl: 'https://drive.google.com/file/d/1nr5kvwheKoYBDWe4M5DotKcapHWoqFSh/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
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
  ethena: {
    note: 'USDe, its minting contract and sUSDe staking, from the audits page of Ethena’s docs. Dates are those in the reports; Quantstamp and Code4rena are dated by the completion date on that page. ENA, sENA, LP staking and USDtb audits and the economic risk reports on the same page are left out.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'USDe minting (EthenaMinting V2)',
        auditor: 'Pashov Audit Group',
        date: '2024-05-23',
        reportUrl:
          'https://596495599-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FsBsPyff5ft3inFy9jyjt%2Fuploads%2FJHbdthPqKCPoZFzrpryW%2Fv2-audit.pdf?alt=media&token=68bbdbae-4fcf-4e90-ad20-8c4d6a5a29a0',
        listedAt: 'https://docs.ethena.fi/resources/audits',
      },
      {
        scope: 'USDe, minting and sUSDe staking (public contest)',
        auditor: 'Code4rena',
        date: '2023-11-13',
        reportUrl: 'https://code4rena.com/contests/2023-10-ethena-labs#top',
        listedAt: 'https://docs.ethena.fi/resources/audits',
      },
      {
        scope: 'USDe, minting and sUSDe staking',
        auditor: 'Spearbit (Cantina managed review)',
        date: '2023-10-31',
        reportUrl:
          'https://596495599-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FsBsPyff5ft3inFy9jyjt%2Fuploads%2FsX7xO54StGnS6RlZM0Qa%2FSpearbit%20_Ethena_v2_Final_report-ethena__1_.pdf?alt=media&token=d0968065-7e4d-4661-b53f-a1d5181c30bd',
        listedAt: 'https://docs.ethena.fi/resources/audits',
      },
      {
        scope: 'USDe, minting and sUSDe staking',
        auditor: 'Pashov',
        date: '2023-10-21',
        reportUrl:
          'https://596495599-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FsBsPyff5ft3inFy9jyjt%2Fuploads%2FzUZDAQ77jrhUOIMqFka9%2FEthena-security-review%20(1).pdf?alt=media&token=0358ec8b-36fe-4166-a159-2c782a9f8d40',
        listedAt: 'https://docs.ethena.fi/resources/audits',
      },
      {
        scope: 'USDe, minting and sUSDe staking',
        auditor: 'Quantstamp',
        date: '2023-10-18',
        reportUrl:
          'https://596495599-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FsBsPyff5ft3inFy9jyjt%2Fuploads%2F17Ucep7IYMBZ6mAHGLyw%2FEthena%20Final%20Report%20(1).pdf?alt=media&token=51a6a101-516e-4984-8360-14daf860a961',
        listedAt: 'https://docs.ethena.fi/resources/audits',
      },
      {
        scope: 'First version of the minting, staking and lending contracts (file marked draft)',
        auditor: 'Zellic',
        date: '2023-07-05',
        reportUrl:
          'https://596495599-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FsBsPyff5ft3inFy9jyjt%2Fuploads%2FGZbd1DrrG3YmnTlJnTHa%2FEthena%20-%20Zellic%20Audit%20Report%20Draft.pdf?alt=media&token=2e65890c-6724-49b7-97f4-6d2223ba086e',
        listedAt: 'https://docs.ethena.fi/resources/audits',
      },
    ],
  },
  spark: {
    note: 'Spark savings vaults, the Spark Liquidity Layer controller and SparkLend, from the audits folders of Spark’s GitHub repositories (pinned commits). Dates are those on the report covers. SparkLend is based on Aave v3; the audits of Aave v3 itself are left out.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Boosted Spark Savings Vault',
        auditor: 'ChainSecurity',
        date: '2026-08-17',
        reportUrl:
          'https://github.com/sparkdotfi/spark-boosted-vault/blob/dc7a9d09df733506f82703e23fa450828cb418f7/audits/v100-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-boosted-vault/tree/dc7a9d09df733506f82703e23fa450828cb418f7/audits',
      },
      {
        scope: 'Permissionless withdrawals from the Liquidity Layer (savings vaults)',
        auditor: 'ChainSecurity',
        date: '2026-08-17',
        reportUrl:
          'https://github.com/sparkdotfi/permissionless-withdrawals/blob/9c330b396706de7c8cb3389b9cd7ee46e5bcc06f/audits/v100-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/permissionless-withdrawals/tree/9c330b396706de7c8cb3389b9cd7ee46e5bcc06f/audits',
      },
      {
        scope: 'Boosted Spark Savings Vault',
        auditor: 'Cantina',
        date: '2026-08-14',
        reportUrl:
          'https://github.com/sparkdotfi/spark-boosted-vault/blob/dc7a9d09df733506f82703e23fa450828cb418f7/audits/v100-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-boosted-vault/tree/dc7a9d09df733506f82703e23fa450828cb418f7/audits',
      },
      {
        scope: 'Permissionless withdrawals from the Liquidity Layer (savings vaults)',
        auditor: 'Cantina',
        date: '2026-08-14',
        reportUrl:
          'https://github.com/sparkdotfi/permissionless-withdrawals/blob/9c330b396706de7c8cb3389b9cd7ee46e5bcc06f/audits/v100-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/permissionless-withdrawals/tree/9c330b396706de7c8cb3389b9cd7ee46e5bcc06f/audits',
      },
      {
        scope: 'Savings Vault Intents (large withdrawal requests)',
        auditor: 'Cantina',
        date: '2026-03-11',
        reportUrl:
          'https://github.com/sparkdotfi/spark-savings-intents/blob/20d9a5b521e3c7d70af1988413e7e02b640c520e/audits/v100-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-savings-intents/tree/20d9a5b521e3c7d70af1988413e7e02b640c520e/audits',
      },
      {
        scope: 'Savings Vault Intents (large withdrawal requests)',
        auditor: 'ChainSecurity',
        date: '2026-03-11',
        reportUrl:
          'https://github.com/sparkdotfi/spark-savings-intents/blob/20d9a5b521e3c7d70af1988413e7e02b640c520e/audits/v100-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-savings-intents/tree/20d9a5b521e3c7d70af1988413e7e02b640c520e/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.10.0',
        auditor: 'Cantina',
        date: '2026-02-25',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v1100-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'SparkLend Advanced v1.6.0 (oracles and rate strategies)',
        auditor: 'Cantina',
        date: '2026-02-25',
        reportUrl:
          'https://github.com/sparkdotfi/sparklend-advanced/blob/cf5bc269af45b7a3b7a8e4e07ee5bbb0f65e5f76/audits/v160-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/sparklend-advanced/tree/cf5bc269af45b7a3b7a8e4e07ee5bbb0f65e5f76/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.10.0',
        auditor: 'ChainSecurity',
        date: '2026-02-17',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v1100-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'SparkLend Advanced v1.6.0 (oracles and rate strategies)',
        auditor: 'ChainSecurity',
        date: '2026-02-17',
        reportUrl:
          'https://github.com/sparkdotfi/sparklend-advanced/blob/cf5bc269af45b7a3b7a8e4e07ee5bbb0f65e5f76/audits/v160-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/sparklend-advanced/tree/cf5bc269af45b7a3b7a8e4e07ee5bbb0f65e5f76/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.9.0 (file marked draft)',
        auditor: 'Cantina',
        date: '2026-01-06',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v190-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.9.0',
        auditor: 'Certora',
        date: '2025-12',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v190-certora-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.8.0',
        auditor: 'Cantina',
        date: '2025-11-14',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v180-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Vaults V2 v1.0.1 (savings vaults)',
        auditor: 'Cantina',
        date: '2025-10-01',
        reportUrl:
          'https://github.com/sparkdotfi/spark-vaults-v2/blob/51c6d7a1da85944804ba87234f2eac13dba8330e/audits/v101-cantina.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-vaults-v2/tree/51c6d7a1da85944804ba87234f2eac13dba8330e/audits',
      },
      {
        scope: 'Spark Vaults V2 v1.0.1 (savings vaults)',
        auditor: 'ChainSecurity',
        date: '2025-10-01',
        reportUrl:
          'https://github.com/sparkdotfi/spark-vaults-v2/blob/51c6d7a1da85944804ba87234f2eac13dba8330e/audits/v101-chainsecurity.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-vaults-v2/tree/51c6d7a1da85944804ba87234f2eac13dba8330e/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.8.0 (file marked draft)',
        auditor: 'Certora',
        date: '2025-10',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v180-certora-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Vaults V2 v1.0.0 (savings vaults)',
        auditor: 'Cantina',
        date: '2025-09-19',
        reportUrl:
          'https://github.com/sparkdotfi/spark-vaults-v2/blob/51c6d7a1da85944804ba87234f2eac13dba8330e/audits/v100-cantina.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-vaults-v2/tree/51c6d7a1da85944804ba87234f2eac13dba8330e/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.7.0',
        auditor: 'Cantina',
        date: '2025-09-11',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v170-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.7.0',
        auditor: 'ChainSecurity',
        date: '2025-09-11',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v170-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Vaults V2 v1.0.0 (savings vaults)',
        auditor: 'ChainSecurity',
        date: '2025-09-09',
        reportUrl:
          'https://github.com/sparkdotfi/spark-vaults-v2/blob/51c6d7a1da85944804ba87234f2eac13dba8330e/audits/v100-chainsecurity.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-vaults-v2/tree/51c6d7a1da85944804ba87234f2eac13dba8330e/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.6.0',
        auditor: 'Cantina',
        date: '2025-08-18',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v160-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.6.0',
        auditor: 'ChainSecurity',
        date: '2025-08-18',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v160-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.5.0',
        auditor: 'Cantina',
        date: '2025-07-23',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v150-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.5.0',
        auditor: 'ChainSecurity',
        date: '2025-07-23',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v150-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.4.0',
        auditor: 'Cantina',
        date: '2025-04-08',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v140-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.4.0',
        auditor: 'ChainSecurity',
        date: '2025-04-03',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v140-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.3.0',
        auditor: 'Cantina',
        date: '2025-03-28',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v130-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.3.0',
        auditor: 'ChainSecurity',
        date: '2025-03-28',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v130-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'SparkLend Advanced v1.5.0 (oracles and rate strategies)',
        auditor: 'ChainSecurity',
        date: '2025-03-12',
        reportUrl:
          'https://github.com/sparkdotfi/sparklend-advanced/blob/cf5bc269af45b7a3b7a8e4e07ee5bbb0f65e5f76/audits/v150-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/sparklend-advanced/tree/cf5bc269af45b7a3b7a8e4e07ee5bbb0f65e5f76/audits',
      },
      {
        scope: 'Spark USDC Vault (sUSDC; file marked draft)',
        auditor: 'Cantina',
        date: '2025-02-26',
        reportUrl:
          'https://github.com/sparkdotfi/spark-vaults/blob/78d37c8919f0d8c9943db02b9bca7077b6c38c10/audits/20250226-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-vaults/tree/78d37c8919f0d8c9943db02b9bca7077b6c38c10/audits',
      },
      {
        scope: 'Spark USDC Vault (sUSDC)',
        auditor: 'ChainSecurity',
        date: '2025-01-24',
        reportUrl:
          'https://github.com/sparkdotfi/spark-vaults/blob/78d37c8919f0d8c9943db02b9bca7077b6c38c10/audits/20250124-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-vaults/tree/78d37c8919f0d8c9943db02b9bca7077b6c38c10/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.1.0',
        auditor: 'Cantina',
        date: '2024-12-13',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v110-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.1.0',
        auditor: 'ChainSecurity',
        date: '2024-12-13',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v110-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.0.0',
        auditor: 'Cantina',
        date: '2024-10-23',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v100-cantina-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.0.0',
        auditor: 'ChainSecurity',
        date: '2024-10-22',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v100-chainsecurity-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'Spark Liquidity Layer: ALM Controller v1.0.0 beta',
        auditor: 'Cantina',
        date: '2024-09-25',
        reportUrl:
          'https://github.com/sparkdotfi/spark-alm-controller/blob/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits/v100-cantina-beta-audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/spark-alm-controller/tree/9c7dffe3c1171428684bc63cbbfb17e23b8a7bf3/audits',
      },
      {
        scope: 'SparkLend core updates (changes on top of Aave v3)',
        auditor: 'ChainSecurity',
        date: '2024-03-15',
        reportUrl:
          'https://github.com/sparkdotfi/sparklend-v1-core/blob/242230b4b7789298d8500b718767f0d65d4c6513/audits/ChainSecurity_Sparklend_Core_Updates_audit.pdf',
        listedAt:
          'https://github.com/sparkdotfi/sparklend-v1-core/tree/242230b4b7789298d8500b718767f0d65d4c6513/audits',
      },
    ],
  },
  maple: {
    note: 'Maple v2 core, the Syrup contracts and the cross-chain receiver, from the audits folders of Maple’s GitHub repositories (pinned commits). Dates are those on the report covers, or the last day of the audit where the cover has none; Maple’s docs group some reports under an earlier or later month.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Shared strategies release (pools, globals, strategy managers)',
        auditor: 'Cantina',
        date: '2026-10-15',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2026-november/Cantina-Maple-Finance-Modular-Oct-2026.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2026-november',
      },
      {
        scope: 'Shared strategies release (pools, globals, strategy managers)',
        auditor: 'Sherlock',
        date: '2026-09-18',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2026-november/Sherlock-Maple-Finance-Modular-Sep-2026.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2026-november',
      },
      {
        scope: 'CCIP Receiver (cross-chain deposits and redemptions)',
        auditor: 'Sigma Prime',
        date: '2026-01',
        reportUrl:
          'https://github.com/maple-labs/maple-cross-chain-receiver/blob/72f97be7ed2131edb537d97a2b6ab24311cc7ac3/audits/2026-january/SigmaPrime-Chainlink-Maple.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-cross-chain-receiver/tree/72f97be7ed2131edb537d97a2b6ab24311cc7ac3/audits/2026-january',
      },
      {
        scope: 'Withdrawal Manager (queue) v2.0.0',
        auditor: 'Spearbit',
        date: '2025-11-25',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-november/Spearbit-Maple-Finance-WM-Nov-2025.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-november',
      },
      {
        scope: 'CCIP Receiver (cross-chain deposits and redemptions)',
        auditor: 'Dedaub',
        date: '2025-11-19',
        reportUrl:
          'https://github.com/maple-labs/maple-cross-chain-receiver/blob/72f97be7ed2131edb537d97a2b6ab24311cc7ac3/audits/2025-november/Dedaub-Chainlink-Maple.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-cross-chain-receiver/tree/72f97be7ed2131edb537d97a2b6ab24311cc7ac3/audits/2025-november',
      },
      {
        scope: 'Withdrawal Manager (queue) v2.0.0',
        auditor: 'Sherlock',
        date: '2025-10-29',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-november/Sherlock-Maple-Finance-WM-Nov-2025.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-november',
      },
      {
        scope: 'Governor Timelock',
        auditor: '0xMacro',
        date: '2025-09-18',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-sept-governor-timelock/0xMacro-Maple-Finance-timelock-Sept-2025.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-sept-governor-timelock',
      },
      {
        scope: 'Governor Timelock',
        auditor: 'Sherlock',
        date: '2025-09-10',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-sept-governor-timelock/Sherlock-Maple-Finance-timelock-Sept-2025.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2025-sept-governor-timelock',
      },
      {
        scope: 'Borrower actions and loan contracts (syrup-utils, term loans)',
        auditor: '0xMacro',
        date: '2025-02-07',
        reportUrl:
          'https://github.com/maple-labs/syrup-utils/blob/87debb1877b0ff3290738a4ee5776924e403e436/audits/0xMacro-BorrowerActions-OTL-ACL-Audit-Feb-2025.pdf',
        listedAt:
          'https://github.com/maple-labs/syrup-utils/tree/87debb1877b0ff3290738a4ee5776924e403e436/audits',
      },
      {
        scope: 'Pool strategies (Aave, Sky)',
        auditor: '0xMacro',
        date: '2024-12-20',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-december/0xMacro-Maple-Finance-Dec-2024.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-december',
      },
      {
        scope: 'Pool strategies (Aave, Sky), pools and globals',
        auditor: 'Three Sigma',
        date: '2024-12-06',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-december/Three-Sigma-Maple-Finance-Dec-2024%20.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-december',
      },
      {
        scope: 'Syrup utilities, MPL migration and loans',
        auditor: 'Three Sigma',
        date: '2024-08-23',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-august/Three-Sigma-Maple-Finance-Aug-2024.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-august',
      },
      {
        scope: 'Syrup utilities, MPL migration and loans',
        auditor: '0xMacro',
        date: '2024-08-14',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-august/0xMacro-Maple-Finance-Aug-2024.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-august',
      },
      {
        scope: 'SyrupRouter and SyrupRateProvider',
        auditor: 'Three Sigma',
        date: '2024-05-22',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-august/Three-Sigma-Maple-Finance-Aug-2024-Syrup.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2024-august',
      },
      {
        scope: 'Maple v2 core, December 2023 release',
        auditor: '0xMacro',
        date: '2023-12-15',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-december/0xMacro-Maple-Finance-Dec-2023.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-december',
      },
      {
        scope: 'Maple v2 core, December 2023 release',
        auditor: 'Three Sigma',
        date: '2023-11-17',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-december/Three-Sigma-Maple-Finance-Dec-2023.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-december',
      },
      {
        scope: 'Maple v2 core, June 2023 release (open-term loans)',
        auditor: 'Spearbit (Cantina managed review)',
        date: '2023-06-05',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-june/Cantina-Maple.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-june',
      },
      {
        scope: 'Maple v2 core, June 2023 release',
        auditor: 'Three Sigma',
        date: '2023-04-21',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-june/Three-Sigma-Maple-Finance-Jun-2023.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2023-june',
      },
      {
        scope: 'Maple v2 core',
        auditor: 'Trail of Bits',
        date: '2022-12-14',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2022-december/TrailOfBits-Maple.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2022-december',
      },
      {
        scope: 'Maple v2 core',
        auditor: 'Spearbit',
        date: '2022-12-02',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2022-december/Spearbit-maple.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2022-december',
      },
      {
        scope: 'Maple v2 core and migration from v1',
        auditor: 'Three Sigma',
        date: '2022-11-09',
        reportUrl:
          'https://github.com/maple-labs/maple-core-v2/blob/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2022-december/Three-Sigma-Maple-Finance-Dec-2022.pdf',
        listedAt:
          'https://github.com/maple-labs/maple-core-v2/tree/c9f564b3acad592e89c6ce6408257b653fc9fb2b/audits/2022-december',
      },
    ],
  },
  fluid: {
    note: 'Fluid Liquidity Layer and lending (fTokens) on EVM chains, from the audits page of Fluid’s docs. Dates are those in the reports; for Statemind, the last day of the audit. Vault-only, DEX and Sui audits on the same page are left out.',
    checkedAt: '2026-12-15',
    reports: [
      {
        scope: 'Liquidity Layer',
        auditor: 'MixBytes',
        date: '2025-12-10',
        reportUrl: 'https://docs.fluid.instadapp.io/MixBytes_Fluid_Liquidity_Audit.pdf',
        listedAt: 'https://docs.fluid.instadapp.io/audits-and-security.html',
      },
      {
        scope: 'Liquidity Layer update',
        auditor: 'Statemind',
        date: '2025-10-14',
        reportUrl: 'https://docs.fluid.instadapp.io/Statemind_Fluid_Liquidity_Updates_Audit.pdf',
        listedAt: 'https://docs.fluid.instadapp.io/audits-and-security.html',
      },
      {
        scope:
          'Fluid protocol: Liquidity Layer, lending (iTokens in the report), vaults and oracles',
        auditor: 'Statemind',
        date: '2023-12-29',
        reportUrl: 'https://docs.fluid.instadapp.io/Statemind_Fluid_Audit.pdf',
        listedAt: 'https://docs.fluid.instadapp.io/audits-and-security.html',
      },
      {
        scope: 'Fluid protocol: Liquidity Layer, lending and vaults',
        auditor: 'PeckShield',
        date: '2023-11-10',
        reportUrl: 'https://docs.fluid.instadapp.io/Peckshield_Fluid_Audit.pdf',
        listedAt: 'https://docs.fluid.instadapp.io/audits-and-security.html',
      },
    ],
  },
  circle: {
    note: 'Circle’s and Hashnote’s USYC docs call the token and Teller contracts audited but link no report.',
    checkedAt: '2026-12-15',
    reports: [],
  },
  tydro: {
    note: 'From the audit page of Tydro’s docs. Tydro runs on the Aave V3 code; the audits of that code do not cover Tydro’s own contracts or settings. The page also lists a Zellic payload and economic review of August 2026 and a LlamaRisk parameter review, left out here.',
    checkedAt: '2026-12-16',
    reports: [
      {
        scope: 'Tydro Multiply',
        auditor: 'Zellic',
        date: '2026-08',
        reportUrl:
          'https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FUBm7pNGfoWEDcBs1hL6I%2Fuploads%2Fakc507jHCVuMyDTeQgCx%2FMultiply%20-%20Zellic%20Audit%20Report%20(1).pdf?alt=media&token=c977ba6a-b21b-4c17-8d74-d4b973183f72',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3.0.1 base code',
        auditor: 'SigmaPrime',
        date: '2022-12-23',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/23-12-2022_SigmaPrime_AaveV3-0-1.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3.0.1 base code',
        auditor: 'PeckShield',
        date: '2022-12-09',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/09-12-2022_PeckShield_AaveV3-0-1.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3 base code',
        auditor: 'ABDK',
        date: '2022-01-27',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/27-01-2022_ABDK_AaveV3.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3 base code',
        auditor: 'SigmaPrime',
        date: '2022-01-27',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/27-01-2022_SigmaPrime_AaveV3.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3 base code',
        auditor: 'PeckShield',
        date: '2022-01-14',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/14-01-2022_PeckShield_AaveV3.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3 base code',
        auditor: 'Trail of Bits',
        date: '2022-01-07',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/07-01-2022_TrailOfBits_AaveV3.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3 base code (formal verification)',
        auditor: 'Certora',
        date: '2022-01',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/certora/Aave_V3_Formal_Verification_Report_Jan2022.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
      {
        scope: 'Aave V3 base code',
        auditor: 'OpenZeppelin',
        date: '2021-11-01',
        reportUrl:
          'https://github.com/aave/aave-v3-core/blob/master/audits/01-11-2021_OpenZeppelin_AaveV3.pdf',
        listedAt: 'https://docs.tydro.com/vi.-security/audit-reports',
      },
    ],
  },
  wildcat: {
    note: 'Wildcat V2 (the markets listed here) and V1, from Wildcat’s Code Security Reviews page. Date is the last day of the review period the page states. Wildcat also lists an Immunefi bug bounty and SphereX runtime protection; neither is a report.',
    checkedAt: '2026-12-16',
    reports: [
      {
        scope: 'V2, whole protocol (2 medium, 2 low, 2 notes)',
        auditor: 'alpeh_v (independent review)',
        date: '2024-08-23',
        reportUrl: 'https://hackmd.io/@geistermeister/BJk4Ekt90',
        listedAt: 'https://docs.wildcat.finance/security-measures/code-security-reviews',
      },
      {
        scope: 'V2, public contest (1 high, 8 medium)',
        auditor: 'Code4rena',
        date: '2024-09-18',
        reportUrl: 'https://code4rena.com/audits/2024-08-the-wildcat-protocol',
        listedAt: 'https://docs.wildcat.finance/security-measures/code-security-reviews',
      },
      {
        scope: 'V1 markets, not read here (1 critical, 2 high, 4 medium, 2 low)',
        auditor: 'alpeh_v (independent review)',
        date: '2023-09-29',
        reportUrl: 'https://hackmd.io/@geistermeister/r15gj_y1p',
        listedAt: 'https://docs.wildcat.finance/security-measures/code-security-reviews',
      },
      {
        scope: 'V1 markets, not read here (6 high, 11 medium)',
        auditor: 'Code4rena',
        date: '2023-10-25',
        reportUrl: 'https://code4rena.com/contests/2023-10-the-wildcat-protocol',
        listedAt: 'https://docs.wildcat.finance/security-measures/code-security-reviews',
      },
    ],
  },
  curvance: {
    note: 'From the audit list on Curvance’s docs and the audits folder of curvance/curvance-contracts (pinned commit); each file exists at that commit. Dates are those in the file names. The newest report is dated 2025-11-22; which of the contracts and later markets each report covers is not read here.',
    checkedAt: '2026-12-16',
    reports: [
      {
        scope: 'Curvance contracts',
        auditor: 'TrustSec',
        date: '2025-11-22',
        reportUrl:
          'https://github.com/curvance/curvance-contracts/blob/0a84e5ecf3341eb18993b55d3c6874b6182040dd/contracts/audits/TrustSec%20Audit%202%20-%202025.11.22.pdf',
        listedAt: 'https://docs.curvance.com/app/security/bug-bounty-and-audits',
      },
      {
        scope: 'Curvance contracts',
        auditor: 'TrustSec',
        date: '2025-10-17',
        reportUrl:
          'https://github.com/curvance/curvance-contracts/blob/0a84e5ecf3341eb18993b55d3c6874b6182040dd/contracts/audits/TrustSec%20Audit%201%20-%202025.10.17.pdf',
        listedAt: 'https://docs.curvance.com/app/security/bug-bounty-and-audits',
      },
      {
        scope: 'Curvance contracts',
        auditor: 'Sherlock',
        date: '2025-09-29',
        reportUrl:
          'https://github.com/curvance/curvance-contracts/blob/0a84e5ecf3341eb18993b55d3c6874b6182040dd/contracts/audits/Sherlock%20Audit%20-%202025.9.29.pdf',
        listedAt: 'https://docs.curvance.com/app/security/bug-bounty-and-audits',
      },
      {
        scope: 'Curvance contracts',
        auditor: 'Trail of Bits',
        date: '2025-05-23',
        reportUrl:
          'https://github.com/curvance/curvance-contracts/blob/0a84e5ecf3341eb18993b55d3c6874b6182040dd/contracts/audits/Trail%20of%20Bits%201%20-%202025.5.23.pdf',
        listedAt: 'https://docs.curvance.com/app/security/bug-bounty-and-audits',
      },
      {
        scope: 'Curvance contracts',
        auditor: 'Cantina',
        date: '2025-04-16',
        reportUrl:
          'https://github.com/curvance/curvance-contracts/blob/0a84e5ecf3341eb18993b55d3c6874b6182040dd/contracts/audits/Cantina%201%202025.4.16.pdf',
        listedAt: 'https://docs.curvance.com/app/security/bug-bounty-and-audits',
      },
      {
        scope: 'Invariant development for Curvance contracts',
        auditor: 'Trail of Bits',
        date: '2024-03-13',
        reportUrl:
          'https://github.com/curvance/curvance-contracts/blob/0a84e5ecf3341eb18993b55d3c6874b6182040dd/contracts/audits/Trail%20of%20Bits%20Invariant%20Development%201%20-%202024.3.13.pdf',
        listedAt: 'https://docs.curvance.com/app/security/bug-bounty-and-audits',
      },
    ],
  },
  blockhouse: {
    note: 'Blockhouse publishes no contract of its own: its vault runs on a Pareto credit vault and a Royco Day market. Listed here are the Royco Day reports on Royco’s Security and Audits page (docs.royco.org), with the date each file was added to the royco-day repository, and the newest Pareto credit vault report (all Pareto reports are on the Pareto page). The Bedrock vault runs a newer Pareto implementation (0xbebf…3422) than the one behind Pareto’s listed vaults, and Pareto’s index does not say which revision each report covers. Blockhouse’s site and docs (docs.blockhouse.app, checked 2026-12-18) name no audit.',
    checkedAt: '2026-12-18',
    reports: [
      {
        scope: 'Royco Day protocol contracts',
        auditor: 'Tomer Ganor',
        date: '2026-08-10',
        reportUrl: 'https://github.com/roycoprotocol/royco-day/blob/main/audit/Tomer-Royco-Day.pdf',
        listedAt: 'https://docs.royco.org/security-and-audits',
      },
      {
        scope: 'Royco Day protocol contracts',
        auditor: 'Certora',
        date: '2026-08-09',
        reportUrl:
          'https://github.com/roycoprotocol/royco-day/blob/main/audit/Certora-Royco-Day.pdf',
        listedAt: 'https://docs.royco.org/security-and-audits',
      },
      {
        scope: 'Royco Day protocol contracts',
        auditor: 'Hexens',
        date: '2026-08-06',
        reportUrl:
          'https://github.com/roycoprotocol/royco-day/blob/main/audit/Hexens-Royco-Day.pdf',
        listedAt: 'https://docs.royco.org/security-and-audits',
      },
      {
        scope: 'Royco Day protocol contracts (Cyfrin Solace)',
        auditor: 'Cyfrin',
        date: '2026-08-15',
        reportUrl:
          'https://github.com/roycoprotocol/royco-day/blob/main/audit/Cyfrin-Solace-Royco-Day.md',
        listedAt: 'https://docs.royco.org/security-and-audits',
        kind: 'automated-scan',
      },
      {
        scope: 'Royco Day protocol contracts (Olympix BugPOCer)',
        auditor: 'Olympix',
        date: '2026-07-21',
        reportUrl:
          'https://github.com/roycoprotocol/royco-day/blob/main/audit/Olympix-Royco-Day.pdf',
        listedAt: 'https://docs.royco.org/security-and-audits',
        kind: 'automated-scan',
      },
      {
        scope: 'Pareto credit vaults, default management',
        auditor: 'Sherlock (0x52)',
        date: '2026-09-04',
        reportUrl: 'https://drive.google.com/file/d/1lOnEgk9CKCFZ-GXictLkcj4yC4vO7hb5/view',
        listedAt: 'https://docs.pareto.credit/developers/security/audits/',
      },
    ],
  },
  concrete: {
    note: 'Contracts of the Earn V2 vaults and the earlier Earn V1, as listed on Concrete’s audits page (docs.concrete.xyz/Audits/). Each report link was opened on 2026-12-16 and answered with a PDF; titles, dates and auditors are the page’s. The page gives no date for 8 further reports (Earn V1 Halborn and Zellic among them); they are left out. The reports cover the vault framework, not each strategy a curator connects, and the page does not say which revision of the code each covers. Earn V1 reports are included because V1 contracts are the older product, but no V1 vault is listed here.',
    checkedAt: '2026-12-16',
    reports: [
      {
        scope: 'Earn v2 1.7 - Multi-Asset Deposit Vault',
        auditor: 'Halborn',
        date: '2026-09-05',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn-v2-1.7-Multi-Asset-Deposit-Vault-55d652479fc01e1634ca3412c66b89b7.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'AssetCX OFT & OFT Adapter',
        auditor: 'Halborn',
        date: '2026-08-25',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/AssetCX-OFT-and-OFT-Adapter-fb6a1ac601e3663ef3e299bdef2e1326.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn v2 1.6 & AssetCx 1.4',
        auditor: 'Halborn',
        date: '2026-08-19',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn-v2-1.6-and-AssetCx-1.4-b47cf30fc67e000e6d132db046202f62.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn v2 1.5 & AssetCx 1.3',
        auditor: 'Halborn',
        date: '2026-07-13',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn_V2_1.5__AssetCx_1.3-9480156f741f983fcce510faa05b2780.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn v2 1.4 & AssetCx 1.2',
        auditor: 'Halborn',
        date: '2026-05-19',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn_1.4__AssetCx_1.2___SSC-db27e3addae7980abcd5cf487e3aeb42.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn v2 - Hurdle Rate',
        auditor: 'Halborn',
        date: '2026-04-22',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn_v2__Hurdle_Rate___SSC-7749905e28d2e5d6ff0e6659c3f51bbe.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn V2 - Position Management Helper',
        auditor: 'Halborn',
        date: '2026-04-17',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Position_Management_Helper_-_Standalone_Contract___SSC-8b51c9f1a8001e2357126f925b2b30dd.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn v2 - Improvements & priority withdrawal mechanism',
        auditor: 'Halborn',
        date: '2026-03-02',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn_V2_Improvements___SSC-e7d51aeb9e8f70e00e62ad64ebb12b53.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn V2 Core',
        auditor: 'Cantina',
        date: '2026-02-20',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/cantinacode-concrete-finance-813b45d86d6450723139b0cc55857c4d.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Looping Strategy Swapper Contract',
        auditor: 'Halborn',
        date: '2026-02-13',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Looping-Strategy-Swapper-Contract-7b5478130ca69a0d510c2d4c5f5f6513.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'AssetCX',
        auditor: 'Halborn',
        date: '2026-01-09',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/AssetCT-0d3b5ed1adb605424abba6df5dbbeaf7.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn V2 - Whitelisting Hook',
        auditor: 'Halborn',
        date: '2025-12-18',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Earn-v2-Whitelisting-Hook-9c0a6f9ca112b3834bd6badee6409428.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn V2 - Predeposit Vault',
        auditor: 'Halborn',
        date: '2025-10-23',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Predeposit-Vault-9b19a4699a781f194a83080a724d8d1f.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn V2 Core - Async Implementation',
        auditor: 'Halborn',
        date: '2025-10-10',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Async-Implementation-8515203dee5f879ea6f626a7f8f5ac72.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Earn V2 Core - Standard Implementation',
        auditor: 'Halborn',
        date: '2025-10-10',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Standard-Implementation-9948d7fcebb518e5c29051bc2326b5ec.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Morpho Strategy - Auto Compounding',
        auditor: 'Halborn',
        date: '2025-03-28',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Morpho-Strategy-Auto-Compounding-SSC-64cdb79469c3811357df13d2b2c3c322.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Code4rena Earn V1 Competition',
        auditor: 'Code4rena',
        date: '2025-02-10',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Code4rena-Review-Part-1-SSC-d7e272cdd300f7eff0bbc49185a067f0.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Withdrawal Pause',
        auditor: 'Halborn',
        date: '2025-01-07',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Preview-Withdrawal-Pause-SSC-38644c89eda9ffbbfbe459e7292ba1ce.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Harvest Rewards Function',
        auditor: 'Halborn',
        date: '2024-11-25',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/harvestRewards-Function-Improvements-SSC-1f9a5bc7c52a568e77f235521f0a08ef.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Morpho V1 Lender Integration',
        auditor: 'Halborn',
        date: '2024-11-22',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Morpho-V1-Lender-Integration-SSC-9cf942079f67355a3d7b19b6016c52eb.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Morpho Vault Strategy',
        auditor: 'Halborn',
        date: '2024-11-07',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Morpho-Vault-Strategy-SSC-f55886a82b222e28047081b6dfc1780d.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'HUB v1',
        auditor: 'Halborn',
        date: '2024-10-15',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/HUB-v1-4b830fe8d31783c76a3fa539fb11ea15.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Spokes v1',
        auditor: 'Halborn',
        date: '2024-09-10',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Spokes-V1-3011df6cc76d4f09197fe81f75a55b09.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
      {
        scope: 'Strategies',
        auditor: 'Halborn',
        date: '2024-07-19',
        reportUrl:
          'https://docs.concrete.xyz/assets/files/Strategies-0b57ce53a88992ea007ed04e6ec881dd.pdf',
        listedAt: 'https://docs.concrete.xyz/Audits/',
      },
    ],
  },
};
