
const { SlashCommandBuilder } = require("discord.js");
const db = require("../database/connection");
const { isModerator, isDealer } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("product")
        .setDescription("Manage the BLACKLINE product catalog.")

        .addSubcommand(subcommand =>
            subcommand
                .setName("add")
                .setDescription("Add a product to the catalog.")
                .addStringOption(option =>
                    option
                        .setName("name")
                        .setDescription("Product name.")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option
                        .setName("description")
                        .setDescription("Product description.")
                        .setRequired(true)
                )
                .addIntegerOption(option =>
                    option
                        .setName("price")
                        .setDescription("System stock purchase price.")
                        .setMinValue(1)
                        .setRequired(true)
                )
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName("list")
                .setDescription("View available catalog products.")
        ),

    async execute(interaction) {
        const action = interaction.options.getSubcommand();

        // ADD PRODUCT
        if (action === "add") {
            if (!isModerator(interaction.member)) {
                return interaction.reply({
                    content: "Only moderators can add products.",
                    ephemeral: true
                });
            }

            const name = interaction.options.getString("name").trim();
            const description = interaction.options.getString("description").trim();
            const price = interaction.options.getInteger("price");

            if (!name || !description || name.length > 100 || description.length > 2000) {
                return interaction.reply({
                    content: "Invalid product name or description. Name must be 1–100 characters and description 1–2000 characters.",
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });

            try {
                await db.execute(
                    `INSERT INTO products (name, description, system_price)
                     VALUES (?, ?, ?)`,
                    [name, description, price]
                );

                await interaction.editReply(
                    `Successfully added **${name}** to the BLACKLINE catalog.\nSystem stock price: **${price.toLocaleString()}**`
                );

            } catch (error) {
                if (error.code === "ER_DUP_ENTRY") {
                    return interaction.editReply(
                        "A product with that name already exists."
                    );
                }

                console.error("Product creation error:", error);

                await interaction.editReply(
                    "Unable to add the product. Check the bot console for details."
                );
            }
        }

        // LIST PRODUCTS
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
                     ORDER BY name ASC`
                );

                if (products.length === 0) {
                    return interaction.editReply(
                        "The BLACKLINE product catalog is currently empty."
                    );
                }

                const productList = products.map(product =>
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
    }
};
