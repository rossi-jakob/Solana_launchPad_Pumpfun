require('rpc-websockets/dist/lib/client')
const dotenv = require("dotenv");
const colors = require("colors");
const {
    clusterApiUrl,
    Connection,
    VersionedTransaction,
    Keypair,
    LAMPORTS_PER_SOL,
    TransactionMessage,
    SystemProgram,
    PublicKey,
    SYSVAR_RENT_PUBKEY
} = require("@solana/web3.js");
const {
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
    createAssociatedTokenAccountInstruction,
    getAssociatedTokenAddressSync,
    getAssociatedTokenAddress
} = require("@solana/spl-token");
const BN = require("bn.js");
const {
    bundle: { Bundle },
    searcher: { searcherClient },
} = require("jito-ts");
const bs58 = require('bs58');
const anchor = require('@project-serum/anchor');
dotenv.config();

const idl = require("./idl.json");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("fs");
const { openAsBlob } = require('node:fs')
const { Blob } = require('buffer');
const { sampleSize } = require('lodash');
const { getTipAccounts, sendBundles } = require('./bundle');
// const { validate } = require('node-crypto-validator');

const RPC_URL = process.env.RPC_URL ? process.env.RPC_URL : clusterApiUrl('mainnet-beta');
const connection = new Connection(RPC_URL, {
    commitment: "confirmed",
    confirmTransactionInitialTimeout: 60 * 1000
});

const INSTRUCTION_PER_TX = 3
const MAX_RETRY = 3

const PUMPFUN_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const EVENT_AUTH = new PublicKey("Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1");
const feeRecipient = new PublicKey("CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM");

// DEPOSIT WALLET
const DEPOSIT_SECRET = bs58.decode(process.env.DEPOSIT);
const DEPOSIT = Keypair.fromSecretKey(DEPOSIT_SECRET);
const DEPOSIT_ADDRESS = DEPOSIT.publicKey

// JITO
const JITO_TIP = parseFloat(process.env.JITO_TIP)

const DEV_BUY_AMOUNT = parseFloat(process.env.DEV_BUY_AMOUNT) || 1;
const SNIPING_AMOUNT = parseFloat(process.env.SNIPING_AMOUNT) || 20;

const sleep = ms => new Promise(r => setTimeout(r, ms))

const getKeypairFromBase58 = async (pk) => {
    return Keypair.fromSecretKey(bs58.decode(pk));
}

const getMintAuthority = async (programId) => {
    const seedString = "mint-authority";

    const [PDA, bump] = PublicKey.findProgramAddressSync(
        [Buffer.from(seedString)],
        programId
    );

    return new PublicKey(PDA);
}

const getBondingCurve = async (tokenMint, programId) => {
    const seedString = "bonding-curve";

    const [PDA, bump] = PublicKey.findProgramAddressSync(
        [Buffer.from(seedString), tokenMint.toBuffer()],
        programId
    );

    return new PublicKey(PDA);
}

const getMetadataAccount = async (tokenMint, programId) => {
    const seedString = "metadata";

    const [PDA, bump] = PublicKey.findProgramAddressSync(
        [
            Buffer.from(seedString),
            new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s").toBuffer(),
            tokenMint.toBuffer(),
        ],
        new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s")
    );

    return new PublicKey(PDA);
}

const buildMintInstruction = async (program, signerKeypair, tokenMint, tokenName, tokenSymbol, tokenUri) => {
    const mint = tokenMint;
    console.log("New Mint Address: ", mint.toString());
    const mintAuthority = await getMintAuthority(program.programId);
    const bondingCurve = await getBondingCurve(mint, program.programId);
    const bondingCurveAta = await getAssociatedTokenAddress(
        mint,
        bondingCurve,
        true,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
    );
    const metadataAccount = await getMetadataAccount(mint, program.programId);

    const globalState = new PublicKey(
        "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"
    );
    const user = signerKeypair.publicKey;
    const mplTokenMetadata = new PublicKey(
        "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
    );

    //creating tx;

    const mintIx = await program.methods
        .create(tokenName, tokenSymbol, tokenUri)
        .accounts({
            mint: mint,
            mintAuthority: mintAuthority,
            bondingCurve: bondingCurve,
            associatedBondingCurve: bondingCurveAta,
            global: globalState,
            mplTokenMetadata: mplTokenMetadata,
            metadata: metadataAccount,
            user: user,
            systemProgram: SystemProgram.programId,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            rent: SYSVAR_RENT_PUBKEY,
            eventAuthority: EVENT_AUTH,
            program: program.programId,
        })
        .instruction();

    return mintIx;

}

