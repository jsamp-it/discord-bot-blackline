
const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");
const { isModerator } = require("../utils/permissions");
const {
    log,
    notifyExistingLog,
    notifyTransactionResult
} = require("../utils/logger");
const {
    getUserBalance,
    editUserCash
} = require("../utils/unbelievaboat");

const {
    recordGoldBarMarketEvent
} = require("../utils/goldBarMarketEngine");

function serializePaymentResponse(response) {
    return JSON.stringify(response ?? {});
}



async function markTransactionNeedsReview(
    ticketId,
    message,
    actorId,
    transactionId
) {
    const [result] = await db.execute(
        `UPDATE transactions
         SET status = 'needs_review',
             error_message = ?
         WHERE ticket_id = ?
           AND status = 'processing'`,
        [String(message).slice(0, 2000), ticketId]
    );

    if (result.affectedRows === 1) {
        log({
            actorId,
            action: "PURCHASE_NEEDS_REVIEW",
            targetType: "purchase_ticket",
            targetId: ticketId,
            details: {
                transactionId,
                reason: String(message).slice(0, 900)
            },
            notify: true
        }).catch(error => {
            console.error(
                "[LOGGER] Needs-review logging failed:",
                error
            );
        });
    }
}




async function approvePurchase(interaction, ticketId) {
    let connection;
    let ticket;
    let transactionId;
    let totalAmount;
    let auditLogId;

    // Stage 1: Initialize and lock the purchase.
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [tickets] = await connection.execute(
            `SELECT *
             FROM purchase_tickets
             WHERE id = ?
             FOR UPDATE`,
            [ticketId]
        );

        if (tickets.length === 0) {
            await connection.rollback();
            return interaction.editReply("Purchase ticket not found.");
        }

        ticket = tickets[0];

        const [productRows] = await connection.execute(
    `SELECT name FROM products WHERE id = ?`,
    [ticket.product_id]
);

ticket.product_name = productRows[0]?.name ?? `Product #${ticket.product_id}`;

        if (ticket.status !== "awaiting_review") {
            await connection.rollback();
            return interaction.editReply(
                `This ticket cannot be approved. Current status: ${ticket.status}`
            );
        }

        if (ticket.buyer_id === ticket.dealer_id) {
            await connection.rollback();
            return interaction.editReply(
                "Buyer and dealer cannot be the same account."
            );
        }

                totalAmount = Number(ticket.total_price);

        const unitPrice = Number(ticket.unit_price);
        const quantity = Number(ticket.quantity);

        if (
            !Number.isSafeInteger(totalAmount) ||
            totalAmount <= 0 ||
            totalAmount > 2147483647 ||
            !Number.isSafeInteger(unitPrice) ||
            unitPrice <= 0 ||
            !Number.isSafeInteger(quantity) ||
            quantity <= 0 ||
            unitPrice * quantity !== totalAmount
        ) {
            await connection.rollback();
            return interaction.editReply(
                "Invalid purchase details. The unit price, quantity, and total do not match. Approval has been stopped."
            );
        }

        const [existing] = await connection.execute(
            `SELECT *
             FROM transactions
             WHERE ticket_id = ?
             FOR UPDATE`,
            [ticketId]
        );

        if (existing.length > 0) {
            const previous = existing[0];

            const canRetry =
                previous.status === "pending_review" &&
                previous.buyer_payment_started_at === null &&
                previous.dealer_payment_started_at === null &&
                previous.buyer_payment_response === null &&
                previous.dealer_payment_response === null;

            if (!canRetry) {
                await connection.rollback();
                return interaction.editReply(
                    `This transaction cannot be started again. Current transaction status: ${previous.status}.`
                );
            }

            if (
                previous.buyer_id !== ticket.buyer_id ||
                previous.dealer_id !== ticket.dealer_id ||
                Number(previous.total_amount) !== totalAmount
            ) {
                await connection.rollback();
                return interaction.editReply(
                    "Transaction details do not match the purchase ticket. Manual review is required."
                );
            }

            transactionId = previous.id;

            await connection.execute(
                `UPDATE transactions
                 SET status = 'processing',
                     moderator_id = ?,
                     error_message = NULL
                 WHERE id = ?
                   AND status = 'pending_review'`,
                [interaction.user.id, transactionId]
            );

        } else {
            const [result] = await connection.execute(
                `INSERT INTO transactions
                    (
                        ticket_id,
                        buyer_id,
                        dealer_id,
                        moderator_id,
                        total_amount,
                        status
                    )
                 VALUES (?, ?, ?, ?, ?, 'processing')`,
                [
                    ticket.id,
                    ticket.buyer_id,
                    ticket.dealer_id,
                    interaction.user.id,
                    totalAmount
                ]
            );

            transactionId = result.insertId;
        }

        await connection.commit();

    } catch (error) {
        console.error("Approval initialization error:", error);

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        return interaction.editReply(
            "Unable to initialize approval. No payment was attempted."
        );

    } finally {
        if (connection) {
            connection.release();
            connection = null;
        }
    }

    // Stage 2: Check buyer cash.
    let balance;

    try {
        balance = await getUserBalance(
            interaction.guildId,
            ticket.buyer_id
        );

    } catch (error) {
        console.error("Buyer balance check failed:", error);

        await db.execute(
            `UPDATE transactions
             SET status = 'pending_review',
                 error_message = ?
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_started_at IS NULL`,
            [
                "Unable to retrieve buyer balance. No payment was attempted.",
                transactionId
            ]
        ).catch(console.error);

        return interaction.editReply(
            "Unable to check the buyer's UnbelievaBoat cash. No payment was attempted. The review can be retried."
        );
    }

    const buyerCash = Number(balance?.cash);

    if (!Number.isSafeInteger(buyerCash) || buyerCash < 0) {
    await db.execute(
        `UPDATE transactions
         SET status = 'pending_review',
             error_message = ?
         WHERE id = ?
           AND status = 'processing'
           AND buyer_payment_started_at IS NULL`,
        [
            "Invalid buyer balance returned by UnbelievaBoat. No payment was attempted.",
            transactionId
        ]
    );

    return interaction.editReply(
        "UnbelievaBoat returned an invalid buyer balance. No payment was attempted. Manual review is required."
    );
}

    if (buyerCash < totalAmount) {
        await db.execute(
            `UPDATE transactions
             SET status = 'pending_review',
                 error_message = ?
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_started_at IS NULL`,
            [
                `Insufficient buyer cash. Required: ${totalAmount}; available: ${buyerCash}.`,
                transactionId
            ]
        );

        return interaction.editReply(
            `Insufficient UnbelievaBoat cash.\nRequired: **${totalAmount.toLocaleString()}**\nAvailable: **${buyerCash.toLocaleString()}**\n\nNo payment was made. The buyer can add cash before a moderator retries approval.`
        );
    }

    // Stage 3: Record buyer payment attempt BEFORE calling the API.
    try {
        const [started] = await db.execute(
            `UPDATE transactions
             SET buyer_payment_started_at = NOW()
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_started_at IS NULL`,
            [transactionId]
        );

        if (started.affectedRows !== 1) {
            return interaction.editReply(
                "Buyer payment could not be safely initialized. No payment was attempted."
            );
        }

    } catch (error) {
        console.error("Buyer payment initialization failed:", error);

        return interaction.editReply(
            "Unable to record the buyer payment attempt. No payment was attempted."
        );
    }

    // Stage 4: Deduct buyer cash.
    try {
        const buyerResponse = await editUserCash(
            interaction.guildId,
            ticket.buyer_id,
            -totalAmount,
            `BLACKLINE purchase #${ticketId} - buyer payment`
        );

               const [buyerSaved] = await db.execute(
            `UPDATE transactions
             SET buyer_payment_response = ?
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_response IS NULL`,
            [
                serializePaymentResponse(buyerResponse),
                transactionId
            ]
        );

        if (buyerSaved.affectedRows !== 1) {
            throw new Error(
                "Buyer payment succeeded, but its response could not be saved."
            );
        }

    } catch (error) {
        console.error("Buyer payment outcome uncertain:", error);

        await markTransactionNeedsReview(
            ticketId,
            `Buyer payment outcome uncertain: ${error.message}`,
            interaction.user.id,
            transactionId
        ).catch(console.error);

        return interaction.editReply(
            "The buyer payment could not be confirmed. This transaction is now marked NEEDS REVIEW. Do not retry or manually deduct cash until the UnbelievaBoat balance and transaction history have been checked."
        );
    }

    // Stage 5: Record dealer payment attempt BEFORE calling the API.
    try {
        const [started] = await db.execute(
            `UPDATE transactions
             SET dealer_payment_started_at = NOW()
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_response IS NOT NULL
               AND dealer_payment_started_at IS NULL`,
            [transactionId]
        );

        if (started.affectedRows !== 1) {
            throw new Error(
                "Could not safely initialize the dealer payment."
            );
        }

    } catch (error) {
        console.error("Dealer payment initialization failed:", error);

        await markTransactionNeedsReview(
            ticketId,
            `Buyer was charged, but dealer payment could not be initialized: ${error.message}`,
            interaction.user.id,
            transactionId
        ).catch(console.error);

        return interaction.editReply(
            "The buyer payment was recorded, but dealer payment could not be initialized. This transaction is NEEDS REVIEW. Do not retry."
        );
    }

    // Stage 6: Credit dealer cash.
    try {
        const dealerResponse = await editUserCash(
            interaction.guildId,
            ticket.dealer_id,
            totalAmount,
            `BLACKLINE purchase #${ticketId} - dealer payment`
        );

                const [dealerSaved] = await db.execute(
            `UPDATE transactions
             SET dealer_payment_response = ?
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_response IS NOT NULL
               AND dealer_payment_response IS NULL`,
            [
                serializePaymentResponse(dealerResponse),
                transactionId
            ]
        );

        if (dealerSaved.affectedRows !== 1) {
            throw new Error(
                "Dealer payment succeeded, but its response could not be saved."
            );
        }

    } catch (error) {
        console.error("Dealer payment outcome uncertain:", error);

        await markTransactionNeedsReview(
            ticketId,
            `Buyer payment was recorded, but dealer payment outcome is uncertain: ${error.message}`,
            interaction.user.id,
            transactionId
        ).catch(console.error);

        return interaction.editReply(
            "The buyer was charged, but the dealer payment could not be confirmed. This transaction is NEEDS REVIEW. Do not retry or issue a manual refund until both balances and transaction histories have been checked."
        );
    }

    // Stage 7: Finalize inventory and transaction in MySQL.
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [lockedTickets] = await connection.execute(
            `SELECT *
             FROM purchase_tickets
             WHERE id = ?
             FOR UPDATE`,
            [ticketId]
        );

        const [lockedTransactions] = await connection.execute(
            `SELECT *
             FROM transactions
             WHERE id = ?
             FOR UPDATE`,
            [transactionId]
        );

        if (
            lockedTickets.length === 0 ||
            lockedTransactions.length === 0
        ) {
            throw new Error("Ticket or transaction record is missing.");
        }

        const finalTicket = lockedTickets[0];
        const finalTransaction = lockedTransactions[0];

        if (
            finalTicket.status !== "awaiting_review" ||
            finalTransaction.status !== "processing" ||
            !finalTransaction.buyer_payment_response ||
            !finalTransaction.dealer_payment_response
        ) {
            throw new Error(
                "Payment records or ticket status are inconsistent."
            );
        }

        // Lock dealer inventory.
        const [inventoryRows] = await connection.execute(
            `SELECT *
             FROM dealer_inventory
             WHERE dealer_id = ?
               AND product_id = ?
             FOR UPDATE`,
            [ticket.dealer_id, ticket.product_id]
        );

        if (inventoryRows.length === 0) {
            throw new Error("Dealer inventory record not found.");
        }

        const inventory = inventoryRows[0];

        // Lock marketplace listing.
        const [listingRows] = await connection.execute(
            `SELECT *
             FROM market_listings
             WHERE id = ?
             FOR UPDATE`,
            [ticket.listing_id]
        );

        if (listingRows.length === 0) {
            throw new Error("Marketplace listing not found.");
        }

        const listing = listingRows[0];
        const quantity = Number(finalTicket.quantity);
        const unitPrice = Number(finalTicket.unit_price);

        if (
            listing.status !== "active" ||
            listing.dealer_id !== ticket.dealer_id ||
            Number(listing.product_id) !== Number(ticket.product_id) ||
            Number(listing.reserved_quantity) < quantity ||
            Number(listing.sold_quantity) + quantity >
                Number(listing.total_quantity)
        ) {
            throw new Error("Marketplace listing reservation is inconsistent.");
        }

        // Verify total active listing commitments against dealer stock.
        const [commitmentRows] = await connection.execute(
            `SELECT COALESCE(
                SUM(total_quantity - sold_quantity),
                0
             ) AS committed_quantity
             FROM market_listings
             WHERE dealer_id = ?
               AND product_id = ?
               AND status = 'active'`,
            [ticket.dealer_id, ticket.product_id]
        );

        const dealerStock = Number(inventory.quantity);
        const reservedStock = Number(inventory.reserved_quantity);
        const committedStock = Number(
            commitmentRows[0].committed_quantity
        );

        if (
    dealerStock < committedStock ||
    reservedStock < quantity ||
    dealerStock < quantity
) {
            throw new Error(
                "Dealer physical inventory does not cover its active listing commitments."
            );
        }

        const [stockUpdate] = await connection.execute(
    `UPDATE dealer_inventory
     SET quantity = quantity - ?,
         reserved_quantity = reserved_quantity - ?
     WHERE dealer_id = ?
       AND product_id = ?
       AND quantity >= ?
       AND reserved_quantity >= ?`,
    [
        quantity,
        quantity,
        ticket.dealer_id,
        ticket.product_id,
        quantity,
        quantity
    ]
);

        if (stockUpdate.affectedRows !== 1) {
            throw new Error("Unable to deduct dealer inventory.");
        }

        // Release listing reservation and record the sale.
        const newReserved =
            Number(listing.reserved_quantity) - quantity;

        const newSold =
            Number(listing.sold_quantity) + quantity;

        const newListingStatus =
            newSold >= Number(listing.total_quantity) &&
            newReserved === 0
                ? "sold_out"
                : "active";

        const [listingUpdate] = await connection.execute(
            `UPDATE market_listings
             SET reserved_quantity = ?,
                 sold_quantity = ?,
                 status = ?
             WHERE id = ?
               AND status = 'active'
               AND reserved_quantity >= ?
               AND sold_quantity + ? <= total_quantity`,
            [
                newReserved,
                newSold,
                newListingStatus,
                ticket.listing_id,
                quantity,
                quantity
            ]
        );

        if (listingUpdate.affectedRows !== 1) {
            throw new Error("Unable to finalize marketplace listing.");
        }

        // Transfer product to buyer inventory.
        await connection.execute(
            `INSERT INTO customer_inventory
                (customer_id, product_id, quantity)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE
                quantity = quantity + VALUES(quantity)`,
            [
                ticket.buyer_id,
                ticket.product_id,
                quantity
            ]
        );

        // Approve ticket.
        const [ticketUpdate] = await connection.execute(
            `UPDATE purchase_tickets
             SET status = 'approved'
             WHERE id = ?
               AND status = 'awaiting_review'`,
            [ticketId]
        );

        if (ticketUpdate.affectedRows !== 1) {
            throw new Error("Unable to approve purchase ticket.");
        }

        // Approve transaction.
        const [transactionUpdate] = await connection.execute(
            `UPDATE transactions
             SET status = 'approved',
                 moderator_id = ?,
                 reviewed_at = NOW(),
                 error_message = NULL
             WHERE id = ?
               AND status = 'processing'
               AND buyer_payment_response IS NOT NULL
               AND dealer_payment_response IS NOT NULL`,
            [interaction.user.id, transactionId]
        );

        if (transactionUpdate.affectedRows !== 1) {
            throw new Error("Unable to approve transaction record.");
        }

        // Audit log.
        const [auditResult] = await connection.execute(
            `INSERT INTO audit_logs
                (actor_id, action, target_type, target_id, details)
             VALUES (?, ?, ?, ?, ?)`,
            [
                interaction.user.id,
                "PURCHASE_APPROVED",
                "purchase_ticket",
                String(ticketId),
                JSON.stringify({
                    buyerId: ticket.buyer_id,
                    dealerId: ticket.dealer_id,
                    productId: ticket.product_id,
                    quantity,
                    totalAmount
                })
            ]
        );

                auditLogId = auditResult.insertId;

        // Record completed Gold Bar marketplace purchase.
        if (Number(ticket.product_id) === 6) {
            await recordGoldBarMarketEvent(connection, {
                sourceType: "purchase",
                sourceId: transactionId,
                marketSide: "buy",
                quantity,
                unitPrice,
                sourceCreatedAt: ticket.created_at
            });
        }

        await connection.commit();

    } catch (error) {
        console.error("Purchase finalization error:", error);

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        await markTransactionNeedsReview(
            ticketId,
            `Both payment calls were completed, but inventory finalization failed: ${error.message}`,
            interaction.user.id,
            transactionId
        ).catch(console.error);


await notifyTransactionResult({
    status: "NEEDS_REVIEW",
    ticketId,
    transactionId,
    buyerId: ticket.buyer_id,
    dealerId: ticket.dealer_id,
    productName: ticket.product_name ?? `Product #${ticket.product_id}`,
    quantity: Number(ticket.quantity),
    totalAmount,
    moderatorId: interaction.user.id,
    paymentStatus: "Both payment calls completed",
    note: `Inventory finalization failed: ${error.message}. Do not retry payments. Use /review recover after verifying the saved payment records.`
});


        return interaction.editReply(
            "Both payment calls were completed, but inventory finalization failed. This transaction is NEEDS REVIEW. Do not retry either payment."
        );

    } finally {
        if (connection) {
            connection.release();
            connection = null;
        }
    }

    await notifyExistingLog({
        logId: auditLogId,
        actorId: interaction.user.id,
        action: "PURCHASE_APPROVED",
        targetType: "purchase_ticket",
        targetId: ticketId,
        details: {
            buyerId: ticket.buyer_id,
            dealerId: ticket.dealer_id,
            productId: ticket.product_id,
            quantity: Number(ticket.quantity),
            totalAmount
        }
    });

        await notifyTransactionResult({
        status: "APPROVED",
        ticketId,
        transactionId,
        buyerId: ticket.buyer_id,
        dealerId: ticket.dealer_id,
        productName: ticket.product_name ?? `Product #${ticket.product_id}`,
        quantity: Number(ticket.quantity),
        totalAmount,
        moderatorId: interaction.user.id,
        paymentStatus: "Buyer charged and dealer credited"
    });

    // Stage 8: Close the ticket and disable the review buttons.
    try {
        if (interaction.message) {
            await interaction.message.edit({ components: [] });
        }
    } catch (error) {
        console.error("Unable to disable review buttons:", error);
    }

    let ticketClosed = false;
    let buyerLocked = false;
    let dealerLocked = false;
    let channelRenamed = false;

    try {
        const ticketChannel = await interaction.guild.channels.fetch(
            ticket.discord_channel_id
        );

        if (ticketChannel) {
            // Notify both parties before locking the channel.
            try {
                await ticketChannel.send(
                    "This BLACKLINE purchase has been approved and completed. This ticket is now closed."
                );
            } catch (error) {
                console.error("Approval ticket notification failed:", error);
            }

            // Lock the buyer independently.
            try {
                await ticketChannel.permissionOverwrites.edit(
                    ticket.buyer_id,
                    { SendMessages: false }
                );
                buyerLocked = true;
            } catch (error) {
                console.error("Unable to lock buyer in approved ticket:", error);
            }

            // Lock the dealer independently.
            try {
                await ticketChannel.permissionOverwrites.edit(
                    ticket.dealer_id,
                    { SendMessages: false }
                );
                dealerLocked = true;
            } catch (error) {
                console.error("Unable to lock dealer in approved ticket:", error);
            }

            // Rename the channel independently.
            try {
                if (!ticketChannel.name.startsWith("closed-")) {
                    await ticketChannel.setName(
                        `closed-${ticketChannel.name}`.slice(0, 100)
                    );
                }

                channelRenamed = true;
            } catch (error) {
                console.error("Unable to rename approved ticket:", error);
            }

            ticketClosed = buyerLocked && dealerLocked && channelRenamed;
        }
    } catch (error) {
        console.error("Unable to fetch approved ticket channel:", error);
    }



    return interaction.editReply(
    `Purchase ticket #${ticketId} was successfully approved.\n\n` +
    `Buyer charged: **${totalAmount.toLocaleString()}**\n` +
    `Dealer credited: **${totalAmount.toLocaleString()}**\n` +
    `Inventory transferred: **${ticket.quantity} unit(s)**\n` +
    `Ticket closed: **${ticketClosed ? "Yes" : "No"}**\n\n` +
    "Transaction completed and recorded in BLACKLINE."
);
}

