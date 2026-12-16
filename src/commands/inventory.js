
const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle
} = require("discord.js");

const db = require("../database/connection");
const { isDealer, isCustomer } = require("../utils/permissions");
const { sellGoldBar } = require("../utils/goldBarSales");

function createGoldBarButtons(sellerType, quantity) {
    if (quantity <= 0) return [];

    const button = quantity === 1
        ? new ButtonBuilder()
            .setCustomId(`goldbar:instant:${sellerType}`)
            .setLabel("Instant Sell")
            .setStyle(ButtonStyle.Success)
        : new ButtonBuilder()
            .setCustomId(`goldbar:quantity:${sellerType}`)
            .setLabel("Choose Quantity")
            .setStyle(ButtonStyle.Success);

    return [
        new ActionRowBuilder().addComponents(button)
    ];
}

function getSellerType(interaction) {
    if (isDealer(interaction.member)) return "dealer";
    if (isCustomer(interaction.member)) return "customer";
    return null;
}

async function processGoldBarSale(interaction, sellerType, quantity) {
    const actualSellerType = getSellerType(interaction);

    if (!actualSellerType || actualSellerType !== sellerType) {
        return interaction.editReply(
            "You are not authorized to sell Gold Bars through this inventory."
        );
    }

    try {
        const result = await sellGoldBar({
            interaction,
            quantity,
            sellerType
        });

        if (result.status === "completed") {
            return interaction.editReply(
                `**GOLD BAR SALE COMPLETED**\n\n` +
                `Reference: **#${result.saleId}**\n` +
                `Quantity sold: **${result.quantity.toLocaleString()}**\n` +
                `Market price per Gold Bar: **₱${result.unitPrice.toLocaleString()}**\n` +
                `Total cash received: **₱${result.totalAmount.toLocaleString()}**\n\n` +
                `Your UnbelievaBoat cash has been credited.`
            );
        }

        if (result.status === "payment_confirmed") {
            return interaction.editReply(
                `Your payout was confirmed, but BLACKLINE could not finalize the sale record. ` +
                `Reference: **#${result.saleId}**. Please contact a moderator.`
            );
        }

        if (result.status === "needs_review") {
            return interaction.editReply(
                `**SALE FLAGGED FOR REVIEW**\n\n` +
                `Reference: **#${result.saleId}**\n` +
                `Quantity: **${result.quantity.toLocaleString()}**\n` +
                `Amount: **₱${result.totalAmount.toLocaleString()}**\n\n` +
                `The payout result could not be confirmed. Do not attempt to sell these Gold Bars again until a moderator reviews the transaction.`
            );
        }

        return interaction.editReply(
            result.message || "The Gold Bar sale could not be completed."
        );

    } catch (error) {
        console.error("Gold Bar sale command error:", error);

        return interaction.editReply(
            "The Gold Bar sale could not be completed. If payment processing had started, contact a moderator before trying again."
        );
    }
}

