const { PublicKey } = require("@solana/web3.js");
const BN = require("bn.js");

const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);
const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
);

function asPublicKey(value, label) {
  if (value && value.publicKey) {
    return asPublicKey(value.publicKey, label);
  }
  if (value && value.address) {
    return asPublicKey(value.address, label);
  }
  if (value instanceof PublicKey) {
    return value;
  }
  if (typeof value !== "string") {
    throw new Error(`${label} is missing or is not a public key.`);
  }
  try {
    return new PublicKey(value);
  } catch (error) {
    throw new Error(`${label} is not a valid public key: ${error.message}`);
  }
}

function toIntegerAmount(value, label) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new Error(`${label} must be a positive integer string.`);
  }
  return new BN(value, 10);
}

function amountString(value, label) {
  if (value && typeof value.toString === "function") {
    const result = value.toString();
    if (/^\d+$/.test(result) && result !== "0") {
      return result;
    }
  }
  throw new Error(`${label} is missing or invalid.`);
}

function assertSavedMintPair(rawJson, mintAPath, mintBPath, mintA, mintB, label) {
  if (!rawJson || typeof rawJson !== "object") {
    throw new Error(`${label} quote requires the saved provider pool JSON.`);
  }
  const storedMintA = asPublicKey(
    mintAPath.reduce((value, key) => value?.[key], rawJson),
    `${label} saved mint A`
  );
  const storedMintB = asPublicKey(
    mintBPath.reduce((value, key) => value?.[key], rawJson),
    `${label} saved mint B`
  );
  if (
    !((storedMintA.equals(mintA) && storedMintB.equals(mintB)) ||
      (storedMintA.equals(mintB) && storedMintB.equals(mintA)))
  ) {
    throw new Error(`${label} saved pool JSON does not match the RPC pool mints.`);
  }
}

async function tokenProgramForMint(connection, mint) {
  const account = await connection.getAccountInfo(mint);
  if (!account) {
    throw new Error(`Mint account ${mint.toBase58()} was not found.`);
  }
  return account.owner;
}

function assertMintPair(mintIn, mintOut, mintA, mintB) {
  if (!((mintIn.equals(mintA) && mintOut.equals(mintB)) ||
        (mintIn.equals(mintB) && mintOut.equals(mintA)))) {
    throw new Error("Input and output mints do not match the selected pool.");
  }
}

module.exports = {
  MEMO_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  amountString,
  asPublicKey,
  assertMintPair,
  assertSavedMintPair,
  toIntegerAmount,
  tokenProgramForMint,
};