async function recoverPurchase(interaction, ticketId) {
    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // Lock the ticket.
        const [tickets] = await connection.execute(
            `SELECT *
             FROM purchase_tickets
             WHERE id = ?
             FOR UPDATE`,
            [ticketId]
        );

        if (tickets.length !== 1) {
            throw new Error("Purchase ticket not found.");
        }

        const ticket = tickets[0];

        const [productRows] = await connection.execute(
    `SELECT name FROM products WHERE id = ?`,
    [ticket.product_id]
);

ticket.product_name = productRows[0]?.name ?? `Product #${ticket.product_id}`;

        if (ticket.status !== "awaiting_review") {
            throw new Error(
                `Ticket cannot be recovered. Current status: ${ticket.status}`
            );
        }

        // Lock the transaction.
        const [transactions] = await connection.execute(
            `SELECT *
             FROM transactions
             WHERE ticket_id = ?
             FOR UPDATE`,
            [ticketId]
        );

        if (transactions.length !== 1) {
            throw new Error("Transaction record not found.");
        }

        const transaction = transactions[0];

        if (
            transaction.status !== "needs_review" ||
            !transaction.buyer_payment_started_at ||
            !transaction.dealer_payment_started_at ||
            !transaction.buyer_payment_response ||
            !transaction.dealer_payment_response
        ) {
            throw new Error(
                "Transaction does not have both recorded payment responses. Recovery stopped."
            );
        }

        const buyerPayment =
    typeof transaction.buyer_payment_response === "string"
        ? JSON.parse(transaction.buyer_payment_response)
        : transaction.buyer_payment_response;

const dealerPayment =
    typeof transaction.dealer_payment_response === "string"
        ? JSON.parse(transaction.dealer_payment_response)
        : transaction.dealer_payment_response;

if (
    buyerPayment?.found !== true ||
    String(buyerPayment?.user_id) !== String(ticket.buyer_id) ||
    !Number.isSafeInteger(Number(buyerPayment?.cash)) ||
    Number(buyerPayment.cash) < 0 ||
    dealerPayment?.found !== true ||
    String(dealerPayment?.user_id) !== String(ticket.dealer_id) ||
    !Number.isSafeInteger(Number(dealerPayment?.cash)) ||
    Number(dealerPayment.cash) < 0
) {
    throw new Error(
        "Saved payment responses do not match the expected buyer and dealer."
    );
}

        if (
            transaction.buyer_id !== ticket.buyer_id ||
            transaction.dealer_id !== ticket.dealer_id ||
            Number(transaction.total_amount) !== Number(ticket.total_price)
        ) {
            throw new Error("Transaction and ticket details do not match.");
        }

        const quantity = Number(ticket.quantity);
        const totalAmount = Number(ticket.total_price);
        const unitPrice = Number(ticket.unit_price);

        if (
            !Number.isSafeInteger(quantity) ||
            quantity <= 0 ||
            !Number.isSafeInteger(totalAmount) ||
            totalAmount <= 0 ||
            !Number.isSafeInteger(unitPrice) ||
            unitPrice <= 0 ||
            unitPrice * quantity !== totalAmount
        ) {
            throw new Error("Invalid purchase quantities or amounts.");
        }

        // Lock dealer inventory.
        const [inventoryRows] = await connection.execute(
            `SELECT *
             FROM dealer_inventory
             WHERE dealer_id = ?
               AND product_id = ?
             FOR UPDATE`,
            [ticket.dealer_id, ticket.product_id]
        );

        if (inventoryRows.length !== 1) {
            throw new Error("Dealer inventory record not found.");
        }

        const inventory = inventoryRows[0];

        // Lock listing.
        const [listingRows] = await connection.execute(
            `SELECT *
             FROM market_listings
             WHERE id = ?
             FOR UPDATE`,
            [ticket.listing_id]
        );

        if (listingRows.length !== 1) {
            throw new Error("Marketplace listing not found.");
        }

        const listing = listingRows[0];

        if (
            listing.status !== "active" ||
            listing.dealer_id !== ticket.dealer_id ||
            Number(listing.product_id) !== Number(ticket.product_id) ||
            Number(listing.reserved_quantity) < quantity ||
            Number(listing.sold_quantity) + quantity >
                Number(listing.total_quantity)
        ) {
            throw new Error("Marketplace listing reservation is inconsistent.");
        }

        // Verify physical stock and reservation.
        const [commitmentRows] = await connection.execute(
            `SELECT COALESCE(
                SUM(total_quantity - sold_quantity),
                0
             ) AS committed_quantity
             FROM market_listings
             WHERE dealer_id = ?
               AND product_id = ?
               AND status = 'active'`,
            [ticket.dealer_id, ticket.product_id]
        );

        if (
            Number(inventory.quantity) <
                Number(commitmentRows[0].committed_quantity) ||
            Number(inventory.quantity) < quantity ||
            Number(inventory.reserved_quantity) < quantity
        ) {
            throw new Error("Dealer inventory or reservation is insufficient.");
        }

        // Deduct physical stock and release its reservation.
        const [stockUpdate] = await connection.execute(
            `UPDATE dealer_inventory
             SET quantity = quantity - ?,
                 reserved_quantity = reserved_quantity - ?
             WHERE dealer_id = ?
               AND product_id = ?
               AND quantity >= ?
               AND reserved_quantity >= ?`,
            [
                quantity,
                quantity,
                ticket.dealer_id,
                ticket.product_id,
                quantity,
                quantity
            ]
        );

        if (stockUpdate.affectedRows !== 1) {
            throw new Error("Unable to finalize dealer inventory.");
        }

        // Record the sale and release the listing reservation.
        const newReserved =
            Number(listing.reserved_quantity) - quantity;
        const newSold =
            Number(listing.sold_quantity) + quantity;

        const newStatus =
            newSold >= Number(listing.total_quantity) &&
            newReserved === 0
                ? "sold_out"
                : "active";

        const [listingUpdate] = await connection.execute(
            `UPDATE market_listings
             SET reserved_quantity = ?,
                 sold_quantity = ?,
                 status = ?
             WHERE id = ?
               AND status = 'active'
               AND reserved_quantity >= ?
               AND sold_quantity + ? <= total_quantity`,
            [
                newReserved,
                newSold,
                newStatus,
                ticket.listing_id,
                quantity,
                quantity
            ]
        );

        if (listingUpdate.affectedRows !== 1) {
            throw new Error("Unable to finalize marketplace listing.");
        }

        // Transfer units to buyer inventory.
        await connection.execute(
            `INSERT INTO customer_inventory
                (customer_id, product_id, quantity)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE
                quantity = quantity + VALUES(quantity)`,
            [ticket.buyer_id, ticket.product_id, quantity]
        );

        // Approve ticket.
        const [ticketUpdate] = await connection.execute(
            `UPDATE purchase_tickets
             SET status = 'approved'
             WHERE id = ?
               AND status = 'awaiting_review'`,
            [ticketId]
        );

        if (ticketUpdate.affectedRows !== 1) {
            throw new Error("Unable to approve purchase ticket.");
        }

        // Approve transaction. No payment API calls are made here.
        const [transactionUpdate] = await connection.execute(
            `UPDATE transactions
             SET status = 'approved',
                 moderator_id = ?,
                 reviewed_at = NOW(),
                 error_message = NULL
             WHERE id = ?
               AND status = 'needs_review'
               AND buyer_payment_response IS NOT NULL
               AND dealer_payment_response IS NOT NULL`,
            [interaction.user.id, transaction.id]
        );

        if (transactionUpdate.affectedRows !== 1) {
            throw new Error("Unable to approve transaction record.");
        }

        // Audit recovery.
        const [auditResult] = await connection.execute(
            `INSERT INTO audit_logs
                (actor_id, action, target_type, target_id, details)
             VALUES (?, ?, ?, ?, ?)`,
            [
                interaction.user.id,
                "PURCHASE_RECOVERED",
                "purchase_ticket",
                String(ticketId),
                JSON.stringify({
                    transactionId: transaction.id,
                    buyerId: ticket.buyer_id,
                    dealerId: ticket.dealer_id,
                    productId: ticket.product_id,
                    quantity,
                    totalAmount,
                    paymentApiCallsMade: false
                })
            ]
        );

                const auditLogId = auditResult.insertId;

        // Record recovered Gold Bar marketplace purchase.
        if (Number(ticket.product_id) === 6) {
            await recordGoldBarMarketEvent(connection, {
                sourceType: "purchase",
                sourceId: transaction.id,
                marketSide: "buy",
                quantity,
                unitPrice,
                sourceCreatedAt: ticket.created_at
            });
        }

        await connection.commit();

        await notifyExistingLog({
            logId: auditLogId,
            actorId: interaction.user.id,
            action: "PURCHASE_RECOVERED",
            targetType: "purchase_ticket",
            targetId: ticketId,
            details: {
                transactionId: transaction.id,
                buyerId: ticket.buyer_id,
                dealerId: ticket.dealer_id,
                productId: ticket.product_id,
                quantity,
                totalAmount,
                paymentApiCallsMade: false
            }
        });


        await notifyTransactionResult({
            status: "RECOVERED",
            ticketId,
            transactionId: transaction.id,
            buyerId: ticket.buyer_id,
            dealerId: ticket.dealer_id,
            productName: ticket.product_name,
            quantity,
            totalAmount,
            moderatorId: interaction.user.id,
            paymentStatus: "Previously completed payments verified",
            note: "Inventory transferred through recovery. No additional UnbelievaBoat payments were made."
        });


        let ticketClosed = false;
        let buyerLocked = false;
        let dealerLocked = false;
        let channelRenamed = false;

        let ticketChannel = null;

        // Fetch the ticket channel and notify participants.
        try {
            ticketChannel = await interaction.guild.channels.fetch(
                ticket.discord_channel_id
            );

            if (!ticketChannel) {
                throw new Error("Ticket channel not found.");
            }

            await ticketChannel.send(
                "This BLACKLINE purchase has been successfully recovered. " +
                "Inventory has been transferred and the existing payments were verified. " +
                "No additional payments were made. This ticket is now closed."
            );
        } catch (error) {
            console.error("Recovery ticket notification error:", error);
        }

        if (ticketChannel) {
            // Lock the buyer independently.
            try {
                await ticketChannel.permissionOverwrites.edit(
                    ticket.buyer_id,
                    { SendMessages: false }
                );
                buyerLocked = true;
            } catch (error) {
                console.error("Unable to lock recovery ticket buyer:", error);
            }

            // Lock the dealer independently.
            try {
                await ticketChannel.permissionOverwrites.edit(
                    ticket.dealer_id,
                    { SendMessages: false }
                );
                dealerLocked = true;
            } catch (error) {
                console.error("Unable to lock recovery ticket dealer:", error);
            }

            // Rename independently.
            try {
                if (!ticketChannel.name.startsWith("closed-")) {
                    await ticketChannel.setName(
                        `closed-${ticketChannel.name}`.slice(0, 100)
                    );
                }
                channelRenamed = true;
            } catch (error) {
                console.error("Unable to rename recovered ticket:", error);
            }
        }

        ticketClosed = buyerLocked && dealerLocked && channelRenamed;



        return interaction.editReply(
    `Purchase ticket #${ticketId} was recovered successfully.\n\n` +
    `Inventory transferred: **${quantity} unit(s)**\n` +
    `Existing payment records verified: **Yes**\n` +
    `Additional UnbelievaBoat payments: **None**\n` +
    `Ticket closed: **${ticketClosed ? "Yes" : "No"}**`
);

    } catch (error) {
        console.error("Purchase recovery error:", error);

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        return interaction.editReply(
            `Recovery failed. No new UnbelievaBoat payment was attempted. Database changes were rolled back.\nReason: ${error.message}`
        );

    } finally {
        if (connection) {
            connection.release();
        }
    }
}


