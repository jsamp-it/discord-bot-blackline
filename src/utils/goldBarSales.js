
const db = require("../database/connection");
const config = require("../config");
const { editUserCash } = require("./unbelievaboat");

const {
    recordGoldBarMarketEvent
} = require("./goldBarMarketEngine");

const GOLD_BAR_PRODUCT_ID = 6;
const MAX_PAYMENT_AMOUNT = 2147483647;

async function restoreUnattemptedSale(saleId) {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const [rows] = await connection.execute(
            `SELECT *
             FROM gold_bar_sales
             WHERE id = ?
             FOR UPDATE`,
            [saleId]
        );

        const sale = rows[0];

        if (!sale) {
            throw new Error(`Gold Bar sale #${saleId} not found.`);
        }

        if (sale.status !== "processing" ||
            sale.payment_started_at !== null ||
            sale.inventory_restored_at !== null) {
            await connection.rollback();
            return false;
        }

        if (sale.seller_type === "dealer") {
            await connection.execute(
                `INSERT INTO dealer_inventory
                    (dealer_id, product_id, quantity)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    quantity = quantity + VALUES(quantity)`,
                [sale.customer_id, sale.product_id, sale.quantity]
            );
        } else {
            await connection.execute(
                `INSERT INTO customer_inventory
                    (customer_id, product_id, quantity)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    quantity = quantity + VALUES(quantity)`,
                [sale.customer_id, sale.product_id, sale.quantity]
            );
        }

            const [restoreResult] = await connection.execute(
            `UPDATE gold_bar_sales
             SET status = 'failed',
                 inventory_restored_at = NOW(),
                 error_message = 'Payment was not attempted. Inventory restored.'
             WHERE id = ?
               AND status = 'processing'
               AND payment_started_at IS NULL
               AND inventory_restored_at IS NULL`,
            [saleId]
        );

        if (restoreResult.affectedRows !== 1) {
            throw new Error(
                `Could not confirm inventory restoration for Gold Bar sale #${saleId}.`
            );
        }

        await connection.commit();
        return true;

    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}

