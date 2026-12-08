const { AnchorProvider, Wallet } = require("@coral-xyz/anchor");
const { Keypair, PublicKey } = require("@solana/web3.js");
const { TOKEN_PROGRAM_ID } = require("@solana/spl-token");
const { Percentage } = require("@orca-so/common-sdk");
const {
  IGNORE_CACHE,
  PDAUtil,
  WhirlpoolContext,
  buildWhirlpoolClient,
  swapQuoteByInputToken,
} = require("@orca-so/whirlpools-sdk");
const {
  amountString,
  asPublicKey,
  assertMintPair,
  assertSavedMintPair,
  toIntegerAmount,
  tokenProgramForMint,
} = require("./common");

async function quoteOrca({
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
  const provider = new AnchorProvider(
    connection,
    new Wallet(Keypair.generate()),
    { commitment: "confirmed" }
  );
  const context = WhirlpoolContext.withProvider(provider);
  const client = buildWhirlpoolClient(context);
  const whirlpool = await client.getPool(poolAddress);
  const data = whirlpool.getData();
  const mintA = data.tokenMintA;
  const mintB = data.tokenMintB;
  assertSavedMintPair(
    raw_json,
    ["tokenA", "address"],
    ["tokenB", "address"],
    mintA,
    mintB,
    "Orca"
  );
  assertMintPair(mintIn, mintOut, mintA, mintB);

  const tokenPrograms = await Promise.all([
    tokenProgramForMint(connection, mintA),
    tokenProgramForMint(connection, mintB),
  ]);
  if (tokenPrograms.some((program) => !program.equals(TOKEN_PROGRAM_ID))) {
    throw new Error(
      "The current Orca swap instruction builder only supports standard SPL tokens."
    );
  }
  const quote = await swapQuoteByInputToken(
    whirlpool,
    mintIn,
    amountIn,
    Percentage.fromFraction(0, 100),
    context.program.programId,
    context.fetcher,
    IGNORE_CACHE
  );
  const oracle = PDAUtil.getOracle(
    context.program.programId,
    whirlpool.getAddress()
  ).publicKey;

  return {
    amount_out: amountString(
      quote.estimatedAmountOut,
      "Orca estimated output amount"
    ),
    pool_accounts: {
      a_to_b: quote.aToB,
      token_vault_a: data.tokenVaultA.toBase58(),
      token_vault_b: data.tokenVaultB.toBase58(),
      tick_array_0: quote.tickArray0.toBase58(),
      tick_array_1: quote.tickArray1.toBase58(),
      tick_array_2: quote.tickArray2.toBase58(),
      oracle: oracle.toBase58(),
    },
  };
}

module.exports = { quoteOrca };
