
const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
        ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    StringSelectMenuBuilder
} = require("discord.js");

const db = require("../database/connection");
const { isDealer } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("listing")
        .setDescription("Open your BLACKLINE Listing Manager."),

    async execute(interaction) {
        if (!isDealer(interaction.member)) {
            return interaction.reply({
                content: "Only registered dealers can manage listings.",
                ephemeral: true
            });
        }

        const embed = new EmbedBuilder()
            .setColor(0x2B2D31)
            .setTitle("BLACKLINE — Listing Manager")
            .setDescription(
                "Welcome to your marketplace management panel.\n\n" +
                "Use the buttons below to manage your listings."
            )
            .addFields(
                {
                    name: "Create Listing",
                    value: "Put your available stock up for sale.",
                    inline: true
                },
                {
                    name: "My Listings",
                    value: "View your current and previous listings.",
                    inline: true
                },
                {
                    name: "Edit Listing",
                    value: "Change the price of an active listing.",
                    inline: true
                },
                {
                    name: "Cancel Listing",
                    value: "Remove an active listing from the marketplace.",
                    inline: true
                }
            )
            .setFooter({
                text: "BLACKLINE Marketplace • Dealer Panel"
            })
            .setTimestamp();

        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId("listing_create")
                    .setLabel("Create Listing")
                    .setEmoji("➕")
                    .setStyle(ButtonStyle.Success),

                new ButtonBuilder()
                    .setCustomId("listing_view")
                    .setLabel("My Listings")
                    .setEmoji("📋")
                    .setStyle(ButtonStyle.Primary),

                new ButtonBuilder()
                    .setCustomId("listing_edit")
                    .setLabel("Edit Listing")
                    .setEmoji("✏️")
                    .setStyle(ButtonStyle.Secondary),

                new ButtonBuilder()
                    .setCustomId("listing_cancel")
                    .setLabel("Cancel Listing")
                    .setEmoji("🗑️")
                    .setStyle(ButtonStyle.Danger)
            );

        return interaction.reply({
            embeds: [embed],
            components: [row],
            ephemeral: true
        });
    
    },


    async handleSelectMenu(interaction) {

        if (interaction.customId === "listing_cancel_select") {
            const listingId = Number(interaction.values[0]);

            if (!Number.isSafeInteger(listingId) || listingId <= 0) {
                return interaction.reply({
                    content: "Invalid listing selection.",
                    ephemeral: true
                });
            }

            const [listings] = await db.execute(
                `SELECT
                    ml.id,
                    p.name AS product_name,
                    ml.total_quantity,
                    ml.reserved_quantity,
                    ml.sold_quantity,
                    ml.unit_price
                 FROM market_listings ml
                 JOIN products p ON p.id = ml.product_id
                 WHERE ml.id = ?
                   AND ml.dealer_id = ?
                   AND ml.status = 'active'`,
                [listingId, interaction.user.id]
            );

            if (listings.length === 0) {
                return interaction.reply({
                    content: "This listing is no longer available.",
                    ephemeral: true
                });
            }

            const listing = listings[0];

            const embed = new EmbedBuilder()
                .setColor(0xED4245)
                .setTitle("Confirm Listing Cancellation")
                .setDescription(
                    `Are you sure you want to cancel **Listing #${listing.id}**?`
                )
                .addFields(
                    {
                        name: "Product",
                        value: listing.product_name,
                        inline: true
                    },
                    {
                        name: "Unit Price",
                        value: Number(listing.unit_price).toLocaleString(),
                        inline: true
                    },
                    {
                        name: "Total Quantity",
                        value: String(listing.total_quantity),
                        inline: true
                    }
                )
                .setFooter({
                    text: "This action cannot be undone."
                });

            const row = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId(`listing_cancel_confirm:${listingId}`)
                        .setLabel("Confirm Cancellation")
                        .setStyle(ButtonStyle.Danger),

                    new ButtonBuilder()
                        .setCustomId("listing_cancel_abort")
                        .setLabel("Go Back")
                        .setStyle(ButtonStyle.Secondary)
                );

            return interaction.reply({
                embeds: [embed],
                components: [row],
                ephemeral: true
            });
        }

        if (!isDealer(interaction.member)) {
            return interaction.reply({
                content: "Only registered dealers can use this panel.",
                ephemeral: true
            });
        }

        
        if (interaction.customId === "listing_edit_select") {
            const listingId = Number(interaction.values[0]);

            if (!Number.isSafeInteger(listingId) || listingId <= 0) {
                return interaction.reply({
                    content: "Invalid listing selection.",
                    ephemeral: true
                });
            }

            const modal = new ModalBuilder()
                .setCustomId(`listing_edit_modal:${listingId}`)
                .setTitle("Edit Listing Price");

            const priceInput = new TextInputBuilder()
                .setCustomId("listing_new_price")
                .setLabel("New selling price per unit")
                .setPlaceholder("Enter the new unit price")
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(10);

            modal.addComponents(
                new ActionRowBuilder().addComponents(priceInput)
            );

            return interaction.showModal(modal);
        }

        if (interaction.customId !== "listing_create_product") {
            return interaction.reply({
                content: "Unknown listing selection.",
                ephemeral: true
            });
        }


        const productId = interaction.values[0];

        const modal = new ModalBuilder()
            .setCustomId(`listing_create_modal:${productId}`)
            .setTitle("Create Marketplace Listing");

        const quantityInput = new TextInputBuilder()
            .setCustomId("listing_quantity")
            .setLabel("Quantity to list")
            .setPlaceholder("Enter the quantity")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(9);

        const priceInput = new TextInputBuilder()
            .setCustomId("listing_price")
            .setLabel("Selling price per unit")
            .setPlaceholder("Enter your unit price")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(10);

        modal.addComponents(
            new ActionRowBuilder().addComponents(quantityInput),
            new ActionRowBuilder().addComponents(priceInput)
        );

        return interaction.showModal(modal);
    },


    async handleModalSubmit(interaction) {
        if (!isDealer(interaction.member)) {
            return interaction.reply({
                content: "Only registered dealers can create listings.",
                ephemeral: true
            });
        }

        
        if (interaction.customId.startsWith("listing_edit_modal:")) {
            await interaction.deferReply({ ephemeral: true });

            const listingId = Number(
                interaction.customId.split(":")[1]
            );

            const priceText = interaction.fields
                .getTextInputValue("listing_new_price")
                .trim();

            if (
                !Number.isSafeInteger(listingId) ||
                listingId <= 0 ||
                !/^\d+$/.test(priceText)
            ) {
                return interaction.editReply(
                    "Invalid listing ID or price. Use whole numbers only."
                );
            }

            const newPrice = Number(priceText);

            if (
                !Number.isSafeInteger(newPrice) ||
                newPrice <= 0 ||
                newPrice > 18446744073709551615
            ) {
                return interaction.editReply(
                    "Please enter a valid positive price."
                );
            }

            let connection;
            let transactionStarted = false;

            try {
                connection = await db.getConnection();

                await connection.beginTransaction();
                transactionStarted = true;

                const [listings] = await connection.execute(
                    `SELECT id, product_id, unit_price
                     FROM market_listings
                     WHERE id = ?
                       AND dealer_id = ?
                       AND status = 'active'
                     FOR UPDATE`,
                    [listingId, interaction.user.id]
                );

                if (listings.length === 0) {
                    throw new Error(
                        "This active listing does not exist or does not belong to you."
                    );
                }

                const oldPrice = Number(listings[0].unit_price);

                await connection.execute(
                    `UPDATE market_listings
                     SET unit_price = ?
                     WHERE id = ?
                       AND dealer_id = ?
                       AND status = 'active'`,
                    [newPrice, listingId, interaction.user.id]
                );

                await connection.execute(
                    `INSERT INTO audit_logs
                        (actor_id, action, target_type, target_id, details)
                     VALUES (?, ?, ?, ?, ?)`,
                    [
                        interaction.user.id,
                        "listing_price_updated",
                        "market_listing",
                        String(listingId),
                        JSON.stringify({
                            product_id: listings[0].product_id,
                            old_price: oldPrice,
                            new_price: newPrice
                        })
                    ]
                );

                await connection.commit();
                transactionStarted = false;

                return interaction.editReply({
                    content:
                        `Listing #${listingId} has been updated.\n` +
                        `Previous price: **${oldPrice.toLocaleString()}**\n` +
                        `New price: **${newPrice.toLocaleString()}**`
                });

            } catch (error) {
                if (connection && transactionStarted) {
                    await connection.rollback().catch(console.error);
                }

                console.error("Edit listing error:", error);

                return interaction.editReply({
                    content: error.message.startsWith("This active listing")
                        ? error.message
                        : "Unable to update the listing price."
                });

            } finally {
                if (connection) {
                    connection.release();
                }
            }
        }


        await interaction.deferReply({ ephemeral: true });

        const productId = Number(
            interaction.customId.split(":")[1]
        );

        const quantityText = interaction.fields.getTextInputValue(
            "listing_quantity"
        ).trim();

        const priceText = interaction.fields.getTextInputValue(
            "listing_price"
        ).trim();

        if (
            !Number.isSafeInteger(productId) ||
            productId <= 0 ||
            !/^\d+$/.test(quantityText) ||
            !/^\d+$/.test(priceText)
        ) {
            return interaction.editReply(
                "Invalid product, quantity, or price. Please enter whole numbers only."
            );
        }

        const quantity = Number(quantityText);
        const unitPrice = Number(priceText);

        if (
            !Number.isSafeInteger(quantity) ||
            quantity <= 0 ||
            quantity > 4294967295 ||
            !Number.isSafeInteger(unitPrice) ||
            unitPrice <= 0
        ) {
            return interaction.editReply(
                "Quantity or unit price is outside the allowed range."
            );
        }

        const totalValue = quantity * unitPrice;

        if (!Number.isSafeInteger(totalValue)) {
            return interaction.editReply(
                "The total listing value is too large."
            );
        }

        let connection;
        let transactionStarted = false;

        try {
            connection = await db.getConnection();

            await connection.beginTransaction();
            transactionStarted = true;

            // Confirm that the selected product still exists.
            const [products] = await connection.execute(
                `SELECT id, name
                 FROM products
                 WHERE id = ?
                   AND is_active = 1`,
                [productId]
            );

            if (products.length === 0) {
                throw new Error("This product is no longer available.");
            }

            // Lock the dealer's inventory row.
            const [inventory] = await connection.execute(
                `SELECT quantity, reserved_quantity
                 FROM dealer_inventory
                 WHERE dealer_id = ?
                   AND product_id = ?
                 FOR UPDATE`,
                [interaction.user.id, productId]
            );

            if (inventory.length === 0) {
                throw new Error("You do not own any stock of this product.");
            }

            // Calculate stock already committed to active listings.
            const [listedRows] = await connection.execute(
                `SELECT COALESCE(
                    SUM(
                        total_quantity
                        - sold_quantity
                    ),
                    0
                 ) AS listed_quantity
                 FROM market_listings
                 WHERE dealer_id = ?
                   AND product_id = ?
                   AND status = 'active'`,
                [interaction.user.id, productId]
            );

            const ownedStock = Number(inventory[0].quantity);
            const reservedStock = Number(inventory[0].reserved_quantity);
            const listedStock = Number(listedRows[0].listed_quantity);

            const availableStock = Math.max(
                0,
                ownedStock - reservedStock - listedStock
            );

            if (quantity > availableStock) {
                throw new Error(
                    `Insufficient available stock. You can list up to ${availableStock} units.`
                );
            }

            // Create the marketplace listing.
            const [result] = await connection.execute(
                `INSERT INTO market_listings
                    (
                        dealer_id,
                        product_id,
                        total_quantity,
                        reserved_quantity,
                        sold_quantity,
                        unit_price,
                        status
                    )
                 VALUES (?, ?, ?, 0, 0, ?, 'active')`,
                [
                    interaction.user.id,
                    productId,
                    quantity,
                    unitPrice
                ]
            );

            // Record the action in the audit log.
            await connection.execute(
                `INSERT INTO audit_logs
                    (actor_id, action, target_type, target_id, details)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    interaction.user.id,
                    "listing_created",
                    "market_listing",
                    String(result.insertId),
                    JSON.stringify({
                        product_id: productId,
                        product_name: products[0].name,
                        quantity,
                        unit_price: unitPrice,
                        total_value: totalValue
                    })
                ]
            );

            await connection.commit();
            transactionStarted = false;

            const embed = new EmbedBuilder()
                .setColor(0x2ECC71)
                .setTitle("BLACKLINE - Listing Created")
                .setDescription(
                    `Your product has been successfully listed in the marketplace.`
                )
                .addFields(
                    {
                        name: "Listing ID",
                        value: `#${result.insertId}`,
                        inline: true
                    },
                    {
                        name: "Product",
                        value: products[0].name,
                        inline: true
                    },
                    {
                        name: "Quantity",
                        value: String(quantity),
                        inline: true
                    },
                    {
                        name: "Unit Price",
                        value: unitPrice.toLocaleString(),
                        inline: true
                    },
                    {
                        name: "Total Listing Value",
                        value: totalValue.toLocaleString(),
                        inline: true
                    }
                );

            return interaction.editReply({
                embeds: [embed]
            });

        } catch (error) {
            if (connection && transactionStarted) {
                await connection.rollback().catch(console.error);
            }

            console.error("Create listing error:", error);

            return interaction.editReply({
                content: error.message.startsWith("Insufficient") ||
                    error.message.startsWith("You do not") ||
                    error.message.startsWith("This product")
                    ? error.message
                    : "Unable to create your listing. Please check the bot console."
            });

        } finally {
            if (connection) {
                connection.release();
            }
        }
    },


    async handleButton(interaction) {
        if (!isDealer(interaction.member)) {
            return interaction.reply({
                content: "Only registered dealers can use this panel.",
                ephemeral: true
            });
        }


        if (interaction.customId === "listing_edit") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const [listings] = await db.execute(
                    `SELECT
                        ml.id,
                        p.name AS product_name,
                        ml.unit_price,
                        ml.total_quantity,
                        ml.reserved_quantity,
                        ml.sold_quantity
                     FROM market_listings ml
                     JOIN products p ON p.id = ml.product_id
                     WHERE ml.dealer_id = ?
                       AND ml.status = 'active'
                     ORDER BY ml.id DESC
                     LIMIT 25`,
                    [interaction.user.id]
                );

                if (listings.length === 0) {
                    return interaction.editReply(
                        "You don't have any active listings to edit."
                    );
                }

                const menu = new StringSelectMenuBuilder()
                    .setCustomId("listing_edit_select")
                    .setPlaceholder("Select a listing to edit")
                    .addOptions(
                        listings.map(listing => ({
                            label: `Listing #${listing.id} - ${listing.product_name}`,
                            description: `Current price: ${Number(listing.unit_price).toLocaleString()}`,
                            value: String(listing.id)
                        }))
                    );

                return interaction.editReply({
                    content: "Select the listing whose price you want to change:",
                    components: [
                        new ActionRowBuilder().addComponents(menu)
                    ]
                });

            } catch (error) {
                console.error("Edit listing menu error:", error);

                return interaction.editReply(
                    "Unable to load your active listings."
                );
            }
        }


        if (interaction.customId === "listing_cancel_abort") {
            return interaction.update({
                content: "Listing cancellation aborted.",
                embeds: [],
                components: []
            });
        }

        if (interaction.customId.startsWith("listing_cancel_confirm:")) {
            await interaction.deferReply({ ephemeral: true });

            const listingId = Number(
                interaction.customId.split(":")[1]
            );

            if (!Number.isSafeInteger(listingId) || listingId <= 0) {
                return interaction.editReply("Invalid listing ID.");
            }

            let connection;
            let transactionStarted = false;

            try {
                connection = await db.getConnection();

                await connection.beginTransaction();
                transactionStarted = true;

                const [listings] = await connection.execute(
                    `SELECT
                        id,
                        product_id,
                        total_quantity,
                        reserved_quantity,
                        sold_quantity,
                        unit_price
                     FROM market_listings
                     WHERE id = ?
                       AND dealer_id = ?
                       AND status = 'active'
                     FOR UPDATE`,
                    [listingId, interaction.user.id]
                );

                if (listings.length === 0) {
                    throw new Error(
                        "This active listing does not exist or does not belong to you."
                    );
                }

                const listing = listings[0];

                if (Number(listing.reserved_quantity) > 0) {
                    throw new Error(
                        "This listing has reserved purchases. Complete or reject those tickets before cancelling it."
                    );
                }

                await connection.execute(
                    `UPDATE market_listings
                     SET status = 'cancelled'
                     WHERE id = ?
                       AND dealer_id = ?
                       AND status = 'active'`,
                    [listingId, interaction.user.id]
                );

                await connection.execute(
                    `INSERT INTO audit_logs
                        (actor_id, action, target_type, target_id, details)
                     VALUES (?, ?, ?, ?, ?)`,
                    [
                        interaction.user.id,
                        "listing_cancelled",
                        "market_listing",
                        String(listingId),
                        JSON.stringify({
                            product_id: listing.product_id,
                            quantity: listing.total_quantity,
                            reserved_quantity: listing.reserved_quantity,
                            sold_quantity: listing.sold_quantity,
                            unit_price: String(listing.unit_price)
                        })
                    ]
                );

                await connection.commit();
                transactionStarted = false;

                return interaction.editReply(
                    `Listing #${listingId} has been successfully cancelled.`
                );

            } catch (error) {
                if (connection && transactionStarted) {
                    await connection.rollback().catch(console.error);
                }

                console.error("Cancel listing error:", error);

                return interaction.editReply({
                    content:
                        error.message.startsWith("This active listing") ||
                        error.message.startsWith("This listing has reserved")
                            ? error.message
                            : "Unable to cancel this listing."
                });

            } finally {
                if (connection) {
                    connection.release();
                }
            }
        }



        if (interaction.customId === "listing_cancel") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const [listings] = await db.execute(
                    `SELECT
                        ml.id,
                        p.name AS product_name,
                        ml.total_quantity,
                        ml.reserved_quantity,
                        ml.sold_quantity,
                        ml.unit_price
                     FROM market_listings ml
                     JOIN products p ON p.id = ml.product_id
                     WHERE ml.dealer_id = ?
                       AND ml.status = 'active'
                     ORDER BY ml.id DESC
                     LIMIT 25`,
                    [interaction.user.id]
                );

                if (listings.length === 0) {
                    return interaction.editReply(
                        "You don't have any active listings to cancel."
                    );
                }

                const menu = new StringSelectMenuBuilder()
                    .setCustomId("listing_cancel_select")
                    .setPlaceholder("Select a listing to cancel")
                    .addOptions(
                        listings.map(listing => ({
                            label: `Listing #${listing.id} - ${listing.product_name}`,
                            description:
                                `Available: ${Number(listing.total_quantity) - Number(listing.reserved_quantity) - Number(listing.sold_quantity)}`,
                            value: String(listing.id)
                        }))
                    );

                return interaction.editReply({
                    content: "Select the listing you want to cancel:",
                    components: [
                        new ActionRowBuilder().addComponents(menu)
                    ]
                });

            } catch (error) {
                console.error("Cancel listing menu error:", error);

                return interaction.editReply(
                    "Unable to load your active listings."
                );
            }
        }



      
        if (interaction.customId === "listing_create") {
            await interaction.deferReply({ ephemeral: true });

            try {
                const [products] = await db.execute(
                    `SELECT
                        p.id,
                        p.name,
                        GREATEST(
                            di.quantity
                            - di.reserved_quantity
                            - COALESCE(
                                SUM(
                                    CASE
                                        WHEN ml.status = 'active'
                                        THEN ml.total_quantity
                                        - ml.sold_quantity
                                        ELSE 0
                                    END
                                ),
                                0
                            ),
                            0
                        ) AS available_stock
                     FROM products p
                     JOIN dealer_inventory di
                        ON di.product_id = p.id
                     LEFT JOIN market_listings ml
                        ON ml.product_id = p.id
                        AND ml.dealer_id = di.dealer_id
                        AND ml.status = 'active'
                     WHERE p.is_active = 1
                        AND di.dealer_id = ?
                     GROUP BY
                        p.id,
                        p.name,
                        di.quantity,
                        di.reserved_quantity
                     HAVING available_stock > 0
                     ORDER BY p.name ASC
                     LIMIT 25`,
                    [interaction.user.id]
                );

                if (products.length === 0) {
                    return interaction.editReply(
                        "You don't have any available stock to list."
                    );
                }

                const menu = new StringSelectMenuBuilder()
                    .setCustomId("listing_create_product")
                    .setPlaceholder("Select a product to list")
                    .addOptions(
                        products.map(product => ({
                            label: product.name,
                            description: `Available stock: ${product.available_stock}`,
                            value: String(product.id)
                        }))
                    );

                const row = new ActionRowBuilder()
                    .addComponents(menu);

                return interaction.editReply({
                    content: "Select which product you want to put up for sale:",
                    components: [row]
                });

            } catch (error) {
                console.error("Create listing product error:", error);

                return interaction.editReply(
                    "Unable to load your available products."
                );
            }
        }

        if (interaction.customId !== "listing_view") {
            return interaction.reply({
                content: "This listing action is not implemented yet.",
                ephemeral: true
            });
        }


        await interaction.deferReply({ ephemeral: true });

        try {
            const [listings] = await require("../database/connection").execute(
                `SELECT
                    ml.id,
                    p.name AS product_name,
                    ml.total_quantity,
                    ml.reserved_quantity,
                    ml.sold_quantity,
                    ml.unit_price,
                    ml.status
                 FROM market_listings ml
                 JOIN products p ON p.id = ml.product_id
                 WHERE ml.dealer_id = ?
                 ORDER BY ml.created_at DESC, ml.id DESC
                 LIMIT 10`,
                [interaction.user.id]
            );

            if (listings.length === 0) {
                return interaction.editReply(
                    "You do not have any marketplace listings yet."
                );
            }

            const embed = new EmbedBuilder()
                .setColor(0x2B2D31)
                .setTitle("BLACKLINE — Your Listings")
                .setDescription(
                    listings.map(listing => {
                        const available =
                            Number(listing.total_quantity) -
                            Number(listing.reserved_quantity) -
                            Number(listing.sold_quantity);

                        return [
                            `**${listing.product_name} — Listing #${listing.id}**`,
                            `Unit Price: **${Number(listing.unit_price).toLocaleString()}**`,
                            `Total: **${listing.total_quantity}**`,
                            `Available: **${Math.max(0, available)}**`,
                            `Reserved: **${listing.reserved_quantity}**`,
                            `Sold: **${listing.sold_quantity}**`,
                            `Status: **${listing.status.toUpperCase()}**`
                        ].join("\n");
                    }).join("\n\n")
                )
                .setFooter({
                    text: "Showing your 10 most recent listings"
                });

            return interaction.editReply({
                embeds: [embed]
            });

        } catch (error) {
            console.error("Listing panel view error:", error);

            return interaction.editReply(
                "Unable to retrieve your listings."
            );
        }
    }
};

