/**
 * Upshift EVM vaults whose vault contract is not itself the share token: the receipt (LP) token
 * address, keyed by the lowercased vault address from Upshift's API.
 *
 * Source: the vault contract's own lpTokenAddress() getter (as on Etherscan's read-proxy page, for
 * example https://etherscan.io/address/0x74ad2f789ed583dbd141bbdafc673fe1f033718b#readProxyContract),
 * read with eth_call on 2026-12-15. Each token was then confirmed on-chain to answer symbol() and
 * decimals() as an ERC-20; the symbol it returned is in the comment. Vaults that answer symbol()
 * themselves (upUSDC, agETH, hgETH, coreUSDC, upGAMMAusdc) are their own share token and are not
 * listed. Re-check when Upshift adds a vault: a vault missing here is shown as not checked.
 */
export const UPSHIFT_SHARE_TOKEN_CHECKED_AT = '2026-12-15';

export const UPSHIFT_SHARE_TOKEN: Record<string, string> = {
  // sentUSD on chain 1: token symbol() 'sentUSD'
  '0x74ad2f789ed583dbd141bbdafc673fe1f033718b': '0xe8aa1a9ec6b9bc455d8f33e4bdc685dedff82407',
  // sentDUSDC on chain 1: token symbol() 'sentDUSDC'
  '0x27a06bbea7a8af7bcd355299e9d9e753307e9456': '0x5735e52fd969b94def1c68fbae2bd83f9df6059a',
  // USPC Custody Vault on chain 1: token symbol() 'csUSPC'
  '0x0a152c5b8d48c26619ff3ae85ef1b54a79e20870': '0x569a0b66cd7c13c038ecd8649dc12339608a92a4',
  // NEMO USDC Yield on chain 1: token symbol() 'nUSDC'
  '0x955256b31097ddf47a9e47a95adfdfb4460d8522': '0xee012ec1c18cb50cd8205450dcead60879e62e6c',
  // Tori Ecosystem Vault on chain 1: token symbol() 'etrUSD'
  '0xcd69123b3fbbfc666e1f6a501da27b564c00de54': '0x6f20ae2c98c2d34e6a57f3411f2c5af92e32592d',
  // NEMO ETH Yield on chain 1: token symbol() 'nETH'
  '0xa422c3018c46ba90a14acd14f96cb60616f5c91b': '0xd211f28f4ae15b10c724e1136f9a98073bfad3a1',
  // Axis Origin USDx on chain 1: token symbol() 'ogUSDx'
  '0xad958c4c0c90bf0216e0f5472f074a9ab30f595f': '0x29e0fd0771bfab37897e7f9ae8c5eba7caaf0bfd',
  // upSBRWA on chain 1: token symbol() 'upSBRWA'
  '0x5776b576474ad2513e550190c5855613859f3a26': '0x494591984f0a6ccfe40774bcf7bc58c9036ecd0f',
  // sentPRIME on chain 1: token symbol() 'sentPRIME'
  '0xd000e6bcad5457e8f4de67eddefe50bcc4b3d743': '0xb4e5b8aad79382349758354954aea2e736ea34d7',
  // sentBTC on chain 1: token symbol() 'sentBTC'
  '0x3cc0d33b1aeac3d23ea89214b3ac5b4607032167': '0x89fb90c3d05b360fac8904d8f8e6a63329c47c7f',
  // upNUSD on chain 1: token symbol() 'upNUSD'
  '0xaeeb2fb279a5aa837367b9d2582f898a63b06ca1': '0xd852a101b7c6e0c647c8418a763394a37dd72bca',
  // psentUSD on chain 1: token symbol() 'Protected sentUSD'
  '0x02ea41404cca842df16e7fd327756192d576f503': '0x9215cbd8fcff139c780e8e1d3cf2b5569cc7319f',
  // sentETH on chain 1: token symbol() 'sentETH'
  '0xd0271e199f886ff943859579465498b18ecf1e9d': '0x18039d7d9118a82ec45464ca8471c244c14fcb66',
  // wildUSD on chain 1: token symbol() 'wildUSD'
  '0x18ee038c114a07f4b08b420fb1e4149a4f357249': '0xef866bfbd0eec6d6b42c37d8acc0d5fd26828376',
  // gtETH on chain 1: token symbol() 'gtETH'
  '0xd809197828f63bf95f90931191bd9e3e7c6366c6': '0x084549ed01a8823a653ee1b907d72e6c94f18095',
  // Upshift Clear RWA on chain 1: token symbol() 'clrRWA'
  '0x076f3f14d87ea2d34db66a4b5b9f091918008552': '0x854a0b6bc7bacde292f94304584e2c747b53c402',
  // earnAUSD on chain 143: token symbol() 'earnAUSD'
  '0x36edbf0c834591bfdfcac0ef9605528c75c406aa': '0x103222f020e98bba0ad9809a011fdf8e6f067496',
  // earnAUSDloop on chain 143: token symbol() 'earnAUSDloop'
  '0x42b3b62a6685e3a3f93483715ef4300f5e7336cc': '0xea7e0955d410c5ba9dac457539ef0fa53a1399ed',
  // domaHYPE on chain 999: token symbol() 'domaHYPE'
  '0x80eff70acdb59c0db0c1b2cab8b0ad06486cfb69': '0x297f3980fb4bf7b20cb5c35c3594f70c58c4cbd0',
  // Coinmerce USDC on chain 999: token symbol() 'cnUSDC'
  '0xcfe06d2499ae635830d11859941e76354d5717cc': '0x4ba29277131ff1c44c98d19b2153183419526865',
  // upXRP on chain 8453: token symbol() 'upXRP'
  '0x2c4198361f5af870ec2be0fffe243610cde7f84b': '0xf7cf01e5d58b3f1ba228920978c47b5b79b67bf4',
};
