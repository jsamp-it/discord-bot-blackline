
const {
    SlashCommandBuilder,
    EmbedBuilder
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");
const {
    isDealer,
    isModerator
} = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("market")
        .setDescription("Browse active BLACKLINE marketplace listings."),

    async execute(interaction) {
        // Restrict command to the marketplace channel.
        if (interaction.channelId !== config.channels.market) {
            return interaction.reply({
                content: `Please use this command in <#${config.channels.market}>.`,
                ephemeral: true
            });
        }

        // Only verified Citizens, Dealers, and Moderators.
        const isCustomer = interaction.member.roles.cache.has(
            config.roles.customer
        );

        if (!isCustomer && !isDealer(interaction.member) &&
            !isModerator(interaction.member)) {
            return interaction.reply({
                content: "You must be a verified Citizen to browse the marketplace.",
                ephemeral: true
            });
        }

        await interaction.deferReply();

        try {
            const [listings] = await db.execute(
                `SELECT
                    ml.id,
                    ml.dealer_id,
                    ml.total_quantity,
                    ml.reserved_quantity,
                    ml.sold_quantity,
                    ml.unit_price,
                    p.name AS product_name
                 FROM market_listings ml
                 JOIN products p ON p.id = ml.product_id
                 WHERE ml.status = 'active'
                   AND p.is_active = TRUE
                   AND (ml.total_quantity - ml.reserved_quantity - ml.sold_quantity) > 0
                 ORDER BY ml.created_at DESC, ml.id DESC`
            );

            if (listings.length === 0) {
                return interaction.editReply(
                    "The BLACKLINE marketplace currently has no active listings."
                );
            }

            const pageSize = 5;
            const pages = [];

            for (let i = 0; i < listings.length; i += pageSize) {
                pages.push(listings.slice(i, i + pageSize));
            }

            for (let i = 0; i < pages.length; i++) {
                const embed = new EmbedBuilder()
                    .setColor(0x2B2D31)
                    .setTitle("BLACKLINE — Marketplace")
                    .setDescription(
                        pages[i].map(item => {
                            const available =
                                Number(item.total_quantity) -
                                Number(item.reserved_quantity) -
                                Number(item.sold_quantity);

                            return (
                                `**${item.product_name}**\n` +
                                `Listing ID: **#${item.id}**\n` +
                                `Dealer: <@${item.dealer_id}>\n` +
                                `Available: **${available.toLocaleString()}**\n` +
                                `Unit Price: **${Number(item.unit_price).toLocaleString()}**`
                            );
                        }).join("\n\n")
                    )
                    .setFooter({
                        text: `Page ${i + 1} of ${pages.length} • BLACKLINE Marketplace`
                    });

                if (i === 0) {
                    await interaction.editReply({
                        embeds: [embed]
                    });
                } else {
                    await interaction.followUp({
                        embeds: [embed]
                    });
                }
            }

        } catch (error) {
            console.error("Marketplace command error:", error);

            return interaction.editReply(
                "Unable to retrieve marketplace listings. Please try again later."
            );
        }
    }
};