async function sellGoldBar({ interaction, quantity, sellerType }) {
    if (!["dealer", "customer"].includes(sellerType)) {
        throw new Error("Invalid seller type.");
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
        throw new Error("Invalid Gold Bar quantity.");
    }

    let connection;
    let saleId;
    let paymentAttempted = false;

    try {
        // Lock and validate the product and seller inventory.
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [products] = await connection.execute(
            `SELECT id, name, current_market_price
             FROM products
             WHERE id = ?
               AND is_active = TRUE
             FOR UPDATE`,
            [GOLD_BAR_PRODUCT_ID]
        );

        if (products.length === 0) {
            throw new Error("Gold Bar is currently unavailable.");
        }

        const product = products[0];
        const unitPrice = Number(product.current_market_price);

        if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
            throw new Error("Gold Bar market price is invalid.");
        }

        const totalAmount = unitPrice * quantity;

        if (!Number.isSafeInteger(totalAmount) ||
            totalAmount <= 0 ||
            totalAmount > MAX_PAYMENT_AMOUNT) {
            throw new Error("Sale total exceeds the UnbelievaBoat payment limit.");
        }

        let inventoryRows;

        if (sellerType === "dealer") {
            [inventoryRows] = await connection.execute(
                `SELECT quantity, reserved_quantity
                 FROM dealer_inventory
                 WHERE dealer_id = ?
                   AND product_id = ?
                 FOR UPDATE`,
                [interaction.user.id, GOLD_BAR_PRODUCT_ID]
            );
        } else {
            [inventoryRows] = await connection.execute(
                `SELECT quantity
                 FROM customer_inventory
                 WHERE customer_id = ?
                   AND product_id = ?
                 FOR UPDATE`,
                [interaction.user.id, GOLD_BAR_PRODUCT_ID]
            );
        }

        if (inventoryRows.length === 0) {
            throw new Error("You do not own any Gold Bars to sell.");
        }

        const inventory = inventoryRows[0];
        const ownedQuantity = Number(inventory.quantity);
        const reservedQuantity = sellerType === "dealer"
            ? Number(inventory.reserved_quantity)
            : 0;

        const availableQuantity = ownedQuantity - reservedQuantity;

        if (quantity > availableQuantity) {
            throw new Error(
                `You only have ${availableQuantity.toLocaleString()} Gold Bar(s) available to sell.`
            );
        }

        // Deduct only unreserved dealer inventory.
        if (sellerType === "dealer") {
            const [deduction] = await connection.execute(
                `UPDATE dealer_inventory
                 SET quantity = quantity - ?
                 WHERE dealer_id = ?
                   AND product_id = ?
                   AND quantity - reserved_quantity >= ?`,
                [
                    quantity,
                    interaction.user.id,
                    GOLD_BAR_PRODUCT_ID,
                    quantity
                ]
            );

            if (deduction.affectedRows !== 1) {
                throw new Error("Dealer inventory changed. Please try again.");
            }
        } else {
            const [deduction] = await connection.execute(
                `UPDATE customer_inventory
                 SET quantity = quantity - ?
                 WHERE customer_id = ?
                   AND product_id = ?
                   AND quantity >= ?`,
                [
                    quantity,
                    interaction.user.id,
                    GOLD_BAR_PRODUCT_ID,
                    quantity
                ]
            );

            if (deduction.affectedRows !== 1) {
                throw new Error("Customer inventory changed. Please try again.");
            }
        }

        // Record the sale in the same transaction as the deduction.
        const [saleResult] = await connection.execute(
            `INSERT INTO gold_bar_sales
                (discord_interaction_id, customer_id, seller_type,
                 product_id, quantity, unit_price, total_amount, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'processing')`,
            [
                interaction.id,
                interaction.user.id,
                sellerType,
                GOLD_BAR_PRODUCT_ID,
                quantity,
                unitPrice,
                totalAmount
            ]
        );

        saleId = saleResult.insertId;

        await connection.commit();
        connection.release();
        connection = null;

        // Record the payment attempt BEFORE calling UnbelievaBoat.
        const [attemptResult] = await db.execute(
            `UPDATE gold_bar_sales
             SET payment_started_at = NOW()
             WHERE id = ?
               AND status = 'processing'
               AND payment_started_at IS NULL`,
            [saleId]
        );

            if (attemptResult.affectedRows !== 1) {
            const restored = await restoreUnattemptedSale(saleId);

            if (!restored) {
                throw new Error(
                    `Gold Bar sale #${saleId}: inventory restoration could not be confirmed.`
                );
            }

            return {
                status: "failed",
                message: "Payment was not attempted. Your inventory has been restored."
            };
        }
            paymentAttempted = true;


        let paymentResult;

        try {
            paymentResult = await editUserCash(
                config.discord.guildId,
                interaction.user.id,
                totalAmount,
                `BLACKLINE Gold Bar sale #${saleId}`
            );
        } catch (paymentError) {
            console.error("Gold Bar payout result uncertain:", paymentError);

            await db.execute(
                `UPDATE gold_bar_sales
                 SET status = 'needs_review',
                     error_message = 'Payout request returned an uncertain result. Manual UnbelievaBoat reconciliation required.'
                 WHERE id = ?
                   AND status = 'processing'`,
                [saleId]
            );

            return {
                status: "needs_review",
                saleId,
                quantity,
                unitPrice,
                totalAmount
            };
        }

        // Save the confirmed external payment response.
        const [paymentSaved] = await db.execute(
            `UPDATE gold_bar_sales
             SET status = 'payment_confirmed',
                 payment_response = ?
             WHERE id = ?
               AND status = 'processing'`,
            [JSON.stringify(paymentResult), saleId]
        );

        if (paymentSaved.affectedRows !== 1) {
            throw new Error(
                "Payout succeeded, but its confirmation could not be saved."
            );
        }

                // Finalize the confirmed payout and record market activity atomically.
        const completionConnection = await db.getConnection();

        let completed = false;

        try {
            await completionConnection.beginTransaction();

            const [completionResult] = await completionConnection.execute(
                `UPDATE gold_bar_sales
                 SET status = 'completed'
                 WHERE id = ?
                   AND status = 'payment_confirmed'`,
                [saleId]
            );

            if (completionResult.affectedRows === 1) {
                const [[sale]] = await completionConnection.execute(
                    `SELECT product_id, quantity, unit_price, created_at
                     FROM gold_bar_sales
                     WHERE id = ?`,
                    [saleId]
                );

                if (Number(sale.product_id) === GOLD_BAR_PRODUCT_ID) {
                    await recordGoldBarMarketEvent(completionConnection, {
                        sourceType: "sale",
                        sourceId: saleId,
                        marketSide: "sell",
                        quantity: Number(sale.quantity),
                        unitPrice: Number(sale.unit_price),
                        sourceCreatedAt: sale.created_at
                    });
                }

                completed = true;
            }

            await completionConnection.commit();
        } catch (error) {
            await completionConnection.rollback().catch(() => {});
            throw error;
        } finally {
            completionConnection.release();
        }

        return {
    status: completed
        ? "completed"
        : "payment_confirmed",
    saleId,
    quantity,
    unitPrice,
    totalAmount
};


    } catch (error) {
        if (connection) {
            await connection.rollback().catch(() => {});
        }

                // Payment was already registered as attempted.
        if (saleId && paymentAttempted) {
            await db.execute(
                `UPDATE gold_bar_sales
                 SET status = 'needs_review',
                     error_message = 'An error occurred after the payout attempt was registered. Manual reconciliation required.'
                 WHERE id = ?
                   AND status = 'processing'`,
                [saleId]
            ).catch(console.error);

            console.error("Gold Bar sale requires manual review:", error);
            throw error;
        }

        // Payment was never attempted. Restore inventory safely.
        if (saleId) {
            try {
                await restoreUnattemptedSale(saleId);
            } catch (restoreError) {
                console.error(
                    "Gold Bar inventory restoration failed:",
                    restoreError
                );
            }
        }

        throw error;

    } finally {
        if (connection) connection.release();
    }
}



