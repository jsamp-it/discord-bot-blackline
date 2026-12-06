
const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const db = require("../database/connection");
const { isDealer } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("inventory")
        .setDescription("View your BLACKLINE inventory."),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        try {
            const userId = interaction.user.id;

            // Dealers see their dealer stock.
            if (isDealer(interaction.member)) {
                const [rows] = await db.execute(
                    `SELECT
                        p.id AS product_id,
                        p.name,
                        di.quantity,
                        di.reserved_quantity
                     FROM dealer_inventory di
                     JOIN products p ON p.id = di.product_id
                     WHERE di.dealer_id = ?
                     ORDER BY p.name ASC`,
                    [userId]
                );

                const embed = new EmbedBuilder()
                    .setColor(0x2B2D31)
                    .setTitle("BLACKLINE — Dealer Inventory")
                    .setDescription(`Dealer: ${interaction.user.username}`);

                if (rows.length === 0) {
                    embed.addFields({
                        name: "Inventory",
                        value: "You currently have no dealer stock."
                    });
                } else {
                    let totalStock = 0;
                    let totalReserved = 0;

                    const inventoryText = rows.map(item => {
                        const quantity = Number(item.quantity);
                        const reserved = Number(item.reserved_quantity);
                        const available = quantity - reserved;

                        totalStock += quantity;
                        totalReserved += reserved;

                        return (
                            `**${item.name}** (ID: ${item.product_id})\n` +
                            `Total: ${quantity.toLocaleString()} | ` +
                            `Reserved: ${reserved.toLocaleString()} | ` +
                            `Available: ${available.toLocaleString()}`
                        );
                    });

                    embed.setDescription(
                        `Dealer: ${interaction.user.username}\n\n` +
                        inventoryText.join("\n\n")
                    );

                    embed.addFields(
                        {
                            name: "Total Stock",
                            value: totalStock.toLocaleString(),
                            inline: true
                        },
                        {
                            name: "Reserved",
                            value: totalReserved.toLocaleString(),
                            inline: true
                        },
                        {
                            name: "Available",
                            value: (totalStock - totalReserved).toLocaleString(),
                            inline: true
                        }
                    );
                }

                return interaction.editReply({ embeds: [embed] });
            }

            // Customers see their purchased inventory.
            const [rows] = await db.execute(
                `SELECT
                    p.id AS product_id,
                    p.name,
                    ci.quantity
                 FROM customer_inventory ci
                 JOIN products p ON p.id = ci.product_id
                 WHERE ci.customer_id = ?
                 ORDER BY p.name ASC`,
                [userId]
            );

            const embed = new EmbedBuilder()
                .setColor(0x2B2D31)
                .setTitle("BLACKLINE — My Inventory")
                .setDescription(`Player: ${interaction.user.username}`);

            if (rows.length === 0) {
                embed.addFields({
                    name: "Inventory",
                    value: "You currently have no recorded purchases."
                });
            } else {
                const inventoryText = rows.map(item =>
                    `**${item.name}** (ID: ${item.product_id})\n` +
                    `Quantity: ${Number(item.quantity).toLocaleString()}`
                );

                embed.setDescription(
                    `Player: ${interaction.user.username}\n\n` +
                    inventoryText.join("\n\n")
                );
            }

            return interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error("Inventory command error:", error);

            return interaction.editReply(
                "Unable to retrieve your inventory. Please try again later."
            );
        }
    }
};
