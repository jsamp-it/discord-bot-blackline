const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const axios = require("axios");

const db = require("../database/connection");
const config = require("../config");

async function generateGoldBarChart() {
    const [candles] = await db.execute(
        `SELECT
            DATE_FORMAT(
                candle_start,
                '%Y-%m-%dT%H:%i:%sZ'
            ) AS candle_time,
            open_price,
            high_price,
            low_price,
            close_price
         FROM gold_bar_market_candles
         WHERE candle_start >= UTC_TIMESTAMP() - INTERVAL 24 HOUR
         ORDER BY candle_start ASC
         LIMIT 48`
    );

    if (candles.length === 0) {
        return null;
    }

    const chartData = candles.map(candle => ({
        x: Date.parse(candle.candle_time),
        o: Number(candle.open_price),
        h: Number(candle.high_price),
        l: Number(candle.low_price),
        c: Number(candle.close_price)
    }));

    const chartConfig = {
        type: "candlestick",
        data: {
            datasets: [{
                label: "Gold Bar",
                data: chartData,
                color: {
                    up: "#16a34a",
                    down: "#dc2626",
                    unchanged: "#9ca3af"
                },
                borderColor: {
                    up: "#16a34a",
                    down: "#dc2626",
                    unchanged: "#9ca3af"
                }
            }]
        },
        options: {
            responsive: false,
            plugins: {
                legend: {
                    display: false
                },
                title: {
                    display: true,
                    text: "GOLD BAR - 24 HOUR PRICE HISTORY",
                    color: "#f5f5f5",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                }
            },
            scales: {
                x: {
                    type: "time",
                    time: {
                        unit: "hour",
                        displayFormats: {
                            hour: "HH:mm"
                        }
                    },
                    ticks: {
                        color: "#d1d5db"
                    },
                    grid: {
                        color: "#374151"
                    }
                },
                y: {
                    ticks: {
                        color: "#d1d5db",
                    },
                    grid: {
                        color: "#374151"
                    }
                }
            }
        }
    };

    const response = await axios.post(
        "https://quickchart.io/chart",
        {
            chart: chartConfig,
            width: 1000,
            height: 500,
            devicePixelRatio: 1,
            format: "png",
            version: "4"
        },
        {
            responseType: "arraybuffer",
            timeout: 20000,
            headers: {
                "Content-Type": "application/json"
            }
        }
    );

    return Buffer.from(response.data);
}

async function updateGoldBarMarketMessage(client){

    function createGoldBarMarketButton() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("goldbar:market")
            .setLabel("Check Inventory & Sell")
            .setStyle(ButtonStyle.Success)
    );
}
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

    if (
        products.length === 0 ||
        products[0].current_market_price === null
    ) {
        throw new Error("Gold Bar market price is not configured.");
    }

    const price = Number(products[0].current_market_price);

    const chartBuffer = await generateGoldBarChart();

    const embed = new EmbedBuilder()
        .setColor(0xD4AF37)
        .setTitle("BLACKLINE STOCK MARKET")
        .setDescription(
            "**GOLD BAR**\n\n" +
            `Current Market Price: **₱${price.toLocaleString("en-PH")}**\n\n` +
            (
                chartBuffer
                    ? "Showing the last 24 hours of market activity."
                    : "Market chart history is building. Check back after the first market update."
            )
        )
        .setFooter({
            text: "BLACKLINE • Official Market Price"
        })
        .setTimestamp();

    if (chartBuffer) {
        embed.setImage("attachment://gold-bar-market.png");
    }

    const files = chartBuffer
        ? [{
            attachment: chartBuffer,
            name: "gold-bar-market.png"
        }]
        : [];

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
                content: null,
                files,
                attachments: [],
                components: [createGoldBarMarketButton()]
            });

            console.log("Gold Bar stock market message updated.");

            return message;
        } catch (error) {
            if (error.code !== 10008) {
                throw error;
            }

            console.log(
                "Previous stock market message not found. Creating a replacement."
            );
        }
    }

    const message = await channel.send({
        embeds: [embed],
        files,
        components: [createGoldBarMarketButton()]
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
    updateGoldBarMarketMessage,
    generateGoldBarChart
};
