const {
  amountString,
  asPublicKey,
  assertMintPair,
  assertSavedMintPair,
  toIntegerAmount,
  tokenProgramForMint,
} = require("./common");
const {
  apiMint,
  getNestedPublicKey,
  getRaydium,
} = require("./raydium_common");

async function quoteRaydiumCpmm({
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
  const { poolInfo, poolKeys, computePoolInfo } =
    await raydium.cpmm.getPoolInfoFromRpc(poolAddress.toBase58());
  const mintA = apiMint(poolInfo, "A");
  const mintB = apiMint(poolInfo, "B");
  assertSavedMintPair(
    raw_json,
    ["mintA", "address"],
    ["mintB", "address"],
    mintA,
    mintB,
    "Raydium CPMM"
  );
  assertMintPair(mintIn, mintOut, mintA, mintB);
  const result = raydium.cpmm.computeSwapAmount({
    pool: computePoolInfo,
    amountIn,
    outputMint: mintOut,
    slippage: 0,
  });
  if (!result.allTrade) {
    throw new Error("Raydium CPMM quote could not fill the requested amount.");
  }
  const inputIsA = mintIn.equals(mintA);
  const [programA, programB] = await Promise.all([
    tokenProgramForMint(connection, mintA),
    tokenProgramForMint(connection, mintB),
  ]);
  const vaultA = getNestedPublicKey(poolKeys, ["vault.A", "vaultA"], "vault A");
  const vaultB = getNestedPublicKey(poolKeys, ["vault.B", "vaultB"], "vault B");

  return {
    amount_out: amountString(result.amountOut, "Raydium CPMM output amount"),
    pool_accounts: {
      amm_config: getNestedPublicKey(
        poolInfo,
        ["config.id"],
        "Raydium CPMM config"
      ).toBase58(),
      input_vault: (inputIsA ? vaultA : vaultB).toBase58(),
      output_vault: (inputIsA ? vaultB : vaultA).toBase58(),
      input_token_program: (inputIsA ? programA : programB).toBase58(),
      output_token_program: (inputIsA ? programB : programA).toBase58(),
      observation_state: getNestedPublicKey(
        poolKeys,
        ["observationId", "observationState"],
        "observation_state"
      ).toBase58(),
    },
  };
}

module.exports = { quoteRaydiumCpmm };
