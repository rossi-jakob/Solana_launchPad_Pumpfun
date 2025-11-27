const axios = require("axios");
const bs58 = require("bs58");
const {
    bundle: { Bundle },
} = require("jito-ts");
const dotenv = require("dotenv");
dotenv.config();
const JITO_TIMEOUT = 150000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

exports.sendBundles = async (transactions) => {
    try {
        if (transactions.length === 0)
            return;

        // console.log("Sending bundles...");

        const rawTransactions = transactions.map(tx => bs58.encode(tx.serialize()));
        // console.log(rawTransactions)
        
        const { data } = await axios.post(`https://${process.env.JITO_MAINNET_URL}/api/v1/bundles`,
            {
                jsonrpc: "2.0",
                id: 1,
                method: "sendBundle",
                params: [
                    rawTransactions
                ],
            },
            {
                headers: {
                    "Content-Type": "application/json",
                }
            }
        );
        const uuid = data.result

        console.log("Checking bundle's status...", uuid);
        const sentTime = Date.now();
        while (Date.now() - sentTime < JITO_TIMEOUT) {
            try {
                const { data } = await axios.post(`https://${process.env.JITO_MAINNET_URL}/api/v1/bundles`,
                    {
                        jsonrpc: "2.0",
                        id: 1,
                        method: "getBundleStatuses",
                        params: [
                            [uuid]
                        ],
                    },
                    {
                        headers: {
                            "Content-Type": "application/json",
                        }
                    }
                );

                if (data) {
                    const bundleStatuses = data.result.value;
                    // console.log("Bundle Statuses:", bundleStatuses);
                    let success = true;

                    const matched = bundleStatuses.find(bStatus => bStatus && bStatus.bundle_id === uuid);
                    if (!matched || matched.confirmation_status !== "finalized") {
                        success = false;
                    }
                    if (success) {
                        // console.log('Bundle', uuid, 'Success')
                        return true;
                    }
                }
            }
            catch (err) {
                console.log("JITO ERROR:", err);
            }

            await sleep(1000);
        }
    }
    catch (err) {
        console.log("Send Bundle Error",err);
    }
    return false;
}

exports.getTipAccounts = async () => {
    try {
        const { data } = await axios.post(`https://${process.env.JITO_MAINNET_URL}/api/v1/bundles`,
            {
                jsonrpc: "2.0",
                id: 1,
                method: "getTipAccounts",
                params: [],
            },
            {
                headers: {
                    "Content-Type": "application/json",
                },
            }
        );
        return data.result;
    }
    catch (err) {
        console.log(err);
    }
    return [];
}