
const {
    SlashCommandBuilder,
    ChannelType,
    PermissionFlagsBits
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");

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

            if (!interaction.member.roles.cache.has(config.roles.customer)) {
                return interaction.editReply(
                    "You need the Customer role to purchase marketplace listings."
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
            const available =
                listing.total_quantity -
                listing.reserved_quantity -
                listing.sold_quantity;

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
                            PermissionFlagsBits.EmbedLinks
                        ]
                    },
                    {
                        id: listing.dealer_id,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks
                        ]
                    },
                    {
                        id: config.roles.moderator,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks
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
            await connection.execute(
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

            // Reserve the requested inventory in the listing
const [listingReservation] = await connection.execute(
    `UPDATE market_listings
     SET reserved_quantity = reserved_quantity + ?
     WHERE id = ?
       AND status = 'active'
       AND total_quantity - reserved_quantity - sold_quantity >= ?`,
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
                    `3. The dealer will submit screenshot evidence for moderator review.\n` +
                    `4. Wait for moderator approval before any payment is processed.\n\n` +
                    `No payment has been made yet. Please keep all transaction discussions in this ticket.`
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
    }
};