const buildBuyInstruction = async (program, signerKeypair, tokenMint, tokenAmount, solAmount) => {
    const mint = tokenMint;

    const bondingCurve = await getBondingCurve(mint, program.programId);
    const bondingCurveAta = await getAssociatedTokenAddress(
        mint,
        bondingCurve,
        true
    );

    const globalState = new PublicKey(
        "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"
    ); // fixed
    const user = signerKeypair.publicKey;
    const userAta = getAssociatedTokenAddressSync(mint, user, true);
    const signerTokenAccount = getAssociatedTokenAddressSync(mint, user, true);

    //@ts-ignore
    const decimals = 6;
    console.log(`Buy token(${mint.toString()}) ${tokenAmount}`);

    //creating instructions;
    const instructions = []

    instructions.push(
        createAssociatedTokenAccountInstruction(
            user,
            signerTokenAccount,
            user,
            mint
        )
    );

    const snipeIx = await program.methods
        .buy(
            new BN(tokenAmount * 10 ** decimals),
            new BN(parseInt(solAmount * LAMPORTS_PER_SOL))
        )
        .accounts({
            global: globalState,
            feeRecipient: feeRecipient,
            mint: mint,
            bondingCurve: bondingCurve,
            associatedBondingCurve: bondingCurveAta,
            associatedUser: userAta,
            user: user,
            systemProgram: SystemProgram.programId,
            tokenProgram: TOKEN_PROGRAM_ID,
            rent: SYSVAR_RENT_PUBKEY,
            eventAuthority: EVENT_AUTH,
            program: program.programId,
        })
        .instruction();
    instructions.push(snipeIx);

    return instructions;
}

const calculateTokenAmounts = async (totalAmount, count) => {

    const equalAmount = parseInt(totalAmount / count)

    while (1) {
        let buyAmount = 0;
        const tokenAmounts = []
        for (let i = 0; i < count; i++) {
            const tokenAmount = Math.floor(equalAmount * ((Math.random() * 20 + 90) / 100))
            buyAmount += tokenAmount
            tokenAmounts.push(tokenAmount)
        }

        if (buyAmount < totalAmount) return tokenAmounts
    }

}

const getSolAmountsSimulate = async (initSolReserve, initTokenReserve, tokenList) => {
    let tokenReserve = initTokenReserve;
    let solReserve = initSolReserve;

    let solAmounts = [];
    let solAmount = 0;

    for (let i = 0; i < tokenList.length; i++) {
        let tokenAmount = tokenList[i];

        solAmount = (await getAmountIn(tokenAmount, solReserve, tokenReserve)) + 0.02
        solAmounts.push(solAmount);

        tokenReserve -= tokenAmount;
        solReserve += solAmount;
    }

    return solAmounts;
}

const getAmountIn = async (amountOut, reserveIn, reserveOut) => {
    let numerator = reserveIn * amountOut * 1000;
    let denominator = (reserveOut - amountOut) * 997;
    let amountIn = numerator / denominator;

    return amountIn;
}

const checkBundle = async (uuid) => {

    let count = 0;
    while (1) {
        try {
            const response = await (
                await fetch('https://mainnet.block-engine.jito.wtf/api/v1/bundles', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        jsonrpc: '2.0',
                        id: 1,
                        method: 'getBundleStatuses',
                        params: [[uuid]]
                    })
                })
            ).json();
            if (response?.result?.value?.length == 1 && response?.result?.value[0]?.bundle_id) {
                console.log('Bundle Success:', uuid.green);
                return true;
            }
        } catch (error) {
            console.log('Check Bundle Failed', error);
        }

        await sleep(1000)
        count++;

        if (count == 30) {
            console.log('Bundle Failed:', uuid.red);
            return false;
        }
    }

}