module.exports = {
    data: new SlashCommandBuilder()
        .setName("review")
        .setDescription("Manage purchase transaction reviews.")
        .addSubcommand(subcommand =>
    subcommand
        .setName("recover")
        .setDescription("Recover a purchase with completed payments.")
        .addIntegerOption(option =>
            option
                .setName("ticket_id")
                .setDescription("The BLACKLINE ticket ID.")
                .setRequired(true)
        )
),

    async execute(interaction) {
        if (!isModerator(interaction.member)) {
            return interaction.reply({
                content: "Only BLACKLINE moderators can use this command.",
                ephemeral: true
            });
        }

        const ticketId = interaction.options.getInteger("ticket_id");
        if (interaction.options.getSubcommand() === "recover") {
    await interaction.deferReply({ ephemeral: true });
    return recoverPurchase(interaction, ticketId);
}

        await interaction.deferReply({ ephemeral: true });

        try {
            const [rows] = await db.execute(
                `SELECT
                    t.id AS ticket_id,
                    t.buyer_id,
                    t.dealer_id,
                    t.product_id,
                    t.quantity,
                    t.total_price,
                    t.status AS ticket_status,
                    p.name AS product_name,
                    e.attachment_url,
                    e.submitted_at
                 FROM purchase_tickets t
                 INNER JOIN products p
                    ON p.id = t.product_id
                 LEFT JOIN transaction_evidence e
                    ON e.ticket_id = t.id
                 WHERE t.id = ?
                 ORDER BY e.submitted_at DESC
                 LIMIT 1`,
                [ticketId]
            );

            if (rows.length === 0) {
                return interaction.editReply({
                    content: "Purchase ticket not found."
                });
            }

            const ticket = rows[0];

            if (ticket.ticket_status !== "awaiting_review") {
                return interaction.editReply({
                    content: `This ticket is not awaiting review. Current status: **${ticket.ticket_status}**`
                });
            }

            if (!ticket.attachment_url) {
                return interaction.editReply({
                    content: "This ticket has no submitted screenshot evidence."
                });
            }

            const embed = new EmbedBuilder()
                .setColor(0xF1C40F)
                .setTitle(`BLACKLINE — Purchase Review #${ticket.ticket_id}`)
                .addFields(
                    { name: "Buyer", value: `<@${ticket.buyer_id}>`, inline: true },
                    { name: "Dealer", value: `<@${ticket.dealer_id}>`, inline: true },
                    { name: "Product", value: ticket.product_name, inline: true },
                    { name: "Quantity", value: String(ticket.quantity), inline: true },
                    { name: "Total", value: Number(ticket.total_price).toLocaleString(), inline: true },
                    { name: "Status", value: ticket.ticket_status, inline: true }
                )
                .setImage(ticket.attachment_url)
                .setTimestamp();

            const buttons = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId(`review_approve:${ticket.ticket_id}`)
                        .setLabel("Approve")
                        .setStyle(ButtonStyle.Success),
                    new ButtonBuilder()
                        .setCustomId(`review_reject:${ticket.ticket_id}`)
                        .setLabel("Reject")
                        .setStyle(ButtonStyle.Danger)
                );

            return interaction.editReply({
                content: "Review the screenshot and purchase details below.",
                embeds: [embed],
                components: [buttons]
            });

        } catch (error) {
            console.error("Review command error:", error);

            return interaction.editReply({
                content: "Unable to retrieve the purchase review."
            });
        
        }
    },

    async handleButton(interaction) {
        const [action, ticketIdText] = interaction.customId.split(":");
        const ticketId = Number(ticketIdText);

        if (!isModerator(interaction.member)) {
            return interaction.reply({
                content: "Only BLACKLINE moderators can review purchases.",
                ephemeral: true
            });
        }

        if (
            !Number.isSafeInteger(ticketId) ||
            ticketId <= 0
        ) {
            return interaction.reply({
                content: "Invalid ticket reference.",
                ephemeral: true
            });
        }

        if (action === "review_approve") {
    await interaction.deferReply({ ephemeral: true });

    return approvePurchase(interaction, ticketId);
}

        if (action !== "review_reject") {
            return interaction.reply({
                content: "Unknown review action.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        let connection;
        let ticket;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Lock the purchase ticket.
            const [tickets] = await connection.execute(
                `SELECT *
                 FROM purchase_tickets
                 WHERE id = ?
                 FOR UPDATE`,
                [ticketId]
            );

            if (tickets.length !== 1) {
                throw new Error("Purchase ticket not found.");
            }

            ticket = tickets[0];

            const [productRows] = await connection.execute(
    `SELECT name FROM products WHERE id = ?`,
    [ticket.product_id]
);

ticket.product_name = productRows[0]?.name ?? `Product #${ticket.product_id}`;

            if (ticket.status !== "awaiting_review") {
                throw new Error(
                    `This ticket cannot be rejected. Current status: ${ticket.status}`
                );
            }

            const quantity = Number(ticket.quantity);

            if (!Number.isSafeInteger(quantity) || quantity <= 0) {
                throw new Error("Invalid purchase quantity.");
            }

            // Lock the marketplace listing.
            const [listings] = await connection.execute(
                `SELECT *
                 FROM market_listings
                 WHERE id = ?
                 FOR UPDATE`,
                [ticket.listing_id]
            );

            if (listings.length !== 1) {
                throw new Error("Associated marketplace listing not found.");
            }

            const listing = listings[0];

            if (
                listing.dealer_id !== ticket.dealer_id ||
                Number(listing.product_id) !== Number(ticket.product_id) ||
                Number(listing.reserved_quantity) < quantity
            ) {
                throw new Error("Listing reservation is inconsistent.");
            }

            // Lock the dealer inventory.
            const [inventoryRows] = await connection.execute(
                `SELECT *
                 FROM dealer_inventory
                 WHERE dealer_id = ?
                   AND product_id = ?
                 FOR UPDATE`,
                [ticket.dealer_id, ticket.product_id]
            );

            if (inventoryRows.length !== 1) {
                throw new Error("Dealer inventory record not found.");
            }

            const inventory = inventoryRows[0];

            if (Number(inventory.reserved_quantity) < quantity) {
                throw new Error("Dealer inventory reservation is inconsistent.");
            }

            // Lock the transaction record.
            const [transactions] = await connection.execute(
                `SELECT *
                 FROM transactions
                 WHERE ticket_id = ?
                 FOR UPDATE`,
                [ticketId]
            );

            if (transactions.length === 0) {
                // No payment transaction was started.
                await connection.execute(
                    `INSERT INTO transactions
                        (
                            ticket_id,
                            buyer_id,
                            dealer_id,
                            moderator_id,
                            total_amount,
                            status,
                            reviewed_at
                        )
                     VALUES (?, ?, ?, ?, ?, 'rejected', NOW())`,
                    [
                        ticket.id,
                        ticket.buyer_id,
                        ticket.dealer_id,
                        interaction.user.id,
                        ticket.total_price
                    ]
                );
            } else {
                const transaction = transactions[0];

                // Only reject transactions with no payment activity.
                if (
                    transaction.status !== "pending_review" ||
                    transaction.buyer_payment_started_at !== null ||
                    transaction.dealer_payment_started_at !== null ||
                    transaction.buyer_payment_response !== null ||
                    transaction.dealer_payment_response !== null
                ) {
                    throw new Error(
                        "Transaction has payment activity or cannot be safely rejected. Manual review is required."
                    );
                }

                const [transactionUpdate] = await connection.execute(
                    `UPDATE transactions
                     SET status = 'rejected',
                         moderator_id = ?,
                         reviewed_at = NOW()
                     WHERE id = ?
                       AND status = 'pending_review'
                       AND buyer_payment_started_at IS NULL
                       AND dealer_payment_started_at IS NULL
                       AND buyer_payment_response IS NULL
                       AND dealer_payment_response IS NULL`,
                    [interaction.user.id, transaction.id]
                );

                if (transactionUpdate.affectedRows !== 1) {
                    throw new Error("Unable to safely reject the transaction.");
                }
            }

            // Release dealer inventory reservation.
            const [inventoryRelease] = await connection.execute(
                `UPDATE dealer_inventory
                 SET reserved_quantity = reserved_quantity - ?
                 WHERE dealer_id = ?
                   AND product_id = ?
                   AND reserved_quantity >= ?`,
                [
                    quantity,
                    ticket.dealer_id,
                    ticket.product_id,
                    quantity
                ]
            );

            if (inventoryRelease.affectedRows !== 1) {
                throw new Error("Failed to release dealer inventory reservation.");
            }

            // Release marketplace listing reservation.
            const [listingRelease] = await connection.execute(
                `UPDATE market_listings
                 SET reserved_quantity = reserved_quantity - ?
                 WHERE id = ?
                   AND reserved_quantity >= ?`,
                [
                    quantity,
                    ticket.listing_id,
                    quantity
                ]
            );

            if (listingRelease.affectedRows !== 1) {
                throw new Error("Failed to release listing reservation.");
            }

            // Mark ticket as rejected.
            const [ticketUpdate] = await connection.execute(
                `UPDATE purchase_tickets
                 SET status = 'rejected'
                 WHERE id = ?
                   AND status = 'awaiting_review'`,
                [ticketId]
            );

            if (ticketUpdate.affectedRows !== 1) {
                throw new Error("Unable to update purchase ticket.");
            }

            // Record rejection in audit logs.
            const [auditResult] = await connection.execute(
                `INSERT INTO audit_logs
                    (actor_id, action, target_type, target_id, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    interaction.user.id,
                    "PURCHASE_REJECTED",
                    "purchase_ticket",
                    String(ticketId),
                    JSON.stringify({
                        buyerId: ticket.buyer_id,
                        dealerId: ticket.dealer_id,
                        productId: ticket.product_id,
                        quantity,
                        totalAmount: ticket.total_price,
                        dealerReservationReleased: quantity,
                        listingReservationReleased: quantity,
                        paymentApiCallsMade: false
                    })
                ]
            );

            const auditLogId = auditResult.insertId;

            await connection.commit();

            await notifyExistingLog({
                logId: auditLogId,
                actorId: interaction.user.id,
                action: "PURCHASE_REJECTED",
                targetType: "purchase_ticket",
                targetId: ticketId,
                details: {
                    buyerId: ticket.buyer_id,
                    dealerId: ticket.dealer_id,
                    productId: ticket.product_id,
                    quantity,
                    totalAmount: ticket.total_price,
                    dealerReservationReleased: quantity,
                    listingReservationReleased: quantity,
                    paymentApiCallsMade: false
                }
            });


            await notifyTransactionResult({
                status: "REJECTED",
                ticketId,
                buyerId: ticket.buyer_id,
                dealerId: ticket.dealer_id,
                productName: ticket.product_name,
                quantity,
                totalAmount: ticket.total_price,
                moderatorId: interaction.user.id,
                paymentStatus: "No payments made",
                note: "Dealer and marketplace listing reservations were released."
            });


        } catch (error) {
            console.error("Purchase rejection error:", error);

            if (connection) {
                await connection.rollback().catch(() => {});
            }

            return interaction.editReply(
                `Unable to reject this purchase. Database changes were rolled back.\nReason: ${error.message}`
            );

        } finally {
            if (connection) {
                connection.release();
                connection = null;
            }
        }

        // Disable the moderator review buttons.
        try {
            if (interaction.message) {
                await interaction.message.edit({
                    components: []
                });
            }
        } catch (error) {
            console.error("Unable to disable rejection buttons:", error);
        }

        // Notify the buyer and dealer, then close their ticket.
        let notificationSent = false;
        let ticketClosed = false;
        let buyerLocked = false;
        let dealerLocked = false;
        let channelRenamed = false;

        let ticketChannel = null;

        // Fetch the rejected ticket channel.
        try {
            ticketChannel = await interaction.guild.channels.fetch(
                ticket.discord_channel_id
            );
        } catch (error) {
            console.error("Unable to fetch rejected ticket channel:", error);
        }

        if (ticketChannel) {
            // Notify before locking the channel.
            try {
                await ticketChannel.send(
                    "This BLACKLINE purchase has been rejected by the moderators. " +
                    "The transaction will not be completed. Please contact the moderators if you have questions. " +
                    "This ticket is now closed."
                );
                notificationSent = true;
            } catch (error) {
                console.error("Rejection ticket notification failed:", error);
            }

            // Lock the buyer independently.
            try {
                await ticketChannel.permissionOverwrites.edit(
                    ticket.buyer_id,
                    { SendMessages: false }
                );
                buyerLocked = true;
            } catch (error) {
                console.error("Unable to lock buyer in rejected ticket:", error);
            }

            // Lock the dealer independently.
            try {
                await ticketChannel.permissionOverwrites.edit(
                    ticket.dealer_id,
                    { SendMessages: false }
                );
                dealerLocked = true;
            } catch (error) {
                console.error("Unable to lock dealer in rejected ticket:", error);
            }

            // Rename independently.
            try {
                if (!ticketChannel.name.startsWith("closed-")) {
                    await ticketChannel.setName(
                        `closed-${ticketChannel.name}`.slice(0, 100)
                    );
                }
                channelRenamed = true;
            } catch (error) {
                console.error("Unable to rename rejected ticket:", error);
            }
        }

        ticketClosed = buyerLocked && dealerLocked && channelRenamed;

        // Disable the moderator review buttons.
        try {
            if (interaction.message) {
                await interaction.message.edit({ components: [] });
            }
        } catch (error) {
            console.error("Unable to disable rejection buttons:", error);
        }


        return interaction.editReply(
            `Purchase ticket #${ticketId} was rejected successfully.\n\n` +
            `Dealer inventory reservation released: **${ticket.quantity} unit(s)**\n` +
            `Marketplace listing reservation released: **${ticket.quantity} unit(s)**\n` +
            `UnbelievaBoat payments: **None**\n` +
            `Ticket notification sent: **${notificationSent ? "Yes" : "No"}**\n` +
            `Ticket closed: **${ticketClosed ? "Yes" : "No"}**`
        );

    }
};
