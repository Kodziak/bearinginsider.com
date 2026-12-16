/**
 * When the share token contract of a product was deployed, for providers that state no launch date.
 * Found on 2026-12-15 by binary search over eth_getCode (the first block where the address has
 * code), with that block's timestamp. Add a line when a product is added to ONCHAIN_PRODUCTS
 * (provider-coverage.test.ts fails without it) or when Nest lists a new vault.
 */
export interface Deployment {
  chainId: number;
  /** Lowercase. */
  address: string;
  block: number;
  /** ISO time of the block. */
  at: string;
}

const rows: [chainId: number, address: string, block: number, at: string][] = [
  // sky-susds
  [1, '0xa3931d71877c0e7a3148cb7eb4463524fec27fbd', 20_677_434, '2024-09-04T13:11:23Z'],
  // ethena-susde
  [1, '0x9d39a5de30e57443bff2a8307a4256c8797a3497', 18_571_359, '2023-11-14T16:32:47Z'],
  // spark-spusdc
  [1, '0x28b3a8fb53b741a8fd78c0fb9a6b2393d896a43d', 23_484_422, '2025-10-01T17:24:23Z'],
  // spark-spusdt
  [1, '0xe2e7a17dff93280dec073c995595155283e3c372', 23_484_439, '2025-10-01T17:27:47Z'],
  // spark-speth
  [1, '0xfe6eb3b609a7c8352a241f7f3a21cea4e9209b8f', 23_484_474, '2025-10-01T17:34:47Z'],
  // spark-sppyusd
  [1, '0x80128dbb9f07b93dde62a6daeadb69ed14a7d354', 23_919_207, '2025-12-01T14:24:35Z'],
  // spark-spusdt-arbitrum
  [42161, '0x45d91340b3b7b96985a72b5c678f7d9e8d664b62', 476_542_096, '2026-06-23T15:18:00Z'],
  // spark-susdc
  [1, '0xbc65ad17c5c0a2a4d159fa5a503f4992c7b545fe', 21_969_024, '2025-03-03T21:24:11Z'],
  // maple-syrupusdc
  [1, '0x80ac24aa929eaf5013f6436cda2a7ba190f5cc0b', 19_920_366, '2024-05-21T19:27:47Z'],
  // maple-syrupusdt
  [1, '0x356b8d89c1e1239cbbb9de4815c39a1474d5ba7d', 20_434_756, '2024-08-01T16:00:59Z'],
  // maple-syrupusdg
  [1, '0x87b65c4aaffa76881f9e96f3e7ed945ddfc3cd7a', 25_173_105, '2026-05-25T15:06:35Z'],
  // fluid-fusdc-ethereum
  [1, '0x9fb7b4477576fe5b32be4c1843afb1e55f251b33', 19_247_609, '2024-02-17T12:34:23Z'],
  // fluid-fusdt-ethereum
  [1, '0x5c20b550819128074fd538edf79791733ccedd18', 19_247_666, '2024-02-17T12:45:47Z'],
  // fluid-fwsteth-ethereum
  [1, '0x2411802d8bea09be0af8fd8d08314a63e706b29c', 19_597_495, '2024-04-06T15:10:59Z'],
  // fluid-fgho-ethereum
  [1, '0x6a29a46e21c730dca1d8b23d637c101cec605c5b', 21_031_435, '2024-10-23T22:59:59Z'],
  // fluid-fusdtb-ethereum
  [1, '0x15e8c742614b5d8db4083a41df1a14f5d2bfb400', 22_636_636, '2025-06-05T06:29:23Z'],
  // fluid-fusdc-arbitrum
  [42161, '0x1a996cb54bb95462040408c06122d45d6cdb6096', 228_806_604, '2024-07-04T21:59:43Z'],
  // fluid-fusdt-arbitrum
  [42161, '0x4a03f37e7d3fc243e3f99341d36f4b829bee5e03', 228_806_604, '2024-07-04T21:59:43Z'],
  // fluid-fgho-arbitrum
  [42161, '0x037dff1c12805707d7c29f163e0f09fc9102657a', 358_573_754, '2025-07-17T07:24:14Z'],
  // circle-usyc
  [1, '0x136471a34f6ef19fe571effc1ca711fdb8e49f2b', 17_381_914, '2023-05-31T22:48:59Z'],
  // centrifuge-jtrsy
  [1, '0x8c213ee79581ff4984583c6a801e5263418c4b86', 20_460_672, '2024-08-05T06:47:59Z'],
  // centrifuge-jaaa
  [1, '0x5a0f93d040de44e78f251b03c43be9cf317dcf64', 22_297_839, '2025-04-18T19:01:23Z'],
  // curvance-hyausd
  [143, '0xad663ac84052b52be4ed1b27ba416505e84a00bf', 83_204_988, '2026-06-23T16:28:34Z'],
  // curvance central registry (the markets)
  [143, '0x1310f352f1389969ece6741671c4b919523912ff', 37_832_219, '2025-11-25T04:46:12Z'],
  // nest-alpha-vault
  [98866, '0x593ccca4c4bf58b7526a4c164ceef4003c6388db', 44_009, '2025-04-03T21:28:58Z'],
  // nest-treasury-vault
  [98866, '0xe72fe64840f4ef80e3ec73a1c749491b5c938cb9', 13_148, '2025-03-14T03:46:01Z'],
  // nest-basis-vault
  [98866, '0x11113ff3a60c2450f4b22515cb760417259ee94b', 38_197, '2025-04-01T02:34:10Z'],
  // nest-acrdx-vault
  [98866, '0x2a3e301dbd45c143dfbb7b1ce1c55bf0bbf161cb', 31_010_662, '2025-09-30T00:12:44Z'],
  // nest-opal-vault
  [98866, '0x119dd7daff816f29d7ee47596ae5e4bdc4299165', 36_093_190, '2025-10-30T14:05:58Z'],
  // nest-axi-vault
  [98866, '0x7488b23f4c26b44eef2e0766896be47443e86d79', 50_554_508, '2026-02-12T13:45:06Z'],
  // nest-falconx-clo
  [98866, '0x066d10e240999aea6798b2e2ca0bdac2923cbdff', 56_711_270, '2026-03-24T05:18:43Z'],
  // nest-cloa-vault
  [98866, '0x63810d7f1c7b4dbfb60c173ba120a2be98b59e13', 68_351_895, '2026-05-15T18:52:11Z'],
  // nprime
  [98866, '0x6fec234e8801ed88964bc058a0f9fbcc9fcbd2eb', 93_905_840, '2026-09-17T18:21:40Z'],
  // plume-factor-vault
  [98866, '0x1f37620a0e0660db3cdbb8cdbf62d8099f959925', 86_603_639, '2026-08-11T13:03:35Z'],
  // pareto-falconx (AA token, first block with code)
  [1, '0xc26a6fa2c37b38e549a4a1807543801db684f99c', 22_732_061, '2025-06-18T14:48:11Z'],
  // pareto-rockawayx (AA token, first block with code)
  [1, '0xec6a70f62a83418c7fb238182ed2865f80491a8b', 22_946_892, '2025-07-18T15:10:23Z'],
  // pareto-bastion (AA token, first block with code)
  [1, '0xc49b4ecc14aa31ef0ad077edcf53fab4201b724c', 22_466_211, '2025-05-12T09:06:35Z'],
  // pareto-adaptive-frontier (AA token, first block with code)
  [1, '0xae7913c672c7f1f76c2a1a0ac4de97d082681234', 22_630_503, '2025-06-04T09:52:23Z'],
  // pareto-fasanara (AA token, first block with code)
  [1, '0x45054c6753b4bce40c5d54418dabc20b070f85be', 20_912_659, '2024-10-07T09:02:59Z'],
  // pareto-m1-capital (AA token, first block with code)
  [1, '0x9372a533db980bd9591d3c7c457dc220bf1a0ab4', 24_735_559, '2026-03-25T15:48:35Z'],
  // pareto-axiom-wbtc (AA token, first block with code)
  [1, '0xd1624bb76743dd8dc8d8043246e7338a5cd23772', 25_947_704, '2026-09-10T14:51:47Z'],
];

const BY_KEY = new Map(
  rows.map(([chainId, address, block, at]) => [
    `${chainId}:${address}`,
    { chainId, address, block, at } satisfies Deployment,
  ]),
);

export const tokenDeployment = (chainId: number, address: string): Deployment | null =>
  BY_KEY.get(`${chainId}:${address.toLowerCase()}`) ?? null;
