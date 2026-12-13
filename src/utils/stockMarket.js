
const {
    EmbedBuilder
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");

async function updateGoldBarMarketMessage(client) {
    const channelId = config.channels.stockMarket;

    if (!channelId) {
        throw new Error("Stock market channel ID is not configured.");
    }

    const [products] = await db.execute(
        `SELECT name, current_market_price
         FROM products
         WHERE id = 6 AND name = 'Gold Bar'
         LIMIT 1`
    );

    if (products.length === 0 || products[0].current_market_price === null) {
        throw new Error("Gold Bar market price is not configured.");
    }

    const price = Number(products[0].current_market_price);

    const embed = new EmbedBuilder()
        .setColor(0xD4AF37)
        .setTitle("BLACKLINE STOCK MARKET")
        .setDescription(
            "**GOLD BAR**\n\n" +
            `Current Market Price: **₱${price.toLocaleString("en-PH")}**\n\n` +
            "Price changes are controlled by BLACKLINE administration."
        )
        .setFooter({
            text: "BLACKLINE • Official Market Price"
        })
        .setTimestamp();

    const channel = await client.channels.fetch(channelId);

    if (!channel || !channel.isTextBased()) {
        throw new Error("Stock market channel could not be accessed.");
    }

    const [states] = await db.execute(
        `SELECT message_id
         FROM stock_market_state
         WHERE state_key = 'gold_bar'
         LIMIT 1`
    );

    const messageId = states[0]?.message_id;

    if (messageId) {
        try {
            const message = await channel.messages.fetch(messageId);

            await message.edit({
                embeds: [embed],
                content: null
            });

            console.log("Gold Bar stock market message updated.");
            return message;
        } catch (error) {
            if (error.code !== 10008) {
                throw error;
            }

            console.log("Previous stock market message not found. Creating a replacement.");
        }
    }

    const message = await channel.send({
        embeds: [embed]
    });

    await db.execute(
        `INSERT INTO stock_market_state
            (state_key, channel_id, message_id)
         VALUES ('gold_bar', ?, ?)
         ON DUPLICATE KEY UPDATE
            channel_id = VALUES(channel_id),
            message_id = VALUES(message_id)`,
        [channelId, message.id]
    );

    console.log("Gold Bar stock market message created and saved.");

    return message;
}

module.exports = {
    updateGoldBarMarketMessage
};
