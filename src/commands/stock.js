
const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");
const { isDealer } = require("../utils/permissions");

const {
    getUserBalance,
    editUserCash
} = require("../utils/unbelievaboat");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("stock")
        .setDescription("Manage dealer stock.")
        .addSubcommand(subcommand =>
            subcommand
                .setName("buy")
                .setDescription("Purchase stock from BLACKLINE.")
                .addIntegerOption(option =>
                    option
                        .setName("product_id")
                        .setDescription("Product ID from /product list.")
                        .setRequired(true)
                        .setMinValue(1)
                )
                .addIntegerOption(option =>
                    option
                        .setName("quantity")
                        .setDescription("Quantity to purchase.")
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(100000)
                )
        ),

    async execute(interaction) {
        if (interaction.options.getSubcommand() !== "buy") return;

        if (!isDealer(interaction.member)) {
            return interaction.reply({
                content: "Only registered dealers can purchase stock.",
                ephemeral: true
            });
        }

        const productId = interaction.options.getInteger("product_id");
        const quantity = interaction.options.getInteger("quantity");

        await interaction.deferReply({ ephemeral: true });

        try {
            const [products] = await db.execute(
                `SELECT id, name, system_price
                 FROM products
                 WHERE id = ? AND is_active = TRUE`,
                [productId]
            );

            if (products.length === 0) {
                return interaction.editReply(
                    "That product does not exist or is unavailable."
                );
            }

            const product = products[0];
            const unitPrice = Number(product.system_price);
            const totalCost = unitPrice * quantity;

            if (!Number.isSafeInteger(totalCost) || totalCost <= 0 ||
                totalCost > 2147483647) {
                return interaction.editReply(
                    "Invalid purchase total or payment limit exceeded."
                );
            }

            const [result] = await db.execute(
                `INSERT INTO stock_purchases
                    (discord_interaction_id, dealer_id, product_id,
                     quantity, unit_price, total_cost, status)
                 VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
                [
                    interaction.id,
                    interaction.user.id,
                    product.id,
                    quantity,
                    unitPrice,
                    totalCost
                ]
            );

            const purchaseId = result.insertId;

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`stock_confirm:${purchaseId}`)
                    .setLabel("Confirm Purchase")
                    .setStyle(ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId(`stock_cancel:${purchaseId}`)
                    .setLabel("Cancel")
                    .setStyle(ButtonStyle.Secondary)
            );

            await interaction.editReply({
                content:
                    `**BLACKLINE STOCK PURCHASE**\n\n` +
                    `Reference: **#${purchaseId}**\n` +
                    `Product: **${product.name}**\n` +
                    `Quantity: **${quantity.toLocaleString()}**\n` +
                    `Unit price: **${unitPrice.toLocaleString()}**\n` +
                    `Total cost: **${totalCost.toLocaleString()}**\n\n` +
                    `No money has been deducted yet.`,
                components: [row]
            });

        } catch (error) {
            console.error("Stock purchase preparation error:", error);
            await interaction.editReply(
                "Unable to prepare your purchase."
            );
        }
    },

    async handleButton(interaction) {
        const [action, purchaseIdText] = interaction.customId.split(":");
        const purchaseId = Number(purchaseIdText);

        if (!Number.isSafeInteger(purchaseId) || purchaseId <= 0) {
            return interaction.reply({
                content: "Invalid purchase reference.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        let connection;
        let paymentAttempted = false;

        try {
            connection = await db.getConnection();

            await connection.beginTransaction();

            const [rows] = await connection.execute(
                `SELECT *
                 FROM stock_purchases
                 WHERE id = ?
                 FOR UPDATE`,
                [purchaseId]
            );

            const purchase = rows[0];

            if (!purchase) {
                await connection.rollback();
                return interaction.editReply("Purchase not found.");
            }

            if (purchase.dealer_id !== interaction.user.id) {
                await connection.rollback();
                return interaction.editReply(
                    "You cannot manage another dealer's purchase."
                );
            }

            if (action === "stock_cancel") {
                if (purchase.status !== "pending") {
                    await connection.rollback();
                    return interaction.editReply(
                        "This purchase can no longer be cancelled."
                    );
                }

                const [cancelResult] = await connection.execute(
                    `UPDATE stock_purchases
                     SET status = 'failed',
                         error_message = 'Cancelled by dealer'
                     WHERE id = ? AND status = 'pending'`,
                    [purchaseId]
                );

                if (cancelResult.affectedRows !== 1) {
                    await connection.rollback();
                    return interaction.editReply(
                        "This purchase could not be cancelled. Please try again."
                    );
                }

                await connection.commit();


connection.release();
connection = null;

return interaction.editReply(
    `Purchase #${purchaseId} cancelled successfully. No payment was made.`
);
            }

            if (action !== "stock_confirm") {
                await connection.rollback();
                return interaction.editReply("Unknown purchase action.");
            }

            if (purchase.status !== "pending") {
                await connection.rollback();
                return interaction.editReply(
                    `This purchase cannot be processed. Current status: ${purchase.status}`
                );
            }

            await connection.execute(
                `UPDATE stock_purchases
                 SET status = 'processing'
                 WHERE id = ? AND status = 'pending'`,
                [purchaseId]
            );

            await connection.commit();

            
connection.release();
connection = null;


            // Recheck balance immediately before attempting payment.
            const balance = await getUserBalance(
                config.discord.guildId,
                interaction.user.id
            );

            const cash = Number(balance.cash);
            const totalCost = Number(purchase.total_cost);

            if (!Number.isSafeInteger(cash) || cash < totalCost) {
                await db.execute(
                    `UPDATE stock_purchases
                     SET status = 'failed',
                         error_message = 'Insufficient cash at confirmation'
                     WHERE id = ? AND status = 'processing'`,
                    [purchaseId]
                );

                return interaction.editReply(
                    "Insufficient cash. Your purchase was not charged."
                );
            }

            // Mark the point where the external payment request begins.
            // Record the payment attempt before contacting UnbelievaBoat.
const [attemptResult] = await db.execute(
    `UPDATE stock_purchases
     SET payment_started_at = NOW()
     WHERE id = ?
       AND status = 'processing'
       AND payment_started_at IS NULL`,
    [purchaseId]
);

if (attemptResult.affectedRows !== 1) {
    await db.execute(
        `UPDATE stock_purchases
         SET status = 'needs_review',
             error_message = 'Could not safely register payment attempt.'
         WHERE id = ? AND status = 'processing'`,
        [purchaseId]
    );

    return interaction.editReply(
        "Payment was not attempted because BLACKLINE could not safely register the purchase. Please contact a moderator."
    );
}

paymentAttempted = true;

let paymentResult;

            try {
                paymentResult = await editUserCash(
                    config.discord.guildId,
                    interaction.user.id,
                    -totalCost,
                    `BLACKLINE stock purchase #${purchaseId}`
                );
            } catch (paymentError) {
                console.error("Stock payment result uncertain:", paymentError);

                await db.execute(
                    `UPDATE stock_purchases
                     SET status = 'needs_review',
                         error_message = 'Payment request failed or returned an uncertain result. Reconcile UnbelievaBoat before taking further action.'
                     WHERE id = ? AND status = 'processing'`,
                    [purchaseId]
                );

                return interaction.editReply(
                    "The payment result could not be confirmed. This purchase has been flagged for moderator review. Do not retry it."
                );
            }

            // Payment confirmed by UnbelievaBoat.
            const [paymentSaved] = await db.execute(
                `UPDATE stock_purchases
                 SET status = 'payment_confirmed',
                     payment_response = ?
                 WHERE id = ? AND status = 'processing'`,
                [JSON.stringify(paymentResult), purchaseId]
            );

            if (paymentSaved.affectedRows !== 1) {
                throw new Error(
                    "Payment succeeded, but confirmation could not be saved."
                );
            }

            // Record inventory after payment confirmation.
            connection = await db.getConnection();
            await connection.beginTransaction();

            await connection.execute(
                `INSERT INTO dealer_inventory
                    (dealer_id, product_id, quantity)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    quantity = quantity + VALUES(quantity)`,
                [
                    purchase.dealer_id,
                    purchase.product_id,
                    purchase.quantity
                ]
            );

            const [updateResult] = await connection.execute(
                `UPDATE stock_purchases
                 SET status = 'completed'
                 WHERE id = ? AND status = 'payment_confirmed'`,
                [purchaseId]
            );

            if (updateResult.affectedRows !== 1) {
                throw new Error("Unable to finalize stock purchase.");
            }

            await connection.execute(
                `INSERT INTO audit_logs
                    (actor_id, action, target_type, target_id, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    interaction.user.id,
                    "STOCK_PURCHASE_COMPLETED",
                    "stock_purchase",
                    String(purchaseId),
                    JSON.stringify({
                        productId: purchase.product_id,
                        quantity: purchase.quantity,
                        totalCost
                    })
                ]
            );

            await connection.commit();

            await interaction.editReply(
                `**PURCHASE COMPLETED**\n\n` +
                `Purchase Reference: **#${purchaseId}**\n` +
                `Product ID: **${purchase.product_id}**\n` +
                `Quantity added: **${purchase.quantity}**\n` +
                `Amount deducted: **${totalCost.toLocaleString()}**\n\n` +
                `Your dealer inventory has been updated.`
            );

        } catch (error) {
            console.error("Stock confirmation error:", error);

            if (connection) {
                await connection.rollback().catch(() => {});
            }

            // Never automatically refund or retry an uncertain payment.
            if (paymentAttempted) {
                await db.execute(
                    `UPDATE stock_purchases
                     SET status = 'needs_review',
                         error_message = 'Payment may have succeeded, but inventory finalization failed. Manual reconciliation required.'
                     WHERE id = ? AND status IN ('processing', 'payment_confirmed')`,
                    [purchaseId]
                ).catch(console.error);

                return interaction.editReply(
                    "Payment may have succeeded, but inventory could not be finalized. This purchase has been flagged for moderator review. Do not retry it."
                ).catch(console.error);
            }

            await interaction.editReply(
                "Unable to process this purchase. No payment request was sent."
            ).catch(console.error);

        } finally {
            if (connection) connection.release();
        }
    }
};
