const http = require("node:http");
const { Connection } = require("@solana/web3.js");

const rpcUrl = process.env.SOLANA_RPC_URL;
if (!rpcUrl) {
  throw new Error("SOLANA_RPC_URL must be configured for the quote service.");
}

const connection = new Connection(rpcUrl, "confirmed");
const quoteHandlers = {
  meteora: (input) => require("./quotes/meteora").quoteMeteora(input),
  orca: (input) => require("./quotes/orca").quoteOrca(input),
  raydium_clmm: (input) =>
    require("./quotes/raydium_clmm").quoteRaydiumClmm(input),
  raydium_cpmm: (input) =>
    require("./quotes/raydium_cpmm").quoteRaydiumCpmm(input),
};

function sendJson(response, status, value) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body exceeds 1 MB."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error(`Invalid JSON request: ${error.message}`));
      }
    });
    request.on("error", reject);
  });
}

const server = http.createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/healthz") {
    return sendJson(response, 200, { status: "ok" });
  }
  if (request.method !== "POST" || request.url !== "/quote") {
    return sendJson(response, 404, { error: "Not found." });
  }

  try {
    const input = await readJson(request);
    const handler = quoteHandlers[input.dex];
    if (!handler) {
      return sendJson(response, 422, { error: `Unsupported DEX: ${input.dex}` });
    }
    const quote = await handler({ connection, ...input });
    return sendJson(response, 200, quote);
  } catch (error) {
    console.error("Quote request failed:", error);
    return sendJson(response, 422, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

server.listen(Number(process.env.PORT || 8090), "0.0.0.0");
