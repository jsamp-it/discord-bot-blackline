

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
const { isModerator, isDealer } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("product")
        .setDescription("Manage the BLACKLINE product catalog.")

        .addSubcommand(subcommand =>
            subcommand
                .setName("add")
                .setDescription("Open the product management panel.")
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("list")
                .setDescription("View available catalog products.")
        ),

    async execute(interaction) {
        const action = interaction.options.getSubcommand();

        // PRODUCT MANAGEMENT PANEL
        if (action === "add") {
            console.log("[PRODUCT ADD PERMISSION DEBUG]", {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    configuredModeratorRoleId: require("../config").roles.moderator,
    memberRoles: interaction.member?.roles?.cache
        ? [...interaction.member.roles.cache.keys()]
        : interaction.member?.roles,
    isModerator: isModerator(interaction.member)
});
            if (!isModerator(interaction.member)) {
                return interaction.reply({
                    content: "Only moderators can manage products.",
                    ephemeral: true
                });
            }

                        const [products] = await db.execute(
                `SELECT id, name, description, system_price, is_active
                 FROM products
                 ORDER BY name ASC`
            );

            const productEntries = products.map(product =>
    `**${product.name}** (ID: ${product.id})\n` +
    `${product.description || "No description provided."}\n` +
    `System Stock Price: **${Number(product.system_price).toLocaleString()}**\n` +
    `Status: **${product.is_active ? "Active" : "Inactive"}**`
);

let description = "";

for (const entry of productEntries) {
    const nextDescription = description
        ? `${description}\n\n${entry}`
        : entry;

    if (nextDescription.length > 4000) {
        description += "\n\n*Catalog truncated. Some products are not displayed.*";
        break;
    }

    description = nextDescription;
}

const embed = new EmbedBuilder()
    .setColor(0x2B2D31)
    .setTitle("BLACKLINE - Complete Product Catalog")
    .setDescription(description)
    .setFooter({
        text: `Total Products: ${products.length}`
    })
    .setTimestamp();

            const row = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId("product_add")
                        .setLabel("Add Product")
                        .setStyle(ButtonStyle.Success),

                    new ButtonBuilder()
                        .setCustomId("product_edit")
                        .setLabel("Edit Product")
                        .setStyle(ButtonStyle.Primary),

                    new ButtonBuilder()
                        .setCustomId("product_remove")
                        .setLabel("Remove Product")
                        .setStyle(ButtonStyle.Danger),

                    new ButtonBuilder()
                        .setCustomId("product_browse")
                        .setLabel("Browse Products")
                        .setStyle(ButtonStyle.Secondary),

                    new ButtonBuilder()
                        .setCustomId("product_reactivate")
                        .setLabel("Reactivate Product")
                        .setStyle(ButtonStyle.Secondary)
                );

            return interaction.reply({
                embeds: [embed],
                components: [row],
                ephemeral: true
            });
        }

        // LIST PRODUCTS — EXISTING BEHAVIOR PRESERVED
        if (action === "list") {
            if (!isModerator(interaction.member) && !isDealer(interaction.member)) {
                return interaction.reply({
                    content: "You are not authorized to view the product catalog.",
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });

            try {
                const [products] = await db.execute(
                    `SELECT id, name, description, system_price
                     FROM products
                     WHERE is_active = TRUE
ORDER BY name ASC
LIMIT 25`
                );

                if (products.length === 0) {
                    return interaction.editReply(
                        "The BLACKLINE product catalog is currently empty."
                    );
                }

                                const header = "**BLACKLINE PRODUCT CATALOG**\n\n";
                let content = header;
                let displayed = 0;

                for (const product of products) {
                    const entry =
                        `**${product.name}** (ID: ${product.id})\n` +
                        `${(product.description || "No description provided.").slice(0, 500)}\n` +
                        `System stock price: **${Number(product.system_price).toLocaleString()}**`;

                    const nextContent = content + (displayed > 0 ? "\n\n" : "") + entry;

                    if (nextContent.length > 1900) {
                        break;
                    }

                    content = nextContent;
                    displayed++;
                }

                if (displayed < products.length) {
                    content += `\n\n*Showing ${displayed} of ${products.length} products. Some products were omitted to fit Discord's message limit.*`;
                }

                await interaction.editReply({ content });const productList = products.map(product =>
                    `**${product.name}** (ID: ${product.id})\n` +
                    `${product.description}\n` +
                    `System stock price: **${Number(product.system_price).toLocaleString()}**`
                );

                await interaction.editReply({
                    content: `**BLACKLINE PRODUCT CATALOG**\n\n${productList.join("\n\n")}`
                });

            } catch (error) {
                console.error("Product catalog error:", error);

                await interaction.editReply(
                    "Unable to retrieve the product catalog."
                );
            }
        }
    },

    async handleButton(interaction) {
        if (!isModerator(interaction.member)) {
            return interaction.reply({
                content: "Only moderators can use product management.",
                ephemeral: true
            });
        }

        if (interaction.customId === "product_add") {
            const modal = new ModalBuilder()
                .setCustomId("product_add_modal")
                .setTitle("Add Product");

            const nameInput = new TextInputBuilder()
                .setCustomId("product_name")
                .setLabel("Product Name")
                .setStyle(TextInputStyle.Short)
                .setMinLength(1)
                .setMaxLength(100)
                .setRequired(true);

            const descriptionInput = new TextInputBuilder()
                .setCustomId("product_description")
                .setLabel("Product Description")
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(2000)
                .setRequired(true);

            const priceInput = new TextInputBuilder()
                .setCustomId("product_price")
                .setLabel("System Stock Purchase Price")
                .setStyle(TextInputStyle.Short)
                .setPlaceholder("Enter a positive whole number")
                .setRequired(true);

            modal.addComponents(
                new ActionRowBuilder().addComponents(nameInput),
                new ActionRowBuilder().addComponents(descriptionInput),
                new ActionRowBuilder().addComponents(priceInput)
            );

            

            return interaction.showModal(modal);

            
        }


        if (interaction.customId === "product_edit") {
            const [products] = await db.execute(
                `SELECT id, name
                 FROM products
                 WHERE is_active = TRUE
                ORDER BY name ASC
                 LIMIT 25`
            );

            if (products.length === 0) {
                return interaction.reply({
                    content: "There are no active products to edit.",
                    ephemeral: true
                });
            }

            const select = new StringSelectMenuBuilder()
                .setCustomId("product_edit_select")
                .setPlaceholder("Select a product to edit")
                .addOptions(
                    products.map(product => ({
                        label: product.name,
                        description: `Product ID: ${product.id}`,
                        value: String(product.id)
                    }))
                );

            const row = new ActionRowBuilder()
                .addComponents(select);

            return interaction.reply({
                content: "**Select a product to edit:**",
                components: [row],
                ephemeral: true
            });
        }

        if (interaction.customId === "product_remove") {
    const [products] = await db.execute(
        `SELECT id, name
         FROM products
         WHERE is_active = TRUE
                  ORDER BY name ASC
         LIMIT 25`
    );

    if (products.length === 0) {
        return interaction.reply({
            content: "There are no active products to remove.",
            ephemeral: true
        });
    }

    const select = new StringSelectMenuBuilder()
        .setCustomId("product_remove_select")
        .setPlaceholder("Select a product to remove")
        .addOptions(
            products.map(product => ({
                label: product.name,
                description: `Product ID: ${product.id}`,
                value: String(product.id)
            }))
        );

    const row = new ActionRowBuilder()
        .addComponents(select);

    return interaction.reply({
        content: "**Select a product to deactivate:**",
        components: [row],
        ephemeral: true
    });
}

if (interaction.customId === "product_browse") {
    console.log("Browse Products button clicked.");
    await interaction.deferReply({ ephemeral: true });

    try {
        const [products] = await db.execute(
            `SELECT id, name, description, system_price, is_active
             FROM products
             ORDER BY name ASC`
        );

        if (products.length === 0) {
            return interaction.editReply(
                "The BLACKLINE product catalog is currently empty."
            );
        }

                let description = "";

        for (const product of products) {
            const entry =
                `**${product.name}** (ID: ${product.id})\n` +
                `${(product.description || "No description provided.").slice(0, 1000)}\n` +
                `System Stock Price: **${Number(product.system_price).toLocaleString()}**\n` +
                `Status: **${product.is_active ? "Active" : "Inactive"}**`;

            const nextDescription = description
                ? `${description}\n\n${entry}`
                : entry;

            if (nextDescription.length > 3900) {
                description += "\n\n*Catalog truncated. Some products are not displayed.*";
                break;
            }

            description = nextDescription;
        }

        const embed = new EmbedBuilder()
            .setColor(0x2B2D31)
            .setTitle("BLACKLINE - Complete Product Catalog")
            .setDescription(description)
            .setFooter({
                text: `Total Products: ${products.length}`
            })
            .setTimestamp();

        return interaction.editReply({
            embeds: [embed]
        });

    } catch (error) {
        console.error("Product browsing error:", error);

        return interaction.editReply(
            "Unable to retrieve the product catalog."
        );
    }
}

if (interaction.customId === "product_reactivate") {
    const [products] = await db.execute(
        `SELECT id, name
         FROM products
         WHERE is_active = FALSE
ORDER BY name ASC
LIMIT 25`
    );

    if (products.length === 0) {
        return interaction.reply({
            content: "There are no inactive products to reactivate.",
            ephemeral: true
        });
    }

    const select = new StringSelectMenuBuilder()
        .setCustomId("product_reactivate_select")
        .setPlaceholder("Select a product to reactivate")
        .addOptions(
            products.map(product => ({
                label: product.name,
                description: `Product ID: ${product.id}`,
                value: String(product.id)
            }))
        );

    const row = new ActionRowBuilder()
        .addComponents(select);

    return interaction.reply({
        content: "**Select a product to reactivate:**",
        components: [row],
        ephemeral: true
    });
}

if (interaction.customId === "product_remove_cancel") {
    return interaction.update({
        content: "Product removal cancelled.",
        components: []
    });
}

if (interaction.customId.startsWith("product_remove_confirm_")) {
    const productId = interaction.customId.replace(
        "product_remove_confirm_",
        ""
    );

    await interaction.deferUpdate();

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [products] = await connection.execute(
            `SELECT id, name
             FROM products
             WHERE id = ? AND is_active = TRUE
             FOR UPDATE`,
            [productId]
        );

        if (products.length === 0) {
            await connection.rollback();

            return interaction.editReply({
                content: "Product not found or is already inactive.",
                components: []
            });
        }

        const product = products[0];

        await connection.execute(
            `UPDATE products
             SET is_active = FALSE
             WHERE id = ?`,
            [productId]
        );

        await connection.execute(
            `INSERT INTO audit_logs
                (actor_id, action, target_type, target_id, details)
             VALUES (?, ?, ?, ?, ?)`,
            [
                interaction.user.id,
                "PRODUCT_DEACTIVATED",
                "product",
                String(productId),
                JSON.stringify({
                    name: product.name
                })
            ]
        );

        await connection.commit();

        return interaction.editReply({
            content: `Successfully deactivated **${product.name}**. Historical records have been preserved.`,
            components: []
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(console.error);
        }

        console.error("Product deactivation error:", error);

        return interaction.editReply({
            content: "Unable to deactivate the product. Check the bot console.",
            components: []
        });

    } finally {
        if (connection) connection.release();
    }
}

if (interaction.customId === "product_reactivate_cancel") {
    return interaction.update({
        content: "Product reactivation cancelled.",
        components: []
    });
}

if (interaction.customId.startsWith("product_reactivate_confirm_")) {
    const productId = interaction.customId.replace(
        "product_reactivate_confirm_",
        ""
    );

    await interaction.deferUpdate();

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [products] = await connection.execute(
            `SELECT id, name
             FROM products
             WHERE id = ? AND is_active = FALSE
             FOR UPDATE`,
            [productId]
        );

        if (products.length === 0) {
            await connection.rollback();

            return interaction.editReply({
                content: "Product not found or is already active.",
                components: []
            });
        }

        const product = products[0];

        await connection.execute(
            `UPDATE products
             SET is_active = TRUE
             WHERE id = ?`,
            [productId]
        );

        await connection.execute(
            `INSERT INTO audit_logs
                (actor_id, action, target_type, target_id, details)
             VALUES (?, ?, ?, ?, ?)`,
            [
                interaction.user.id,
                "PRODUCT_REACTIVATED",
                "product",
                String(productId),
                JSON.stringify({
                    name: product.name
                })
            ]
        );

        await connection.commit();

        return interaction.editReply({
            content: `Successfully reactivated **${product.name}**.`,
            components: []
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(console.error);
        }

        console.error("Product reactivation error:", error);

        return interaction.editReply({
            content: "Unable to reactivate the product. Check the bot console.",
            components: []
        });

    } finally {
        if (connection) connection.release();
    }
}

    },

    async handleSelectMenu(interaction) {
    if (!isModerator(interaction.member)) {
        return interaction.reply({
            content: "You do not have permission to manage products.",
            ephemeral: true
        });
    }

    if (interaction.customId === "product_edit_select") {
        const productId = interaction.values[0];

        const [products] = await db.execute(
            `SELECT id, name, description, system_price
             FROM products
             WHERE id = ? AND is_active = TRUE`,
            [productId]
        );

        if (products.length === 0) {
            return interaction.reply({
                content: "Product not found or is no longer active.",
                ephemeral: true
            });
        }

        const product = products[0];

        const modal = new ModalBuilder()
            .setCustomId(`product_edit_modal_${product.id}`)
            .setTitle("Edit Product");

        const nameInput = new TextInputBuilder()
            .setCustomId("edit_product_name")
            .setLabel("Product Name")
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(100)
            .setValue(product.name)
            .setRequired(true);

        const descriptionInput = new TextInputBuilder()
            .setCustomId("edit_product_description")
            .setLabel("Product Description")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(2000)
            .setValue(product.description || "")
            .setRequired(false);

        const priceInput = new TextInputBuilder()
            .setCustomId("edit_product_price")
            .setLabel("System Stock Purchase Price")
            .setStyle(TextInputStyle.Short)
            .setValue(String(product.system_price))
            .setRequired(true);

        modal.addComponents(
            new ActionRowBuilder().addComponents(nameInput),
            new ActionRowBuilder().addComponents(descriptionInput),
            new ActionRowBuilder().addComponents(priceInput)
        );

        return interaction.showModal(modal);
    }

    if (interaction.customId === "product_remove_select") {
    const productId = interaction.values[0];

    const [products] = await db.execute(
        `SELECT id, name
         FROM products
         WHERE id = ? AND is_active = TRUE`,
        [productId]
    );

    if (products.length === 0) {
        return interaction.reply({
            content: "Product not found or is already inactive.",
            ephemeral: true
        });
    }

    const product = products[0];

    const row = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId(`product_remove_confirm_${product.id}`)
                .setLabel("Confirm Removal")
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
                .setCustomId("product_remove_cancel")
                .setLabel("Cancel")
                .setStyle(ButtonStyle.Secondary)
        );

    return interaction.reply({
        content:
            `Are you sure you want to deactivate **${product.name}**?\n\n` +
            "This will remove it from the active catalog without deleting its historical records.",
        components: [row],
        ephemeral: true
    });

}

