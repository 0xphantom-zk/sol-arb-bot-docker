const { Keypair } = require("@solana/web3.js");
const { Raydium } = require("@raydium-io/raydium-sdk-v2");
const { asPublicKey } = require("./common");

const raydiumClients = new WeakMap();

async function getRaydium(connection) {
  let raydiumPromise = raydiumClients.get(connection);
  if (!raydiumPromise) {
    raydiumPromise = Raydium.load({
      connection,
      owner: Keypair.generate(),
      disableLoadToken: true,
    });
    raydiumClients.set(connection, raydiumPromise);
  }
  try {
    return await raydiumPromise;
  } catch (error) {
    raydiumClients.delete(connection);
    throw error;
  }
}

function apiMint(poolInfo, side) {
  return asPublicKey(poolInfo[`mint${side}`]?.address, `mint${side}`);
}

function getNestedPublicKey(value, paths, label) {
  for (const path of paths) {
    let current = value;
    for (const key of path.split(".")) {
      current = current?.[key];
    }
    if (current) {
      return asPublicKey(current, label);
    }
  }
  throw new Error(`${label} was not present in the RPC or saved pool data.`);
}

module.exports = { apiMint, getNestedPublicKey, getRaydium };
