
require("dotenv").config();

const requiredVariables = [
    "DISCORD_TOKEN",
    "CLIENT_ID",
    "GUILD_ID",
    "MODERATOR_ROLE_ID",
        "OWNER_USER_ID",
"DEALER_ROLE_ID",
"CUSTOMER_ROLE_ID",
"DEALER_CHANNEL_ID",
    "MARKET_CHANNEL_ID",
    "STOCK_MARKET_CHANNEL_ID",
    "REVIEWS_CHANNEL_ID",
    "LOGS_CHANNEL_ID",
    "TICKETS_CATEGORY_ID",
    "UNBELIEVABOAT_API_TOKEN"
];

const missingVariables = requiredVariables.filter(
    variable => !process.env[variable]
);

if (missingVariables.length > 0) {
    throw new Error(
        `Missing environment variables: ${missingVariables.join(", ")}`
    );
}

const config = {
    discord: {
        token: process.env.DISCORD_TOKEN,
        clientId: process.env.CLIENT_ID,
        guildId: process.env.GUILD_ID
    },

        owner: {
        userId: process.env.OWNER_USER_ID
    },

    roles: {
        moderator: process.env.MODERATOR_ROLE_ID,
        dealer: process.env.DEALER_ROLE_ID,
        customer: process.env.CUSTOMER_ROLE_ID
    },

    channels: {
        dealers: process.env.DEALER_CHANNEL_ID,
        market: process.env.MARKET_CHANNEL_ID,
        stockMarket: process.env.STOCK_MARKET_CHANNEL_ID,
        reviews: process.env.REVIEWS_CHANNEL_ID,
        logs: process.env.LOGS_CHANNEL_ID,
        ticketsCategory: process.env.TICKETS_CATEGORY_ID
    },

    unbelievaboat: {
        apiToken: process.env.UNBELIEVABOAT_API_TOKEN
    }
};

module.exports = config;
