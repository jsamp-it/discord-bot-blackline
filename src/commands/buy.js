
const {
    SlashCommandBuilder,
    ChannelType,
    PermissionFlagsBits,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");
const { isCustomer } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("buy")
        .setDescription("Purchase items from the BLACKLINE marketplace.")
        .addIntegerOption(option =>
            option
                .setName("listing_id")
                .setDescription("The marketplace listing ID.")
                .setRequired(true)
                .setMinValue(1)
        )
        .addIntegerOption(option =>
            option
                .setName("quantity")
                .setDescription("How many units you want to purchase.")
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(100)
        ),

    async execute(interaction) {
        const listingId = interaction.options.getInteger("listing_id");
        const quantity = interaction.options.getInteger("quantity");
        const buyerId = interaction.user.id;

        await interaction.deferReply({ ephemeral: true });

        let connection;
        let ticketChannel = null;
        let transactionStarted = false;
        let committed = false;

        try {
            // Check server and customer role
            if (!interaction.guild) {
                return interaction.editReply(
                    "This command can only be used inside the BLACKLINE server."
                );
            }

            if (!isCustomer(interaction.member)) {
    return interaction.editReply(
        "You need the Citizen role to purchase marketplace listings."
    );
}

            connection = await db.getConnection();

            await connection.beginTransaction();
            transactionStarted = true;

            // Lock listing to prevent simultaneous reservations
            const [rows] = await connection.execute(
                `SELECT
                    ml.id,
                    ml.dealer_id,
                    ml.product_id,
                    ml.total_quantity,
                    ml.reserved_quantity,
                    ml.sold_quantity,
                    ml.unit_price,
                    ml.status,
                    p.name AS product_name,
                    p.is_active
                FROM market_listings ml
                INNER JOIN products p ON p.id = ml.product_id
                WHERE ml.id = ?
                FOR UPDATE`,
                [listingId]
            );

            if (rows.length === 0) {
                await connection.rollback();
                transactionStarted = false;

                return interaction.editReply(
                    "That marketplace listing does not exist."
                );
            }

            const listing = rows[0];

            // Prevent self-purchases
            if (listing.dealer_id === buyerId) {
                await connection.rollback();
                transactionStarted = false;

                return interaction.editReply(
                    "You cannot purchase your own listing."
                );
            }

            // Check listing status
            if (listing.status !== "active" || !listing.is_active) {
                await connection.rollback();
                transactionStarted = false;

                return interaction.editReply(
                    "This listing is no longer available."
                );
            }

            // Check available quantity
            const available = Math.max(
    0,
    Number(listing.total_quantity) -
    Number(listing.reserved_quantity) -
    Number(listing.sold_quantity)
);

            if (quantity > available) {
                await connection.rollback();
                transactionStarted = false;

                return interaction.editReply(
                    `Insufficient stock. Only **${available}** unit(s) are available.`
                );
            }

            // Prevent duplicate active tickets for the same buyer and listing
            const [existingTickets] = await connection.execute(
                `SELECT id
                 FROM purchase_tickets
                 WHERE buyer_id = ?
                   AND listing_id = ?
                   AND status IN ('open', 'awaiting_review')
                 LIMIT 1`,
                [buyerId, listingId]
            );

            if (existingTickets.length > 0) {
                await connection.rollback();
                transactionStarted = false;

                return interaction.editReply(
                    `You already have an active purchase ticket for Listing #${listingId}.`
                );
            }

            // Snapshot the agreed price
            const unitPrice = Number(listing.unit_price);
            const totalPrice = unitPrice * quantity;

                       if (
                !Number.isSafeInteger(unitPrice) ||
                unitPrice <= 0 ||
                !Number.isSafeInteger(totalPrice) ||
                totalPrice <= 0 ||
                totalPrice > 2147483647
            ) {
                throw new Error(
                    "Listing price exceeds the supported transaction amount."
                );
            }

            // Create private ticket channel
            const botId = interaction.client.user.id;
            const buyerMember = await interaction.guild.members.fetch(buyerId);
const dealerMember = await interaction.guild.members.fetch(listing.dealer_id);
const moderatorRole = await interaction.guild.roles.fetch(config.roles.moderator);
const botMember = await interaction.guild.members.fetch(botId);

            ticketChannel = await interaction.guild.channels.create({
                name: `buy-${listingId}-${buyerId.slice(-4)}`,
                type: ChannelType.GuildText,
                parent: config.channels.ticketsCategory,
                topic: `BLACKLINE purchase | Listing #${listingId} | Buyer: ${buyerId}`,
                permissionOverwrites: [
                    {
                        id: interaction.guild.roles.everyone.id,
                        deny: [PermissionFlagsBits.ViewChannel]
                    },
                    {
                        id: buyerId,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks,
                            PermissionFlagsBits.UseApplicationCommands
                        ]
                    },
                    {
                        id: listing.dealer_id,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks,
                            PermissionFlagsBits.UseApplicationCommands
                        ]
                    },
                    {
                        id: config.roles.moderator,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks,
                            PermissionFlagsBits.UseApplicationCommands
                        ]
                    },

                    {
    id: config.owner.userId,
    allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.UseApplicationCommands
    ]
},
                    {
                        id: botId,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.ManageChannels,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks
                        ]
                    }
                ]
            });

            // Save purchase ticket with the agreed price
            const [ticketInsert] = await connection.execute(
                `INSERT INTO purchase_tickets (
                    discord_channel_id,
                    listing_id,
                    buyer_id,
                    dealer_id,
                    product_id,
                    quantity,
                    unit_price,
                    total_price,
                    status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
                [
                    ticketChannel.id,
                    listing.id,
                    buyerId,
                    listing.dealer_id,
                    listing.product_id,
                    quantity,
                    unitPrice,
                    totalPrice
                ]
            );

            const ticketId = ticketInsert.insertId;

            // Reserve the requested inventory in the listing
const [listingReservation] = await connection.execute(
    `UPDATE market_listings
     SET reserved_quantity = reserved_quantity + ?
     WHERE id = ?
       AND status = 'active'
       AND GREATEST(
           CAST(total_quantity AS SIGNED)
           - CAST(reserved_quantity AS SIGNED)
           - CAST(sold_quantity AS SIGNED),
           0
       ) >= ?`,
    [quantity, listingId, quantity]
);

if (listingReservation.affectedRows !== 1) {
    throw new Error("Unable to reserve marketplace listing quantity.");
}

// Reserve the requested inventory from the dealer
const [inventoryReservation] = await connection.execute(
    `UPDATE dealer_inventory
     SET reserved_quantity = reserved_quantity + ?
     WHERE dealer_id = ?
       AND product_id = ?
       AND quantity - reserved_quantity >= ?`,
    [quantity, listing.dealer_id, listing.product_id, quantity]
);

if (inventoryReservation.affectedRows !== 1) {
    throw new Error("Insufficient unreserved dealer inventory.");
}
                     // Commit only after the ticket message is sent successfully.
            await ticketChannel.send({
    content:
        `Welcome to your BLACKLINE purchase ticket!\n\n` +
        `Buyer: <@${buyerId}>\n` +
        `Dealer: <@${listing.dealer_id}>\n\n` +
        `**Purchase Details**\n` +
        `Product: **${listing.product_name}**\n` +
        `Listing ID: **#${listing.id}**\n` +
        `Quantity: **${quantity}**\n` +
        `Unit Price: **${unitPrice.toLocaleString()}**\n` +
        `Total Price: **${totalPrice.toLocaleString()}**\n\n` +
        `**Next Steps**\n` +
        `1. Coordinate with the dealer to arrange the in-game transaction.\n` +
        `2. Complete the exchange in Car Parking Multiplayer.\n` +
        `3. The dealer will submit screenshot evidence for moderator review. (use /submit-evidence)\n` +
        `4. Wait for moderator approval before any payment is processed.\n\n` +
        `No payment has been made yet. Please keep all transaction discussions in this ticket.\n\n` +
        `**Cancellation**\n` +
        `The buyer may cancel the purchase, or the dealer may cancel the sale, while this ticket is still open.`,
    components: [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`purchase_cancel_buyer:${ticketId}`)
                .setLabel("Cancel Purchase")
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId(`purchase_cancel_dealer:${ticketId}`)
                .setLabel("Cancel Sale")
                .setStyle(ButtonStyle.Secondary)
        )
    ]
});

                                   await connection.commit();
            transactionStarted = false;
            committed = true;

            return interaction.editReply(
                `Your purchase reservation was successful!\n\n` +
                `Product: **${listing.product_name}**\n` +
                `Quantity: **${quantity}**\n` +
                `Total: **${totalPrice.toLocaleString()}**\n\n` +
                `Your private ticket: ${ticketChannel}`
            );

                } catch (error) {
            console.error("BUY TICKET ERROR:", error);

            if (transactionStarted && connection) {
                try {
                    await connection.rollback();
                } catch (rollbackError) {
                    console.error("BUY ROLLBACK ERROR:", rollbackError);
                }

                transactionStarted = false;
            }

            if (ticketChannel && !committed) {
                try {
                    await ticketChannel.delete(
                        "Purchase ticket creation failed."
                    );
                } catch (deleteError) {
                    console.error("TICKET CLEANUP ERROR:", deleteError);
                }
            }

            return interaction.editReply(
                "An error occurred while creating your purchase ticket. Please contact a moderator."
            );

        } finally {
            if (connection) {
                connection.release();
            }
                }
    },

    async handleButton(interaction) {
        const [action, ticketIdText] = interaction.customId.split(":");
        const ticketId = Number(ticketIdText);

        if (
            !["purchase_cancel_buyer", "purchase_cancel_dealer"].includes(action) ||
            !Number.isSafeInteger(ticketId) ||
            ticketId <= 0
        ) {
            return interaction.reply({
                content: "Invalid cancellation request.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        let connection;
let transactionStarted = false;
let buyerId;
let dealerId;

        try {
            connection = await db.getConnection();
            await connection.beginTransaction();
            transactionStarted = true;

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

            const ticket = tickets[0];
            buyerId = ticket.buyer_id;
dealerId = ticket.dealer_id;

            // Confirm this button belongs to the ticket's channel.
            if (ticket.discord_channel_id !== interaction.channelId) {
                throw new Error("This button does not belong to this ticket.");
            }

            // Only the appropriate participant may use each button.
            if (
                action === "purchase_cancel_buyer" &&
                String(ticket.buyer_id) !== interaction.user.id
            ) {
                throw new Error("Only the buyer can cancel this purchase.");
            }

            if (
                action === "purchase_cancel_dealer" &&
                String(ticket.dealer_id) !== interaction.user.id
            ) {
                throw new Error("Only the dealer can cancel this sale.");
            }

            // Cancellation is only permitted before review or payment.
            if (ticket.status !== "open") {
                throw new Error(
                    `This ticket can no longer be cancelled. Current status: ${ticket.status}`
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
                String(listing.dealer_id) !== String(ticket.dealer_id) ||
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

            // An existing transaction means cancellation is not safe.
            const [transactions] = await connection.execute(
                `SELECT id
                 FROM transactions
                 WHERE ticket_id = ?
                 FOR UPDATE`,
                [ticketId]
            );

            if (transactions.length > 0) {
                throw new Error(
                    "A transaction record already exists. Manual review is required."
                );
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
                [quantity, ticket.listing_id, quantity]
            );

            if (listingRelease.affectedRows !== 1) {
                throw new Error("Failed to release listing reservation.");
            }

            // Mark the ticket as cancelled.
            const [ticketUpdate] = await connection.execute(
                `UPDATE purchase_tickets
                 SET status = 'cancelled'
                 WHERE id = ?
                   AND status = 'open'`,
                [ticketId]
            );

            if (ticketUpdate.affectedRows !== 1) {
                throw new Error("Unable to update purchase ticket.");
            }

            // Record cancellation in audit logs.
            await connection.execute(
                `INSERT INTO audit_logs
                    (actor_id, action, target_type, target_id, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    interaction.user.id,
                    "PURCHASE_CANCELLED",
                    "purchase_ticket",
                    String(ticketId),
                    JSON.stringify({
                        cancellationType: action === "purchase_cancel_buyer"
                            ? "buyer"
                            : "dealer",
                        buyerId,
                        dealerId,
                        productId: ticket.product_id,
                        quantity,
                        totalAmount: ticket.total_price,
                        dealerReservationReleased: quantity,
                        listingReservationReleased: quantity,
                        paymentApiCallsMade: false
                    })
                ]
            );

            await connection.commit();
            transactionStarted = false;

        } catch (error) {
            console.error("PURCHASE CANCELLATION ERROR:", error);

            if (transactionStarted && connection) {
                await connection.rollback().catch(() => {});
                transactionStarted = false;
            }

            return interaction.editReply(
                `Unable to cancel this purchase. Database changes were rolled back.\nReason: ${error.message}`
            );

        } finally {
            if (connection) {
                connection.release();
            }
        }

        
        // Remove cancellation buttons and close the ticket channel.
        let ticketClosed = false;

        try {
            const ticketChannel = interaction.channel;

            await interaction.message.edit({
                components: []
            });

            await ticketChannel.send(
                "This BLACKLINE purchase was cancelled. Both inventory reservations have been released. No payment was made. This ticket is now closed."
            );

            await ticketChannel.permissionOverwrites.edit(
                buyerId,
                { SendMessages: false }
            );

            await ticketChannel.permissionOverwrites.edit(
                dealerId,
                { SendMessages: false }
            );

            await ticketChannel.setName(
                `closed-${ticketChannel.name}`.slice(0, 100)
            );

            ticketClosed = true;

        } catch (error) {
            console.error("Unable to fully close cancelled purchase ticket:", error);
        }

        if (ticketClosed) {
            return interaction.editReply(
                "Purchase cancelled successfully. Both inventory reservations have been released, and the ticket is now closed."
            );
        }

        return interaction.editReply(
            "Purchase cancelled successfully and inventory reservations were released, but the ticket could not be fully closed. Please notify a moderator."
        );

    }
};
    

