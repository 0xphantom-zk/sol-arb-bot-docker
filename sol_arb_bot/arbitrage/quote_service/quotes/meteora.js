const { PublicKey } = require("@solana/web3.js");
const BN = require("bn.js");
const DLMM = require("@meteora-ag/dlmm");
const {
  amountString,
  asPublicKey,
  assertMintPair,
  assertSavedMintPair,
  toIntegerAmount,
  tokenProgramForMint,
} = require("./common");

async function quoteMeteora({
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
  const dlmm = await DLMM.create(connection, poolAddress);
  const mintX = dlmm.lbPair.tokenXMint;
  const mintY = dlmm.lbPair.tokenYMint;
  assertSavedMintPair(
    raw_json,
    ["token_x", "address"],
    ["token_y", "address"],
    mintX,
    mintY,
    "Meteora"
  );
  assertMintPair(mintIn, mintOut, mintX, mintY);

  const swapForY = mintOut.equals(mintY);
  const binArrays = await dlmm.getBinArrayForSwap(swapForY, 3);
  const quote = await dlmm.swapQuote(
    amountIn,
    swapForY,
    new BN(0),
    binArrays,
    false,
    3
  );
  const programId = dlmm.program.programId;
  const eventAuthority = DLMM.deriveEventAuthority(programId)[0];
  const bitmapExtension =
    dlmm.binArrayBitmapExtension?.publicKey ||
    dlmm.binArrayBitmapExtension ||
    programId;
  const [tokenXProgram, tokenYProgram] = await Promise.all([
    tokenProgramForMint(connection, mintX),
    tokenProgramForMint(connection, mintY),
  ]);

  return {
    amount_out: amountString(quote.outAmount, "Meteora output amount"),
    pool_accounts: {
      bin_array_bitmap_ext: bitmapExtension.toBase58(),
      reserve_x: dlmm.lbPair.reserveX.toBase58(),
      reserve_y: dlmm.lbPair.reserveY.toBase58(),
      token_x_mint: mintX.toBase58(),
      token_y_mint: mintY.toBase58(),
      oracle: dlmm.lbPair.oracle.toBase58(),
      event_authority: eventAuthority.toBase58(),
      token_x_program: tokenXProgram.toBase58(),
      token_y_program: tokenYProgram.toBase58(),
      bin_arrays: quote.binArraysPubkey.map((key) => key.toBase58()),
    },
  };
}

module.exports = { quoteMeteora };