if (interaction.customId === "product_reactivate_select") {
    const productId = interaction.values[0];

    const [products] = await db.execute(
        `SELECT id, name
         FROM products
         WHERE id = ? AND is_active = FALSE`,
        [productId]
    );

    if (products.length === 0) {
        return interaction.reply({
            content: "Product not found or is already active.",
            ephemeral: true
        });
    }

    const product = products[0];

    const row = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId(`product_reactivate_confirm_${product.id}`)
                .setLabel("Confirm Reactivation")
                .setStyle(ButtonStyle.Success),

            new ButtonBuilder()
                .setCustomId("product_reactivate_cancel")
                .setLabel("Cancel")
                .setStyle(ButtonStyle.Secondary)
        );

    return interaction.reply({
        content:
            `Are you sure you want to reactivate **${product.name}**?\n\n` +
            "This will make the product available in the active catalog again.",
        components: [row],
        ephemeral: true
    });
}

},



    async handleModalSubmit(interaction) {
        console.log("PRODUCT MODAL HANDLER REACHED:", interaction.customId);
        console.log("[PRODUCT MODAL PERMISSION DEBUG]", {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    configuredModeratorRoleId: require("../config").roles.moderator,
    memberRoles: interaction.member?.roles?.cache
        ? [...interaction.member.roles.cache.keys()]
        : interaction.member?.roles,
    isModerator: isModerator(interaction.member)
});
        if (!isModerator(interaction.member)) {
            return interaction.reply({
                content: "Only moderators can manage products.",
                ephemeral: true
            });
        }

        if (interaction.customId === "product_add_modal") {
            const name = interaction.fields
                .getTextInputValue("product_name")
                .trim();

            const description = interaction.fields
                .getTextInputValue("product_description")
                .trim();

            const rawPrice = interaction.fields
                .getTextInputValue("product_price")
                .trim();

            const price = Number(rawPrice);

            if (
                !name ||
                !description ||
                name.length > 100 ||
                description.length > 2000
            ) {
                return interaction.reply({
                    content: "Invalid product name or description.",
                    ephemeral: true
                });
            }

            if (
                !/^\d+$/.test(rawPrice) ||
                !Number.isSafeInteger(price) ||
                price <= 0
            ) {
                return interaction.reply({
                    content: "Price must be a positive whole number within the supported safe integer range.",
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });

            let connection;

            try {
                connection = await db.getConnection();

                await connection.beginTransaction();

                const [result] = await connection.execute(
                    `INSERT INTO products (name, description, system_price)
                     VALUES (?, ?, ?)`,
                    [name, description, price]
                );

                await connection.execute(
                    `INSERT INTO audit_logs
                        (actor_id, action, target_type, target_id, details)
                     VALUES (?, ?, ?, ?, ?)`,
                    [
                        interaction.user.id,
                        "PRODUCT_CREATED",
                        "product",
                        String(result.insertId),
                        JSON.stringify({
                            name,
                            description,
                            system_price: price
                        })
                    ]
                );

                await connection.commit();

                return interaction.editReply(
                    `Successfully added **${name}** to the BLACKLINE catalog.\n` +
                    `Product ID: **${result.insertId}**\n` +
                    `System stock price: **${price.toLocaleString()}**`
                );

            } catch (error) {
                if (connection) {
                    await connection.rollback().catch(console.error);
                }

                if (error.code === "ER_DUP_ENTRY") {
                    return interaction.editReply(
                        "A product with that name already exists."
                    );
                }

                console.error("Product creation error:", error);

                return interaction.editReply(
                    "Unable to add the product. Check the bot console for details."
                );

            } finally {
                if (connection) connection.release();
            }

            
        } 

        if (interaction.customId.startsWith("product_edit_modal_")) {
    const productId = interaction.customId.replace(
        "product_edit_modal_",
        ""
    );

    const name = interaction.fields
        .getTextInputValue("edit_product_name")
        .trim();

    const description = interaction.fields
        .getTextInputValue("edit_product_description")
        .trim();

    const rawPrice = interaction.fields
        .getTextInputValue("edit_product_price")
        .trim();

    const price = Number(rawPrice);

    if (!name || name.length > 100 || description.length > 2000) {
        return interaction.reply({
            content: "Invalid product name or description.",
            ephemeral: true
        });
    }

    if (
        !/^\d+$/.test(rawPrice) ||
        !Number.isSafeInteger(price) ||
        price <= 0
    ) {
        return interaction.reply({
            content: "Price must be a positive whole number within the supported safe integer range.",
            ephemeral: true
        });
    }

    await interaction.deferReply({ ephemeral: true });

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [products] = await connection.execute(
            `SELECT id, name, description, system_price
             FROM products
             WHERE id = ? AND is_active = TRUE
             FOR UPDATE`,
            [productId]
        );

        if (products.length === 0) {
            await connection.rollback();

            return interaction.editReply(
                "Product not found or is no longer active."
            );
        }

        const oldProduct = products[0];

        await connection.execute(
            `UPDATE products
             SET name = ?, description = ?, system_price = ?
             WHERE id = ?`,
            [name, description || null, price, productId]
        );

        await connection.execute(
            `INSERT INTO audit_logs
                (actor_id, action, target_type, target_id, details)
             VALUES (?, ?, ?, ?, ?)`,
            [
                interaction.user.id,
                "PRODUCT_UPDATED",
                "product",
                String(productId),
                JSON.stringify({
                    old: {
                        name: oldProduct.name,
                        description: oldProduct.description,
                        system_price: Number(oldProduct.system_price)
                    },
                    new: {
                        name,
                        description,
                        system_price: price
                    }
                })
            ]
        );

        await connection.commit();

        return interaction.editReply(
            `Successfully updated **${name}**.\n` +
            `Product ID: **${productId}**\n` +
            `New system stock price: **${price.toLocaleString()}**`
        );

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(console.error);
        }

        if (error.code === "ER_DUP_ENTRY") {
            return interaction.editReply(
                "Another product already uses that name."
            );
        }

        console.error("Product update error:", error);

        return interaction.editReply(
            "Unable to update the product. Check the bot console."
        );

    } finally {
        if (connection) connection.release();
    }
}
    }
    
};
