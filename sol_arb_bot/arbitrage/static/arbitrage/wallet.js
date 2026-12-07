    const walletButton =
      document.getElementById("wallet-connect-button");
    const walletProviderSelect =
      document.getElementById("wallet-provider-select");
    const wrapButton =
      document.getElementById("wrap-sol-button");
    const withdrawButton =
      document.getElementById("withdraw-wsol-button");
    const walletAddressLabel =
      document.getElementById("wallet-address");
    const solBalanceLabel =
      document.getElementById("sol-balance");
    const wsolBalanceLabel =
      document.getElementById("wsol-balance");
    const walletMessage =
      document.getElementById("wallet-message");
    const walletRpcUrl = "http://127.0.0.1:8899";
    let connectedWallet = null;
    let connectedWalletName = null;
    let connectedProvider = null;
    const walletEventProviders = new WeakSet();

    function shortAddress(address) {
      return `${address.slice(0, 4)}...${address.slice(-4)}`;
    }

    function formatLamports(lamports) {
      const whole = Math.floor(lamports / 1000000000);
      const fraction = String(lamports % 1000000000)
        .padStart(9, "0")
        .replace(/0+$/, "");

      return fraction ? `${whole}.${fraction}` : String(whole);
    }

    function getWalletContext(address) {
      if (!window.solanaWeb3) {
        throw new Error("Could not load the Solana web3 library.");
      }

      const {
        PublicKey,
        SystemProgram,
        Transaction,
        TransactionInstruction,
      } = window.solanaWeb3;
      const tokenProgram = new PublicKey(
        "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
      );
      const associatedTokenProgram = new PublicKey(
        "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
      );
      const nativeMint = new PublicKey(
        "So11111111111111111111111111111111111111112"
      );
      const owner = new PublicKey(address);
      const [associatedTokenAddress] =
        PublicKey.findProgramAddressSync(
          [
            owner.toBuffer(),
            tokenProgram.toBuffer(),
            nativeMint.toBuffer(),
          ],
          associatedTokenProgram
        );
      const connection = new window.solanaWeb3.Connection(
        walletRpcUrl,
        "confirmed"
      );

      return {
        associatedTokenAddress,
        associatedTokenProgram,
        connection,
        nativeMint,
        owner,
        SystemProgram,
        tokenProgram,
        Transaction,
        TransactionInstruction,
      };
    }

    function createAtaInstruction(context) {
      return new context.TransactionInstruction({
        programId: context.associatedTokenProgram,
        keys: [
          { pubkey: context.owner, isSigner: true, isWritable: true },
          {
            pubkey: context.associatedTokenAddress,
            isSigner: false,
            isWritable: true,
          },
          { pubkey: context.owner, isSigner: false, isWritable: false },
          { pubkey: context.nativeMint, isSigner: false, isWritable: false },
          {
            pubkey: context.SystemProgram.programId,
            isSigner: false,
            isWritable: false,
          },
          {
            pubkey: context.tokenProgram,
            isSigner: false,
            isWritable: false,
          },
        ],
        data: Uint8Array.of(1), // Associated Token Program: create idempotently.
      });
    }

    function createSyncNativeInstruction(context) {
      return new context.TransactionInstruction({
        programId: context.tokenProgram,
        keys: [
          {
            pubkey: context.associatedTokenAddress,
            isSigner: false,
            isWritable: true,
          },
        ],
        data: Uint8Array.of(17), // SPL Token: SyncNative.
      });
    }

    function createCloseAtaInstruction(context) {
      return new context.TransactionInstruction({
        programId: context.tokenProgram,
        keys: [
          {
            pubkey: context.associatedTokenAddress,
            isSigner: false,
            isWritable: true,
          },
          { pubkey: context.owner, isSigner: false, isWritable: true },
          { pubkey: context.owner, isSigner: true, isWritable: false },
        ],
        data: Uint8Array.of(9), // SPL Token: CloseAccount.
      });
    }

    function getWalletProvider(name) {
      if (name === "phantom") {
        const provider =
          (window.phantom && window.phantom.solana) ||
          (window.solana && window.solana.isPhantom
            ? window.solana
            : null);

        return provider && provider.isPhantom ? provider : null;
      }

      const provider =
        (window.backpack && window.backpack.solana) ||
        window.backpack;

      if (
        provider &&
        (provider.isBackpack ||
          (typeof provider.connect === "function" &&
            typeof provider.signTransaction === "function"))
      ) {
        return provider;
      }

      return null;
    }

    function publicKeyToAddress(publicKey) {
      if (typeof publicKey === "string") {
        return publicKey;
      }

      if (publicKey && typeof publicKey.toBase58 === "function") {
        return publicKey.toBase58();
      }

      if (publicKey && typeof publicKey.toBytes === "function") {
        return new window.solanaWeb3.PublicKey(
          publicKey.toBytes()
        ).toBase58();
      }

      if (publicKey && typeof publicKey.toString === "function") {
        const address = publicKey.toString();
        if (address !== "[object Object]") {
          return address;
        }
      }

      throw new Error("The wallet did not provide a valid public key.");
    }

    function resetWalletConnection() {
      connectedWallet = null;
      connectedWalletName = null;
      connectedProvider = null;
      walletButton.textContent = "Connect Wallet";
      walletAddressLabel.textContent = "";
      solBalanceLabel.textContent = "SOL balance: not connected";
      wsolBalanceLabel.textContent = "WSOL ATA: not checked";
      wrapButton.disabled = true;
      withdrawButton.disabled = true;
    }

    function watchWallet(provider) {
      if (
        walletEventProviders.has(provider) ||
        typeof provider.on !== "function"
      ) {
        return;
      }

      walletEventProviders.add(provider);
      provider.on("accountChanged", (publicKey) => {
        if (connectedProvider !== provider) {
          return;
        }

        if (!publicKey) {
          resetWalletConnection();
          return;
        }

        connectedWallet = publicKeyToAddress(publicKey);
        walletAddressLabel.textContent =
          `${connectedWalletName}: ${connectedWallet}`;
        refreshWalletState().catch((error) => {
          walletMessage.textContent = error.message;
        });
      });
      provider.on("disconnect", () => {
        if (connectedProvider === provider) {
          resetWalletConnection();
        }
      });
    }

    async function refreshWalletState() {
      if (!connectedWallet) {
        return;
      }

      const context = getWalletContext(connectedWallet);
      const [lamports, ataInfo] = await Promise.all([
        context.connection.getBalance(context.owner, "confirmed"),
        context.connection.getAccountInfo(
          context.associatedTokenAddress,
          "confirmed"
        ),
      ]);

      solBalanceLabel.textContent =
        `SOL balance: ${formatLamports(lamports)} SOL`;
      withdrawButton.disabled = !ataInfo;

      if (!ataInfo) {
        wsolBalanceLabel.textContent = "WSOL ATA: not created";
        return;
      }

      const tokenBalance =
        await context.connection.getTokenAccountBalance(
          context.associatedTokenAddress,
          "confirmed"
        );
      wsolBalanceLabel.textContent =
        `WSOL ATA balance: ${tokenBalance.value.uiAmountString} WSOL`;
    }

    async function signAndSend(
      provider,
      context,
      transaction,
      blockhash,
      walletName
    ) {
      const signedTransaction =
        walletName === "Backpack"
          ? await provider.signTransaction(
              transaction,
              context.owner
            )
          : await provider.signTransaction(transaction);
      const signature =
        await context.connection.sendRawTransaction(
          signedTransaction.serialize(),
          { preflightCommitment: "confirmed" }
        );

      await context.connection.confirmTransaction(
        {
          signature,
          blockhash: blockhash.blockhash,
          lastValidBlockHeight: blockhash.lastValidBlockHeight,
        },
        "confirmed"
      );

      return signature;
    }

    async function connectWallet() {
      const walletName = walletProviderSelect.value;
      const provider = getWalletProvider(walletName);
      if (!provider) {
        throw new Error(
          `${walletName} was not detected. Install or enable its browser extension.`
        );
      }

      const response = await provider.connect();
      const publicKey =
        (response && response.publicKey) || provider.publicKey;
      if (!publicKey) {
        throw new Error(`${walletName} did not return a wallet address.`);
      }

      connectedProvider = provider;
      connectedWalletName =
        walletName === "backpack" ? "Backpack" : "Phantom";
      connectedWallet = publicKeyToAddress(publicKey);
      walletButton.textContent = shortAddress(connectedWallet);
      walletAddressLabel.textContent =
        `${connectedWalletName}: ${connectedWallet}`;
      watchWallet(provider);

      await refreshWalletState();
      wrapButton.disabled = false;
    }

    walletButton.addEventListener("click", async () => {
      walletButton.disabled = true;
      walletMessage.textContent = "";

      try {
        await connectWallet();
      } catch (error) {
        walletMessage.textContent =
          error.message || "Wallet connection failed.";
      } finally {
        walletButton.disabled = false;
      }
    });

    wrapButton.addEventListener("click", async () => {
      if (!connectedWallet) {
        walletMessage.textContent = "Connect a wallet first.";
        return;
      }

      wrapButton.disabled = true;
      walletMessage.textContent = "Preparing the wrap transaction...";

      try {
        const provider = connectedProvider;
        if (!provider) {
          throw new Error("Connect a wallet before wrapping SOL.");
        }

        const context = getWalletContext(connectedWallet);
        const balance = await context.connection.getBalance(
          context.owner,
          "confirmed"
        );
        if (!Number.isSafeInteger(balance)) {
          throw new Error("Wallet balance exceeds the safe transaction range.");
        }

        const ataInfo = await context.connection.getAccountInfo(
          context.associatedTokenAddress,
          "confirmed"
        );
        const walletRent =
          await context.connection.getMinimumBalanceForRentExemption(0);
        const ataRent = ataInfo
          ? 0
          : await context.connection.getMinimumBalanceForRentExemption(165);
        const blockhash = await context.connection.getLatestBlockhash(
          "confirmed"
        );
        const transaction = new context.Transaction({
          feePayer: context.owner,
          recentBlockhash: blockhash.blockhash,
        });

        transaction.add(
          createAtaInstruction(context),
          context.SystemProgram.transfer({
            fromPubkey: context.owner,
            toPubkey: context.associatedTokenAddress,
            lamports: 0,
          }),
          createSyncNativeInstruction(context)
        );

        const feeQuote = await context.connection.getFeeForMessage(
          transaction.compileMessage(),
          "confirmed"
        );
        if (feeQuote.value === null) {
          throw new Error("Could not estimate the transaction fee.");
        }

        const withdrawTransaction = new context.Transaction({
          feePayer: context.owner,
          recentBlockhash: blockhash.blockhash,
        });
        withdrawTransaction.add(createCloseAtaInstruction(context));
        const withdrawFeeQuote =
          await context.connection.getFeeForMessage(
            withdrawTransaction.compileMessage(),
            "confirmed"
          );
        if (withdrawFeeQuote.value === null) {
          throw new Error("Could not estimate the withdraw transaction fee.");
        }

        const amountToWrap =
          balance -
          walletRent -
          ataRent -
          feeQuote.value -
          withdrawFeeQuote.value;
        if (amountToWrap <= 0) {
          throw new Error(
            "There is not enough SOL to keep the wallet rent reserve, ATA rent, and both transaction fees."
          );
        }

        transaction.instructions[1] =
          context.SystemProgram.transfer({
            fromPubkey: context.owner,
            toPubkey: context.associatedTokenAddress,
            lamports: amountToWrap,
          });

        walletMessage.textContent =
          `Approve wrapping ${formatLamports(amountToWrap)} SOL in ${connectedWalletName}.`;
        await signAndSend(
          provider,
          context,
          transaction,
          blockhash,
          connectedWalletName
        );
        await refreshWalletState();
        walletMessage.textContent = "SOL wrapped successfully.";
      } catch (error) {
        walletMessage.textContent =
          error.message || "Could not wrap SOL.";
      } finally {
        wrapButton.disabled = !connectedWallet;
      }
    });

    withdrawButton.addEventListener("click", async () => {
      if (!connectedWallet) {
        walletMessage.textContent = "Connect a wallet first.";
        return;
      }

      withdrawButton.disabled = true;
      walletMessage.textContent = "Preparing the withdraw transaction...";

      try {
        const provider = connectedProvider;
        if (!provider) {
          throw new Error("Connect a wallet before withdrawing WSOL.");
        }

        const context = getWalletContext(connectedWallet);
        const ataInfo = await context.connection.getAccountInfo(
          context.associatedTokenAddress,
          "confirmed"
        );
        if (!ataInfo) {
          throw new Error("This wallet has no WSOL ATA to close.");
        }
        if (!ataInfo.owner.equals(context.tokenProgram)) {
          throw new Error("The associated account is not owned by the SPL Token program.");
        }

        const blockhash = await context.connection.getLatestBlockhash(
          "confirmed"
        );
        const transaction = new context.Transaction({
          feePayer: context.owner,
          recentBlockhash: blockhash.blockhash,
        });
        transaction.add(createCloseAtaInstruction(context));

        walletMessage.textContent =
          `Approve closing the WSOL ATA in ${connectedWalletName}.`;
        await signAndSend(
          provider,
          context,
          transaction,
          blockhash,
          connectedWalletName
        );
        await refreshWalletState();
        walletMessage.textContent =
          "WSOL ATA closed; its SOL was returned to your wallet.";
      } catch (error) {
        walletMessage.textContent =
          error.message || "Could not withdraw WSOL.";
      } finally {
        withdrawButton.disabled = !connectedWallet;
      }
    });