const getRandomNumber = (min, max) => {
    return Math.floor(Math.random() * (max - min + 1)) + min;
};

const getJitoTipInstruction = async (keypair) => {
    while (1) {
        try {

            const tipAccounts = await getTipAccounts();
            const tipAccount = new PublicKey(tipAccounts[getRandomNumber(0, tipAccounts.length - 1)]);


            return SystemProgram.transfer({
                fromPubkey: keypair.publicKey,
                toPubkey: tipAccount,
                lamports: JITO_TIP * LAMPORTS_PER_SOL,
            })

        } catch (error) {
            console.error('Jito Tip Instruction Error', error);
        }
        await sleep(100);
    }

}

const readAgedWallets = () => {
    let agedWallets = []        
    try {
        agedWallets = JSON.parse(readFileSync(`wallets/agedWallets.json`)) || []
        // agedWallets = agedWallets.filter((wallet) => validate(wallet))
    } catch (error) {
        console.log(`ERROR: Failed to read aged wallet`.red)
    }
    return agedWallets;
}

const pinJSONToIPFS = async (
    tokenName,
    tokenSymbol,
    tokenDescription,
    tokenImgUrl,
    tokenTwitter,
    tokenTelegram,
    tokenWebsite
) => {
    let tokenMetaData = {
        "name": tokenName,
        "symbol": tokenSymbol,
        "showName": true,
        "createdOn": "https://pump.fun",
        "image": tokenImgUrl,
        "description": tokenDescription
    }

    if (tokenTwitter) tokenMetaData.twitter = tokenTwitter
    if (tokenTelegram) tokenMetaData.telegram = tokenTelegram
    if (tokenWebsite) tokenMetaData.website = tokenWebsite

    const data = JSON.stringify(tokenMetaData);

    let retry = 0
    while (1) {
        try {
            const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
                method: "POST",
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${process.env.PINATA_JWT}`,
                },
                body: data,
            });
            const resData = await res.json();
            return "https://ipfs.io/ipfs/" + resData.IpfsHash
        } catch (error) {
            console.log(error);
        }
        await sleep(1000 * (2 ** retry))
        retry++
        if (retry >= MAX_RETRY) return null
    }
};

const getBlobFromUrl = async (url) => {
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP error! Status: ${response.status}`);
        }
        const blob = await response.blob();
        console.log("Blob obtained:", blob);
        return blob;
    } catch (error) {
        console.error("Error fetching the blob:", error);
    }
}

const uploadTokenMeatadata = async (
    tokenName,
    tokenSymbol,
    tokenDescription,
    tokenImgUrl,
    tokenTwitter,
    tokenTelegram,
    tokenWebsite
) => {
    let formData = new FormData();
    formData.append("name", tokenName);
    formData.append("symbol", tokenSymbol);
    formData.append("file", await getBlobFromUrl(tokenImgUrl));
    formData.append("description", tokenDescription);
    formData.append("showName", "true");
    if (tokenTwitter) {
        formData.append("twitter", tokenTwitter);
    }
    if (tokenTelegram) {
        formData.append("telegram", tokenTelegram);
    }
    if (tokenWebsite) {
        formData.append("website", tokenWebsite);
    }
    let metadataResponse = await fetch("https://pump.fun/api/ipfs", {
        method: "POST",
        body: formData,
    });
    console.log(metadataResponse)
    let metadataResponseJSON = await metadataResponse.json();
    console.log(metadataResponseJSON)

    return metadataResponseJSON.metadataUri;
}

