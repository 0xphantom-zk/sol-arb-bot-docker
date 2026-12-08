const { PoolUtils } = require("@raydium-io/raydium-sdk-v2");
const {
  MEMO_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  amountString,
  asPublicKey,
  assertMintPair,
  assertSavedMintPair,
  toIntegerAmount,
} = require("./common");
const {
  apiMint,
  getNestedPublicKey,
  getRaydium,
} = require("./raydium_common");

async function quoteRaydiumClmm({
  connection,
  pool_address,
  mint_in,
  mint_out,
  amount_in,
  raw_json,
}) {
  const poolAddress = asPublicKey(pool_address, "pool_address");
  const mintIn = asPublicKey(mint_in, "mint_in");
  const mintOut = asPublicKey(mint_out, "mint_out");
  const amountIn = toIntegerAmount(amount_in, "amount_in");
  const raydium = await getRaydium(connection);
  const { poolInfo, poolKeys, computePoolInfo, tickData } =
    await raydium.clmm.getPoolInfoFromRpc(poolAddress.toBase58());
  const rpcMintA = apiMint(poolInfo, "A");
  const rpcMintB = apiMint(poolInfo, "B");
  assertSavedMintPair(
    raw_json,
    ["mintA", "address"],
    ["mintB", "address"],
    rpcMintA,
    rpcMintB,
    "Raydium CLMM"
  );
  assertMintPair(mintIn, mintOut, rpcMintA, rpcMintB);
  const tickArrayCache = tickData[poolAddress.toBase58()];
  if (!tickArrayCache || !Object.keys(tickArrayCache).length) {
    throw new Error("Raydium CLMM returned no initialized tick arrays.");
  }
  const quote = PoolUtils.computeAmountOut({
    poolInfo: computePoolInfo,
    tickarrayBitmapExtension: computePoolInfo.exBitmapInfo,
    tickArrayCache,
    baseMint: mintIn,
    epochInfo: await connection.getEpochInfo(),
    amountIn,
    slippage: 0,
    blockTimestamp: Math.floor(Date.now() / 1000),
  });
  if (!quote.allTrade) {
    throw new Error("Raydium CLMM quote could not fill the requested amount.");
  }
  const inputIsA = mintIn.equals(rpcMintA);
  const vaultA = getNestedPublicKey(
    poolKeys,
    ["vault.A", "vaultA"],
    "Raydium CLMM vault A"
  );
  const vaultB = getNestedPublicKey(
    poolKeys,
    ["vault.B", "vaultB"],
    "Raydium CLMM vault B"
  );
  const bitmapExtension = computePoolInfo.exBitmapAccount;
  const tickArrays = quote.remainingAccounts.map((account) =>
    asPublicKey(
      account.address || account.pubkey || account,
      "Raydium CLMM tick array"
    ).toBase58()
  );
  if (!tickArrays.length) {
    throw new Error("Raydium CLMM quote returned no swap tick arrays.");
  }

  return {
    amount_out: amountString(quote.amountOut.amount, "Raydium CLMM output amount"),
    pool_accounts: {
      amm_config: getNestedPublicKey(
        poolInfo,
        ["config.id"],
        "Raydium CLMM config"
      ).toBase58(),
      input_vault: (inputIsA ? vaultA : vaultB).toBase58(),
      output_vault: (inputIsA ? vaultB : vaultA).toBase58(),
      observation_state: getNestedPublicKey(
        poolKeys,
        ["observationId", "observationState"],
        "Raydium CLMM observation"
      ).toBase58(),
      token_2022_program: TOKEN_2022_PROGRAM_ID.toBase58(),
      memo_program: MEMO_PROGRAM_ID.toBase58(),
      tick_array_bitmap_extension: bitmapExtension?.toBase58(),
      tick_arrays: tickArrays,
    },
  };
}

module.exports = { quoteRaydiumClmm };
