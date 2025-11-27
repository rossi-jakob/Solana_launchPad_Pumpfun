const { getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction, createTransferInstruction } = require("@solana/spl-token");
const { Connection, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { TransactionMessage } = require("@solana/web3.js");
const { VersionedTransaction } = require("@solana/web3.js");
const { Keypair } = require("@solana/web3.js");
const { PublicKey } = require("@solana/web3.js");
const bs58 = require('bs58');
const colors = require("colors");

const dotenv = require("dotenv");
const { sendBundles, getTipAccounts } = require("./bundle");
const { SystemProgram } = require("@solana/web3.js");
const base58 = require("bs58");
dotenv.config();

const JITO_TIP = parseFloat(process.env.JITO_TIP)

const RPC_URL = process.env.RPC_URL ? process.env.RPC_URL : clusterApiUrl('mainnet-beta');
const connection = new Connection(RPC_URL, {
    commitment: "confirmed",
    confirmTransactionInitialTimeout: 60 * 1000
});

// DEPOSIT WALLET
const DEPOSIT_SECRET = bs58.decode(process.env.DEPOSIT);
const DEPOSIT = Keypair.fromSecretKey(DEPOSIT_SECRET);
const DEPOSIT_ADDRESS = DEPOSIT.publicKey

const INSTRUCTION_PER_TX = 5

const getTokenBalance = async (wallet, tokenMint) => {
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(wallet, {
        mint: tokenMint,
    });
    let balance = 0;
    for (let i = 0; i < tokenAccounts?.value?.length; i++) {
        const account = tokenAccounts.value[i];
        if (tokenMint.toBase58() == account.account.data.parsed.info.mint) {
            balance = account.account.data.parsed.info.tokenAmount.amount;
        }
    }
    return parseInt(balance);
}

const getRandom = (value, count, oneEle) => {
    if (count == 1) {
        return [value];
    }

    let total = 0;
    const b = oneEle && value > oneEle * 1.2
    if (b) {
        value -= oneEle;
        count--;
    }
    let equal = value / count
    let result = []
    if (b) {
        result.push(oneEle)
    }
    for(let i = 0; i < count -1; i ++) {
        const amount = Math.floor(equal * (Math.random() * 20 + 90) / 100)
        total += amount
        result.push(amount)
    }
    result.push(value - total)
    return result.sort((a, b) => b - a);
}

const disperseTokens_ = async (
    // token,
    // mainWallets,
    // childWallets
) => {
    const mainWallets = [
        'a',
        'b',
        'c',
        'd',
        'e',
        'f',
        'g',
    ]
    const childWallets = [
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        '11',
        '12',
        '13',
        '14',
        '15',
        '16',
        '17',
    ]
    // const mint = new PublicKey(token);

    const mainWalletCount = mainWallets.length;
    const totalCount = mainWalletCount + childWallets.length;

    const childCount = Math.floor(totalCount / mainWalletCount) - 1;
    const mod = totalCount % mainWalletCount;

    let disperseWalletCount = []  
    let disperseWalletList = []    
    for (let i = 0; i < mainWalletCount; i++) {
        let disperseWallets = []   
        // for (let j = i; j < childWallets.length - mod; j += mainWalletCount) {
        //     disperseWallets.push(childWallets[j])
        // }
        for (let j = i * childCount; j < (i+1)*childCount; j ++) {
            disperseWallets.push(childWallets[j])
        }

        if (i > mainWalletCount - mod - 1) {
            disperseWallets.push(childWallets.length + i - mainWalletCount + 1)
        }

        disperseWalletCount.push(disperseWallets.length);
        disperseWalletList.push(disperseWallets);
    }

    console.log('>>> count:', disperseWalletCount)
    console.log('>>> list:', disperseWalletList)
}

const getRandomNumber = (min, max) => {
    return Math.floor(Math.random() * (max - min + 1)) + min;
};

const sleep = ms => new Promise(r => setTimeout(r, ms))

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

const getKeypairFromBase58 = async (pk) => {
    return Keypair.fromSecretKey(bs58.decode(pk));
}

const disperseTokens = async (
    token,
    mainWallets,
    childWallets
) => {
    if (!token) {
      console.log("Please set your token address!!".red);
      return false;
    }

    const mint = new PublicKey(token);

    const mainWalletCount = mainWallets.length;
    const totalCount = mainWalletCount + childWallets.length;

    const childCount = Math.floor(totalCount / mainWalletCount) - 1;
    const mod = totalCount % mainWalletCount;

    let totalTokenBalance = 0;
    let tokenBalances = []    
    for (let i = 0; i < mainWalletCount; i++) {
        const keypair = Keypair.fromSecretKey(bs58.decode(mainWallets[i]))
        const tokenBalance = await getTokenBalance(keypair.publicKey, mint)
        totalTokenBalance += tokenBalance
        tokenBalances.push(tokenBalance)
    }
    
    const averAmount = Math.floor(totalTokenBalance / totalCount);

    // let disperseWalletCount = []  
    // let disperseWalletList = []    
    let signKeypairs = [];
    let instructions = [];
    let bundleTxns = []
    for (let i = 0; i < mainWalletCount; i++) {
        let disperseWallets = []   
        for (let j = i * childCount; j < (i+1)*childCount; j ++) {
            disperseWallets.push(childWallets[j])
        }

        let remainAmount = Math.floor(averAmount * (Math.random() * 10 + 90) / 100)
        if (i > mainWalletCount - mod - 1) {
            disperseWallets.push(childWallets[childWallets.length + i - mainWalletCount])

            remainAmount = Math.floor(averAmount * (Math.random() * 10 + 100) / 100)
        }

        // disperseWalletCount.push(disperseWallets.length);
        // disperseWalletList.push(disperseWallets);
        
        const disperseAmounts = getRandom(tokenBalances[i], disperseWallets.length + 1, remainAmount);

        console.log('>>', i+1, 'disperseAmounts', disperseAmounts)

        const fromKeyPair = await getKeypairFromBase58(mainWallets[i])
        const fromAccount = fromKeyPair.publicKey
        const fromTokenAccount = getAssociatedTokenAddressSync(
            mint,
            fromAccount
        );

        for (let j = 0; j < disperseWallets.length; j++) {
            // console.log('>>>>', i+1, disperseWallets)
            const toPublicKey = (await getKeypairFromBase58(disperseWallets[j])).publicKey
            const toTokenAccount = getAssociatedTokenAddressSync(
                mint,
                toPublicKey
            );
            try {
                const info = await connection.getAccountInfo(toTokenAccount);
                if (!info) {
                    instructions.push(
                        createAssociatedTokenAccountInstruction(
                            fromAccount,
                            toTokenAccount,
                            toPublicKey,
                            mint
                        )
                    );                    
                }
                
                console.log('from:', mainWallets[i], 'to:', disperseWallets[j], "transferAmounts", disperseAmounts[j]);
                instructions.push(
                    createTransferInstruction(
                        fromTokenAccount,
                        toTokenAccount,
                        fromAccount,
                        disperseAmounts[j]
                    )
                );

                if (!signKeypairs.includes(fromKeyPair))
                    signKeypairs.push(fromKeyPair)

                if (instructions.length > INSTRUCTION_PER_TX || ((i == mainWalletCount - 1) && (j == disperseWallets.length - 1))) {
                    if (bundleTxns.length == 5 - 1 || i == mainWalletCount - 1) instructions.push(await getJitoTipInstruction(DEPOSIT))
                    const versionedTransaction = new VersionedTransaction(
                        new TransactionMessage({
                            payerKey: DEPOSIT_ADDRESS,
                            recentBlockhash: (await connection.getLatestBlockhash('finalized')).blockhash,
                            instructions: instructions,
                        }).compileToV0Message()
                    )

                    console.log("versionedTransaction =>".green, versionedTransaction.serialize().length)
                    // console.log('simulation transaction =>'.blue, await connection.simulateTransaction(versionedTransaction))
                    
                    versionedTransaction.sign([...signKeypairs, DEPOSIT])
                    bundleTxns.push(versionedTransaction)
                    signKeypairs.length = 0;

                    if (bundleTxns.length == 5) {
                        await sendBundles(bundleTxns);
                        bundleTxns.length = 0;
                    }
                    instructions.length = 0;
                }
            } catch (err) {
            console.log(err);
            }
        }
    }

    if (instructions.length > 0) {
        // console.log(instructions)
        instructions.push(await getJitoTipInstruction(DEPOSIT))
        console.log(instructions)
        const versionedTransaction = new VersionedTransaction(
            new TransactionMessage({
                payerKey: DEPOSIT_ADDRESS,
                recentBlockhash: (await connection.getLatestBlockhash('finalized')).blockhash,
                instructions: instructions,
            }).compileToV0Message()
        )

        console.log('versionedTransaction =>'.blue, versionedTransaction.serialize().length)
        // console.log(bundleTxns.length)

        versionedTransaction.sign([...signKeypairs, DEPOSIT])
        // console.log('simulation transaction =>'.blue, await connection.simulateTransaction(versionedTransaction))

        bundleTxns.push(versionedTransaction)

        instructions.length = 0;
    }

    if (bundleTxns.length > 0) {        
        // console.log(bundleTxns.length)
        
        // console.log('simulation transaction =>'.blue, await connection.simulateTransaction(bundleTxns[0]))
        await sendBundles(bundleTxns);

        bundleTxns.length = 0;
    }
    
    // console.log('>>> count:', disperseWalletCount)
    // console.log('>>> list:', disperseWalletList)
}

const main = async () => {
    try {
        disperseTokens(
            '4kWa89s1jWfv1eb8cinPJxUsW8gqf38KwuZvhPSUpump',
            [
                // 'F1WRF5aaW9Pv3cUK22vBtabJ8Egz8srGQQ9dYXSkZq2WpC6jmd7erHPyNQ7BRX49NxfDrnGaYwLRfzy47QQmBYc',
                '5gBk63k911XauSWJ4K9yaJpkiRu6dbuAHpkgmbJoemqvgGiEE6n27mBhhc7bqbEjKwXGmVNAwQz7CLnZn3AyURu',
                '3JRHeFE2VfDuAxq25ASfhQgzuMxxXLn8ydSvY4pDHXmugYiAx5gynrQhFcU9rUhMDxCdeBoPzGWqvmhbczsTExTe',
                '6nHhNxDAcZ6YXBKK3BSBDRcWbVE9XvFM1bcxqCBjM58TNjjjmgNiV3ED8isVaaXeJRaFs5A7suicdv5vMPr8TrL',
                '3AARydFv27ToGe44zDdj8VQzuJVDrzt2nNzrARRM3WKE11MxnPq6JApvyy8u8fJTtBqhgbyaf8VZkRkvZDjGK5j5',
                '2gLJyx4Wc2WEfP8XRCjU6qTTayiG4yjNJCwNYjWpc4Nyueqaxxaf4sjyvE8Z6PG6SNieTVo12bULRm823kkghjNy',
                '3f2bo8JS5m184gsy1H7fMRkR7SWxp1SKGToSGjCeTQb2Y2ZDUh5B8DA1SvEWbANXGgwnHBv5iZg4bWHQ82cgcGmr',
                '5izF76xL1ekFHozPz2RAoe7A4cCtU8iDMyMUmpV3Y3uQmUdzf9Mcpi9YR4u78bpqoeVQkDiVCi2jTn6bAywXyLK5',
                '28PDt5ERSxAxRQaAdyofkAJmQiMMhcTyZx6UWp1xMwxU2yH4PHWhAaZoQG7cxwAKXNuExia4qj1Ljtgu2ySbG4He',
                '5F82DnGx5jxmTvBWakRKagfQW46tNbca7wPb11wW7nPXAMwYANYZfR7YecYK1fzPno6BRq981cNGaVJoyVyUWT7C',
                '4NSt7pq7YbDQnn6pAoTLNJkLKWMdqQTWXH4hQW8RazurqUHv4ZXjdpphNkFxksDJQtoWY8AJnzV9A86xF81QpBJh',
                '2wihfwKaVpE71WbzfBC7n7LcobukoEXTV1acikv9DFNpx9PcaEPRZVKJ1BqJ21xH3xgyVgLk45UvHq7uWdy3BtYA',
                '4neX2wi4oQfc3jPjpauYkgpyrT6mbH3zPozeyovqmd6pnhhQ8s2TKicTSRC5BzdRjW2Gur9kVArqqYzkewofGTZi',
                'gNx6mk9WNQDj5Uzm26fEJr49tXpxRPQJzfDpAGZeVTa5NakTC122XhiXuC2Ky6bp2oj62wSFTiAdEdeAgXArGqn',
                '4oQj8MSG1rdL8Rn96dSK1PmDXrutcvaCox8sGZZqgf4YfMK6qj9kYXorQV57Dgw1o2da5PLNhVXidP8PFK8RMAcy',
                'XQ7TxmifzmAU55qtU1SGoJEMtWe5nvHJdkeBv3pFTQxqjti4d2hbCzCuHrcmL2bxCHNjyVeyiJGYrk7bEFwVDKA'
            ],
            [
                '3Ys594KhmeVvnrdLWTzmzp2fw3zt59FbxkkQrLt2SCbh7zKun5qn4skbt5QJwtwQXDkwcEozx9nZAgjVEFvS8WSk',
                '5HXgTLfWBB3bkbZx5cqsVTofQYSW6QnxtcooGxz76Ng26GWVxs5JxHAnPp5jvaFEhZPN9qxGDAsPc7w1DruDbaAp',
                '55XG1kz2nxKsBUnJTV2CaEKTps5ZZKKLsY3ZAGXXVU9RrPv57feo6KFRYydLqpKMDM7EWr8qFid1wYXWRCZN53iM',
                '43Awi3FNQoJtuBYrX1bNR3xeVaHzAGrrQfnWxb5KvAbcG7t3tzKgz6fjVvZ65kjPbPMGSiEYpspGbBWA4CoaJiNJ',
                '3pt3ZtbnDaU94zMxh7AJbhCBWngiMfSbZb34iav8auEavQeojeHnRNq171tLCHfULFXH3vsPw2QzBx8D6CSeCKA3',
                '4BbP3HxYuxCnsAXweRrPuryC5d4EwUHyz78JS6xJ2gcUEpSoohXTcCPKDoMfRnnWzXPRh7ZPnPRVczXDSjFKQL1z',
                '5uMgejsJpMcA1EKNZ6fWqfovkp4PPTVSeyerm6zE9fj6ggD1HTsFdHhJy8GH7tmxLbU5Euz2oLoB8jztHfmGFsGe',
                'KPDECxWrRGNVh4NDTW2mGsahYkNpiqGbVEk8MexfVhvmgBFMkBDRAKPiXzzKSjheAyLTiyZbC2EfjqHWy1yNqUo'
            ]
        )
        
    } catch (error) {
        console.log(error)
    }
}

main()