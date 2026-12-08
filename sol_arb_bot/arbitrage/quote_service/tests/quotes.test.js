const assert = require("node:assert/strict");
const test = require("node:test");
const { PublicKey } = require("@solana/web3.js");
const DLMM = require("@meteora-ag/dlmm");
const orca = require("@orca-so/whirlpools-sdk");
const raydium = require("@raydium-io/raydium-sdk-v2");
const meteoraQuotes = require("../quotes/meteora");
const orcaQuotes = require("../quotes/orca");
const raydiumClmmQuotes = require("../quotes/raydium_clmm");
const raydiumCpmmQuotes = require("../quotes/raydium_cpmm");
const { assertSavedMintPair } = require("../quotes/common");

test("the selected SDK entry points are available", () => {
  assert.equal(typeof DLMM.create, "function");
  assert.equal(typeof orca.swapQuoteByInputToken, "function");
  assert.equal(typeof orca.PDAUtil.getOracle, "function");
  assert.equal(typeof raydium.Raydium, "function");
  assert.equal(typeof raydium.PoolUtils.computeAmountOut, "function");
  assert.equal(typeof meteoraQuotes.quoteMeteora, "function");
  assert.equal(typeof orcaQuotes.quoteOrca, "function");
  assert.equal(typeof raydiumClmmQuotes.quoteRaydiumClmm, "function");
  assert.equal(typeof raydiumCpmmQuotes.quoteRaydiumCpmm, "function");
});

test("saved provider mints must match the RPC pool mints", () => {
  const mintA = new PublicKey("So11111111111111111111111111111111111111112");
  const mintB = new PublicKey("11111111111111111111111111111111");

  assertSavedMintPair(
    { tokenA: { address: mintA.toBase58() }, tokenB: { address: mintB.toBase58() } },
    ["tokenA", "address"],
    ["tokenB", "address"],
    mintA,
    mintB,
    "Orca"
  );
  assert.throws(
    () =>
      assertSavedMintPair(
        { tokenA: { address: mintA.toBase58() }, tokenB: { address: mintA.toBase58() } },
        ["tokenA", "address"],
        ["tokenB", "address"],
        mintA,
        mintB,
        "Orca"
      ),
    /does not match/
  );
});
