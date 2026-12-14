import { parseAbi } from 'viem';

export const erc20Abi = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
  'function totalSupply() view returns (uint256)',
  'function decimals() view returns (uint8)',
]);

/** ERC-4626 plus the ERC-7540 async request events. Accountable shares contracts. */
export const vault4626Abi = parseAbi([
  'event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)',
  'event Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)',
  'event DepositRequest(address indexed controller, address indexed owner, uint256 indexed requestId, address sender, uint256 assets)',
  'event RedeemRequest(address indexed controller, address indexed owner, uint256 indexed requestId, address sender, uint256 shares)',
  'function asset() view returns (address)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
]);

/** Midas, from midas-apps/contracts (contracts/interfaces, contracts/feeds). */
export const midasFeedAbi = parseAbi([
  'event AnswerUpdated(int256 indexed data, uint256 indexed roundId, uint256 indexed timestamp)',
  'event AnswerUpdated(int256 indexed data, uint256 indexed roundId, uint256 indexed timestamp, int80 growthApr)',
]);

export const midasDepositVaultAbi = parseAbi([
  'event DepositInstant(address indexed user, address indexed tokenIn, uint256 amountUsd, uint256 amountToken, uint256 fee, uint256 minted, bytes32 referrerId)',
  'event DepositInstantWithCustomRecipient(address indexed user, address indexed tokenIn, address recipient, uint256 amountUsd, uint256 amountToken, uint256 fee, uint256 minted, bytes32 referrerId)',
  'event DepositRequest(uint256 indexed requestId, address indexed user, address indexed tokenIn, uint256 amountToken, uint256 amountUsd, uint256 fee, uint256 tokenOutRate, bytes32 referrerId)',
  'event DepositRequestWithCustomRecipient(uint256 indexed requestId, address indexed user, address indexed tokenIn, address recipient, uint256 amountToken, uint256 amountUsd, uint256 fee, uint256 tokenOutRate, bytes32 referrerId)',
  'event ApproveRequest(uint256 indexed requestId, uint256 newOutRate)',
  'event SafeApproveRequest(uint256 indexed requestId, uint256 newOutRate)',
  'event RejectRequest(uint256 indexed requestId, address indexed user)',
  'event SetMinAmount(address indexed caller, uint256 newAmount)',
  'event SetInstantFee(address indexed caller, uint256 newFee)',
  'event SetInstantDailyLimit(address indexed caller, uint256 newLimit)',
]);

export const midasRedemptionVaultAbi = parseAbi([
  'event RedeemInstant(address indexed user, address indexed tokenOut, uint256 amount, uint256 feeAmount, uint256 amountTokenOut)',
  'event RedeemInstantWithCustomRecipient(address indexed user, address indexed tokenOut, address recipient, uint256 amount, uint256 feeAmount, uint256 amountTokenOut)',
  'event RedeemRequest(uint256 indexed requestId, address indexed user, address indexed tokenOut, uint256 amountMTokenIn, uint256 feeAmount)',
  'event RedeemRequestWithCustomRecipient(uint256 indexed requestId, address indexed user, address indexed tokenOut, address recipient, uint256 amountMTokenIn, uint256 feeAmount)',
  'event ApproveRequest(uint256 indexed requestId, uint256 newMTokenRate)',
  'event SafeApproveRequest(uint256 indexed requestId, uint256 newMTokenRate)',
  'event RejectRequest(uint256 indexed requestId, address indexed user)',
  'event SetMinAmount(address indexed caller, uint256 newAmount)',
  'event SetInstantFee(address indexed caller, uint256 newFee)',
  'event SetInstantDailyLimit(address indexed caller, uint256 newLimit)',
]);

/** Avant PriceStorage (Ink): the price of avkBTCx in avkBTC, 18 decimals. Verified on explorer.inkonchain.com. */
export const avantPriceStorageAbi = parseAbi([
  'event PriceSet(bytes32 indexed key, uint256 price, uint256 timestamp)',
]);

/**
 * AtomaVault (Arbitrum), implementation 0x8C348Fc2391B9544924E62F16230957054a22F1C, verified on
 * Sourcify. ERC-4626-shaped share token over USDC with 12-decimal shares and epoch-based
 * withdrawals. The operator posts NAV on-chain with updateTotalAssets(pnlDelta), which emits
 * TotalAssetsUpdated.
 */
export const atomaVaultAbi = parseAbi([
  'event TotalAssetsUpdated(uint256 newTotal, uint256 navPerShare, uint256 timestamp)',
  'event EpochSettled(uint256 indexed epochId, uint256 settlementNav, uint256 totalShares)',
  'event WithdrawalRequested(address indexed user, uint256 shares, uint256 requestEpoch, uint256 settlementEpoch)',
  'event WithdrawalClaimed(address indexed user, uint256 indexed epochId, uint256 shares, uint256 assets, uint256 fee)',
  'event PerformanceFeeCharged(uint256 feeShares, uint256 newHwm)',
  'event MaxTotalAssetsUpdated(uint256 newCap)',
  'event ClaimsHaircut(uint256 newIndexWad, uint256 remainingLiabilities)',
  'event Paused(address account)',
  'event Unpaused(address account)',
  'event Upgraded(address indexed implementation)',
]);
