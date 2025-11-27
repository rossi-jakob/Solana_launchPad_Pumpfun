const { PublicKey } = require("@solana/web3.js");


exports.getSimpleLookupTableAccounts = async (connection) => {
    const firstAddressLookup = new PublicKey("Ej3wFtgk3WywPnWPD3aychk38MqTdrjtqXkzbK8FpUih")
    const lookupTableAccount = (await connection.getAddressLookupTable(firstAddressLookup));
    return [lookupTableAccount.value];
}