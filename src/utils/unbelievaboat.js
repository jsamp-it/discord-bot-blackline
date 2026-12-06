
const axios = require("axios");
const config = require("../config");

const unbelievaboat = axios.create({
    baseURL: "https://unbelievaboat.com/api/v1",
    headers: {
        Authorization: config.unbelievaboat.apiToken,
        "Content-Type": "application/json"
    },
    timeout: 10000
});

// Retrieve a player's UnbelievaBoat balance
async function getUserBalance(guildId, userId) {
    try {
        const response = await unbelievaboat.get(
            `/guilds/${guildId}/users/${userId}`
        );

        return response.data;
    } catch (error) {
        console.error(
            "UnbelievaBoat balance error:",
            error.response?.data || error.message
        );

        error.isUnbelievaBoatError = true;
        throw error;
    }
}

// Add or deduct a player's cash
async function editUserCash(guildId, userId, amount, reason) {
    if (
        !Number.isSafeInteger(amount) ||
        amount < -2147483648 ||
        amount > 2147483647
    ) {
        throw new Error("Invalid cash adjustment amount.");
    }

    try {
        const response = await unbelievaboat.patch(
            `/guilds/${guildId}/users/${userId}`,
            {
                cash: amount,
                reason: reason
            }
        );

        return response.data;
    } catch (error) {
        console.error(
            "UnbelievaBoat payment error:",
            error.response?.data || error.message
        );

        error.isUnbelievaBoatError = true;
        throw error;
    }
}

module.exports = {
    getUserBalance,
    editUserCash
};