async function showGoldBarSellPanel(interaction) {
    const sellerType = getSellerType(interaction);

    if (!sellerType) {
        return interaction.reply({
            content: "You need the Citizen or Dealer role to sell Gold Bars.",
            ephemeral: true
        });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
        const userId = interaction.user.id;
        let totalQuantity = 0;
        let reservedQuantity = 0;
        let availableQuantity = 0;

        if (sellerType === "dealer") {
            const [rows] = await db.execute(
                `SELECT quantity, reserved_quantity
                 FROM dealer_inventory
                 WHERE dealer_id = ? AND product_id = 6
                 LIMIT 1`,
                [userId]
            );

            if (rows.length > 0) {
                totalQuantity = Number(rows[0].quantity);
                reservedQuantity = Number(rows[0].reserved_quantity);
                availableQuantity = Math.max(
                    0,
                    totalQuantity - reservedQuantity
                );
            }
        } else {
            const [rows] = await db.execute(
                `SELECT quantity
                 FROM customer_inventory
                 WHERE customer_id = ? AND product_id = 6
                 LIMIT 1`,
                [userId]
            );

            if (rows.length > 0) {
                totalQuantity = Number(rows[0].quantity);
                availableQuantity = totalQuantity;
            }
        }

        const [products] = await db.execute(
            `SELECT current_market_price
             FROM products
             WHERE id = 6 AND name = 'Gold Bar'
             LIMIT 1`
        );

        if (
            products.length === 0 ||
            products[0].current_market_price === null
        ) {
            return interaction.editReply(
                "The Gold Bar market price is currently unavailable. Please try again later."
            );
        }

        const marketPrice = Number(products[0].current_market_price);

        const embed = new EmbedBuilder()
            .setColor(0xD4AF37)
            .setTitle("GOLD BAR SELLING")
            .setDescription(
                `**Current Market Price:** ₱${marketPrice.toLocaleString("en-PH")}\n\n` +
                `**Your Gold Bar Inventory**\n` +
                `Total owned: **${totalQuantity.toLocaleString()}**\n` +
                (
                    sellerType === "dealer"
                        ? `Reserved: **${reservedQuantity.toLocaleString()}**\n`
                        : ""
                ) +
                `Available to sell: **${availableQuantity.toLocaleString()}**`
            )
            .setFooter({
                text: "BLACKLINE • Gold Bar Market"
            })
            .setTimestamp();

        if (availableQuantity === 0) {
            return interaction.editReply({
                content: "You currently have no available Gold Bars to sell.",
                embeds: [embed]
            });
        }

        return interaction.editReply({
            embeds: [embed],
            components: createGoldBarButtons(
                sellerType,
                availableQuantity
            )
        });

    } catch (error) {
        console.error("Gold Bar inventory panel error:", error);

        return interaction.editReply(
            "Unable to retrieve your Gold Bar inventory. Please try again later."
        );
    }
}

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
                        p.current_market_price,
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

                let goldBarAvailable = 0;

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

                        if (Number(item.product_id) === 6) {
                            goldBarAvailable = available;

                            return (
                                `**${item.name}** (ID: ${item.product_id})\n` +
                                `Total: ${quantity.toLocaleString()} | ` +
                                `Reserved: ${reserved.toLocaleString()} | ` +
                                `Available: ${available.toLocaleString()}\n` +
                                `Market Price: ₱${Number(item.current_market_price).toLocaleString()}`
                            );
                        }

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

                return interaction.editReply({
                    embeds: [embed],
                    components: createGoldBarButtons("dealer", goldBarAvailable)
                });
            }

            // Customers see their purchased inventory.
            if (!isCustomer(interaction.member)) {
    return interaction.editReply(
        "You are not authorized to view this inventory."
    );
}
            const [rows] = await db.execute(
                `SELECT
                    p.id AS product_id,
                    p.name,
                    p.current_market_price,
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

            let goldBarQuantity = 0;

            if (rows.length === 0) {
                embed.addFields({
                    name: "Inventory",
                    value: "You currently have no recorded purchases."
                });
            } else {
                const inventoryText = rows.map(item => {
                    const quantity = Number(item.quantity);

                    if (Number(item.product_id) === 6) {
                        goldBarQuantity = quantity;

                        return (
                            `**${item.name}** (ID: ${item.product_id})\n` +
                            `Quantity: ${quantity.toLocaleString()}\n` +
                            `Market Price: ₱${Number(item.current_market_price).toLocaleString()}`
                        );
                    }

                    return (
                        `**${item.name}** (ID: ${item.product_id})\n` +
                        `Quantity: ${quantity.toLocaleString()}`
                    );
                });

                embed.setDescription(
                    `Player: ${interaction.user.username}\n\n` +
                    inventoryText.join("\n\n")
                );
            }

            return interaction.editReply({
                embeds: [embed],
                components: isCustomer(interaction.member)
                    ? createGoldBarButtons("customer", goldBarQuantity)
                    : []
            });

        } catch (error) {
            console.error("Inventory command error:", error);

            return interaction.editReply(
                "Unable to retrieve your inventory. Please try again later."
            );
        }
    },

    async handleButton(interaction) {
        const [, action, sellerType] = interaction.customId.split(":");

        if (action === "market") {
            return showGoldBarSellPanel(interaction);
        }

        if (!["dealer", "customer"].includes(sellerType)) {
            return interaction.reply({
                content: "Invalid Gold Bar sale action.",
                ephemeral: true
            });
        }

        if (action === "quantity") {
            const actualSellerType = getSellerType(interaction);

            if (!actualSellerType || actualSellerType !== sellerType) {
                return interaction.reply({
                    content: "You are not authorized to sell Gold Bars through this inventory.",
                    ephemeral: true
                });
            }

            const modal = new ModalBuilder()
                .setCustomId(`goldbar:modal:${sellerType}`)
                .setTitle("Sell Gold Bars");

            const quantityInput = new TextInputBuilder()
                .setCustomId("quantity")
                .setLabel("Quantity to sell")
                .setPlaceholder("Enter the quantity")
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMinLength(1)
                .setMaxLength(6);

            modal.addComponents(
                new ActionRowBuilder().addComponents(quantityInput)
            );

            return interaction.showModal(modal);
        }

        if (action === "instant") {
            await interaction.deferReply({ ephemeral: true });

            return processGoldBarSale(interaction, sellerType, 1);
        }

        return interaction.reply({
            content: "Unknown Gold Bar sale action.",
            ephemeral: true
        });
    },

    async handleModalSubmit(interaction) {
        const [, , sellerType] = interaction.customId.split(":");

        if (!["dealer", "customer"].includes(sellerType)) {
            return interaction.reply({
                content: "Invalid Gold Bar sale request.",
                ephemeral: true
            });
        }

        const quantityText = interaction.fields.getTextInputValue("quantity").trim();

        if (!/^\d+$/.test(quantityText)) {
            return interaction.reply({
                content: "Please enter a valid whole number.",
                ephemeral: true
            });
        }

        const quantity = Number(quantityText);

        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
            return interaction.reply({
                content: "Quantity must be between 1 and 100,000.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        return processGoldBarSale(interaction, sellerType, quantity);
    }
};