async function recoverGoldBarSales() {
    console.log("Recovering Gold Bar sales...");

    // Recover confirmed payouts without retrying the external payment.
    const [confirmedSales] = await db.execute(
        `SELECT id, product_id, quantity, unit_price, created_at
         FROM gold_bar_sales
         WHERE status = 'payment_confirmed'
         ORDER BY id ASC`
    );

    let recoveredCount = 0;

    for (const sale of confirmedSales) {
        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            const [completionResult] = await connection.execute(
                `UPDATE gold_bar_sales
                 SET status = 'completed'
                 WHERE id = ?
                   AND status = 'payment_confirmed'`,
                [sale.id]
            );

            if (completionResult.affectedRows === 1) {
                if (Number(sale.product_id) === GOLD_BAR_PRODUCT_ID) {
                    await recordGoldBarMarketEvent(connection, {
                        sourceType: "sale",
                        sourceId: sale.id,
                        marketSide: "sell",
                        quantity: Number(sale.quantity),
                        unitPrice: Number(sale.unit_price),
                        sourceCreatedAt: sale.created_at
                    });
                }

                recoveredCount++;
            }

            await connection.commit();
        } catch (error) {
            await connection.rollback().catch(() => {});

            console.error(
                `Gold Bar sale #${sale.id} recovery failed:`,
                error
            );
        } finally {
            connection.release();
        }
    }

    // Any recorded payment attempt is uncertain after a restart.
    // Never retry it or automatically restore its inventory.
    const [uncertain] = await db.execute(
        `UPDATE gold_bar_sales
         SET status = 'needs_review',
             error_message = 'BLACKLINE restarted during or after a payout attempt. Manual reconciliation required.'
         WHERE status = 'processing'
           AND payment_started_at IS NOT NULL`
    );

    // No payment attempt was recorded: safe to restore inventory.
    const [unattemptedSales] = await db.execute(
        `SELECT id
         FROM gold_bar_sales
         WHERE status = 'processing'
           AND payment_started_at IS NULL
           AND inventory_restored_at IS NULL`
    );

    for (const sale of unattemptedSales) {
        try {
            await restoreUnattemptedSale(sale.id);
        } catch (error) {
            console.error(
                `Gold Bar sale #${sale.id} recovery failed:`,
                error
            );
        }
    }

    console.log(
        `Gold Bar sales recovery completed: ${recoveredCount} confirmed sale(s), ` +
        `${uncertain.affectedRows} uncertain sale(s), ` +
        `${unattemptedSales.length} unattempted sale(s).`
    );
}

module.exports = {
    sellGoldBar,
    recoverGoldBarSales
};