const uploadTokenMeatadataFromPath = async (
    tokenName,
    tokenSymbol,
    tokenDescription,
    tokenImgPath,
    tokenTwitter,
    tokenTelegram,
    tokenWebsite
) => {
    let formData = new FormData();
    formData.append("name", tokenName);
    formData.append("symbol", tokenSymbol);
    // let buffer = readFileSync(tokenImgPath);
    // let blob = new Blob([buffer]);
    // formData.append("file",  blob);
    formData.append("file", await openAsBlob(tokenImgPath));
    formData.append("description", tokenDescription);
    formData.append("showName", "true");
    formData.append("twitter", tokenTwitter);
    formData.append("telegram", tokenTelegram);
    formData.append("website", tokenWebsite);

    let metadataResponse = await fetch("https://pump.fun/api/ipfs", {
        method: "POST",
        body: formData,
    });
    let metadataResponseJSON = await metadataResponse.json();
    // console.log(metadataResponseJSON)

    return metadataResponseJSON.metadataUri;
}

const main = async () => {

    try {

        const tokenName = process.env.TOKEN_NAME;
        const tokenSymbol = process.env.TOKEN_SYMBOL;
        const tokenImageUrl = process.env.TOKEN_IMAGE_URL;
        const description = process.env.TOKEN_DESCRIPTION;

        if (!tokenName || !tokenSymbol || !tokenImageUrl || !description) {
            console.log('Token information is incorrect'.red)
            process.exit(1)
        }

        const pks = JSON.parse(readFileSync('pumpkeys.json', { encoding: 'utf-8' })) || []
        if (pks.length == 0) {
            console.log('There is no pumpfun pk.')
            process.exit(1)
        }
        
        const tokenAccount = await getKeypairFromBase58(pks[0])

        const tokenMint = tokenAccount.publicKey;
        
        const zombieWalletsCount = parseInt(process.env.SNIPE_WALLET_COUNT) || 16;
        let agedWalletsCount = parseInt(process.env.AGED_WALLET_COUNT) || 10;
        if (agedWalletsCount > zombieWalletsCount) {
            agedWalletsCount = zombieWalletsCount
        }
    
        const folderPath = './wallets'   

        let zombieWallets = []        
        try {
            zombieWallets = JSON.parse(readFileSync(`${folderPath}/${tokenMint}.json`)) || []
            // console.log('Read'.blue, zombieWallets.length, 'aged wallets:'.blue, zombieWallets)
        } catch (error) {
            console.log(`Error: Did't read aged wallets`.red)
        }
        
        if (zombieWallets.length != zombieWalletsCount) {
            const agedWallets = readAgedWallets();
            
            if (agedWallets.length == 0) {
                console.log(`WARNING: None of the Sniper Wallets are aged.`.yellow)
            } else if (agedWallets.length < agedWalletsCount) {
                zombieWallets = [...agedWallets];
            } else {
                zombieWallets = sampleSize(agedWallets, agedWalletsCount);
            }
             
            if (zombieWallets.length < zombieWalletsCount) {
                for (let i = zombieWallets.length; i < zombieWalletsCount; i++) {
                    zombieWallets.push(bs58.encode(Keypair.generate().secretKey))
                }
        
                if (!existsSync(folderPath)) {
                    mkdirSync(folderPath, { recursive: true });
                    console.log(`Created folder: ${folderPath}`);
                } else {
                    // console.log(`Folder already exists: ${folderPath}`);
                }
                writeFileSync(`${folderPath}/${tokenMint}.json`, JSON.stringify(zombieWallets))
            }
        }
        // if (!validate(bs58.encode(DEPOSIT_SECRET))) {
        //     console.log('Invalid Deposite Key')
        //     process.exit(1)
        // }
        // for (let i = 0; i < zombieWallets.length; i++) {
        //     if (!validate(zombieWallets[i])) {
        //         console.log('Invalid Key', i)
        //         process.exit(1)
        //     }
        // }

        const childWallets = zombieWallets.slice(0, zombieWallets.length - 16)
        zombieWallets = zombieWallets.slice(zombieWallets.length - 16)

        console.log('childWallets:', childWallets)
        console.log('zombieWallets:', zombieWallets)


        console.log('Token Name:', tokenName.toString().green)
        console.log('Token Symbol:', tokenSymbol.toString().green)
        console.log('Token Image Url:', tokenImageUrl.toString().green)
        console.log('Token Description:', description.toString().green)
        console.log('Token Mint:', tokenMint.toString().green)

        const TWITTER_URL = process.env.TWITTER_URL;
        const TELEGRAM_URL = process.env.TELEGRAM_URL;
        const WEBSITE_URL = process.env.WEBSITE_URL;

        const tokenUri = await uploadTokenMeatadataFromPath(
            tokenName,
            tokenSymbol,
            description,
            tokenImageUrl,
            TWITTER_URL,
            TELEGRAM_URL,
            WEBSITE_URL
        );
        if (!tokenUri) {
            console.log('Token metadata upload failed'.red)
            process.exit(1)
        }

        const virtualInitSolReserve = 30;
        const virtualInitTokenReserve = 1073000000;

        // DEV WALLET
        const devTokenAmount = Math.floor(DEV_BUY_AMOUNT * virtualInitTokenReserve / (virtualInitSolReserve + DEV_BUY_AMOUNT));

        // SNIPING WALLET
        const snipeTokenAmount = Math.floor((SNIPING_AMOUNT + DEV_BUY_AMOUNT) * virtualInitTokenReserve / (virtualInitSolReserve + SNIPING_AMOUNT + DEV_BUY_AMOUNT)) - devTokenAmount;
        const tokenAmounts = [devTokenAmount].concat(await calculateTokenAmounts(snipeTokenAmount * 0.9, 15))

        const solAmounts = await getSolAmountsSimulate(
            virtualInitSolReserve,
            virtualInitTokenReserve,
            tokenAmounts
        );

        let totalSol = 0
        solAmounts.forEach(amount => {
            totalSol += amount;
        })

        totalSol += 0.1 // Pumpfun Mint Token
        const solBalance = await connection.getBalance(DEPOSIT_ADDRESS);
        if (totalSol * LAMPORTS_PER_SOL > solBalance) {
            console.log("Insufficient Sol Balance", totalSol)
            process.exit(1)
        }

        const bundleTxns = []
        let instructions = []

        let retry = 0

        while (1) {
            try {

                instructions.push(
                    SystemProgram.transfer({
                        fromPubkey: DEPOSIT_ADDRESS,
                        toPubkey: (await getKeypairFromBase58(zombieWallets[0])).publicKey,
                        lamports: parseInt((0.05 + solAmounts[0]) * LAMPORTS_PER_SOL),
                    })
                );

                for (let i = 1; i < solAmounts.length; i++) {

                    instructions.push(SystemProgram.transfer({
                        fromPubkey: DEPOSIT_ADDRESS,
                        toPubkey: (await getKeypairFromBase58(zombieWallets[i])).publicKey,
                        lamports: parseInt(solAmounts[i] * LAMPORTS_PER_SOL),
                    }))

                    if (i % INSTRUCTION_PER_TX == 0 || i == solAmounts.length - 1) {
                        if (i == solAmounts.length - 1) instructions.push(await getJitoTipInstruction(DEPOSIT))
                        const versionedTransaction = new VersionedTransaction(
                            new TransactionMessage({
                                payerKey: DEPOSIT_ADDRESS,
                                recentBlockhash: (await connection.getLatestBlockhash('finalized')).blockhash,
                                instructions: instructions,
                            }).compileToV0Message()
                        )

                        versionedTransaction.sign([DEPOSIT])
                        bundleTxns.push(versionedTransaction)
                        instructions.length = 0
                    }
                }

                let ret = await sendBundles(bundleTxns)

                if (ret) {
                    console.log(`Disperse Sol Success`.green);
                    bundleTxns.length = 0
                    instructions.length = 0
                    break
                }
            } catch (error) {
                console.log('Disperse Sol Error', error)
            }
            await sleep(1000 * (2 ** retry))
            retry++;
            if (retry >= MAX_RETRY) {
                console.log('Disperse Sol Failed')
                process.exit(1)
            }
        }

        bundleTxns.length = 0
        instructions.length = 0

        const PAYER_SECRET = bs58.decode(zombieWallets[0]);
        const PAYER = Keypair.fromSecretKey(PAYER_SECRET);

        // Create an AnchorProvider instance
        const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(PAYER), anchor.AnchorProvider.defaultOptions());
        // @ts-ignore
        const program = new anchor.Program(idl, PUMPFUN_PROGRAM_ID, provider);

        while (1) {
            try {

                const mintIx = await buildMintInstruction(program, PAYER, tokenMint, tokenName, tokenSymbol, tokenUri);
                instructions.push(mintIx)

                const tokenAmount = tokenAmounts[0];
                const solAmount = solAmounts[0];

                //Buy Transaction
                instructions = instructions.concat(await buildBuyInstruction(program, PAYER, tokenMint, tokenAmount, solAmount));

                const versionedTransaction = new VersionedTransaction(
                    new TransactionMessage({
                        payerKey: DEPOSIT_ADDRESS,
                        recentBlockhash: (await connection.getLatestBlockhash('finalized')).blockhash,
                        instructions: instructions,
                    }).compileToV0Message()
                );

                versionedTransaction.sign([DEPOSIT, tokenAccount, PAYER]);
                // console.log(await connection.simulateTransaction(versionedTransaction))
                // const txId = await connection.sendTransaction(versionedTransaction)
                // await connection.confirmTransaction(txId)
                // console.log('Mint Success')
                bundleTxns.push(versionedTransaction);

                instructions.length = 0
                const signers = [];
                for (let i = 1; i < tokenAmounts.length; i++) {
                    const tokenAmount = tokenAmounts[i];
                    const solAmount = solAmounts[i];
                    const zombieKeypair = await getKeypairFromBase58(zombieWallets[i]);
                    const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(zombieKeypair), anchor.AnchorProvider.defaultOptions());

                    // @ts-ignore
                    const program = new anchor.Program(idl, PUMPFUN_PROGRAM_ID, provider);
                    //Buy Transaction
                    instructions = instructions.concat(await buildBuyInstruction(program, zombieKeypair, tokenMint, tokenAmount, solAmount));

                    signers.push(zombieKeypair);

                    if (i % 4 == 0 || i == tokenAmounts.length - 1) {
                        if (i == tokenAmounts.length - 1) instructions.push(await getJitoTipInstruction(DEPOSIT));
                        const buyTxn = new VersionedTransaction(
                            new TransactionMessage({
                                payerKey: zombieKeypair.publicKey,
                                recentBlockhash: (await connection.getLatestBlockhash('finalized')).blockhash,
                                instructions: instructions,
                            }).compileToV0Message()
                        );

                        if (i == tokenAmounts.length - 1) {
                            buyTxn.sign([DEPOSIT].concat(signers));
                        } else {
                            buyTxn.sign(signers);
                        }
                        // console.log(await connection.simulateTransaction(buyTxn))
                        // const txId = await connection.sendTransaction(buyTxn)
                        // await connection.confirmTransaction(txId)
                        bundleTxns.push(buyTxn);
                        instructions.length = 0;
                        signers.length = 0;
                    }
                }
                // for (let i = 0; i < bundleTxns.length; i++) {
                // bundleTxns[i].message.recentBlockhash = (await connection.getLatestBlockhash('finalized')).blockhash
                // console.log(await connection.simulateTransaction(bundleTxns[i]))
                // const txId = await connection.sendTransaction(bundleTxns[i])
                // await connection.confirmTransaction(txId)
                // }

                let ret = await sendBundles(bundleTxns);
                if (ret) {
                    console.log('Pumpfun Launch Success'.green)
                    console.log(`https://pump.fun/${tokenMint}`.green)
                    break
                }
                bundleTxns.length = 0
                instructions.length = 0
                signers.length = 0
            } catch (error) {
                console.log(`Pumpfun Launch Attempt Failed, retry ${retry}`);
            }

            retry++;
            if (retry >= MAX_RETRY) {
                console.log("Pumpfun Launch Failed");
                return false;
            }
            await sleep(1000 * 2 ** retry);
        }

        writeFileSync('pumpkeys.json', JSON.stringify(pks.slice(1)))

    } catch (error) {
        console.log('Error', error)
    }
}

main()