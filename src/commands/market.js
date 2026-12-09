
const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database/connection");
const config = require("../config");
const {
    isDealer,
    isModerator
} = require("../utils/permissions");

const PAGE_SIZE = 5;

async function getListings() {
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
           AND GREATEST(
               CAST(ml.total_quantity AS SIGNED)
               - CAST(ml.reserved_quantity AS SIGNED)
               - CAST(ml.sold_quantity AS SIGNED),
               0
           ) > 0
         ORDER BY ml.created_at DESC, ml.id DESC`
    );

    return listings;
}

function buildMarketplace(listings, page, userId) {
    const totalPages = Math.ceil(listings.length / PAGE_SIZE);
    const safePage = Math.max(0, Math.min(page, totalPages - 1));

    const start = safePage * PAGE_SIZE;
    const pageListings = listings.slice(start, start + PAGE_SIZE);

    const embed = new EmbedBuilder()
        .setColor(0x2B2D31)
        .setTitle("BLACKLINE - Marketplace")
        .setDescription(
            pageListings.map(item => {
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
            text: `Page ${safePage + 1} of ${totalPages} - BLACKLINE Marketplace`
        });

    const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`market_prev:${userId}:${safePage}`)
            .setLabel("Previous")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(safePage === 0),

        new ButtonBuilder()
            .setCustomId(`market_next:${userId}:${safePage}`)
            .setLabel("Next")
            .setStyle(ButtonStyle.Primary)
            .setDisabled(safePage >= totalPages - 1)
    );

    return {
        embeds: [embed],
        components: totalPages > 1 ? [buttons] : []
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("market")
        .setDescription("Browse active BLACKLINE marketplace listings."),

    async execute(interaction) {
        if (interaction.channelId !== config.channels.market) {
            return interaction.reply({
                content: `Please use this command in <#${config.channels.market}>.`,
                ephemeral: true
            });
        }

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
            const listings = await getListings();

            if (listings.length === 0) {
                return interaction.editReply(
                    "The BLACKLINE marketplace currently has no active listings."
                );
            }

            return interaction.editReply(
                buildMarketplace(listings, 0, interaction.user.id)
            );

        } catch (error) {
            console.error("Marketplace command error:", error);

            return interaction.editReply(
                "Unable to retrieve marketplace listings. Please try again later."
            );
        }
    },

    async handleButton(interaction) {
        console.log("MARKET HANDLER ENTERED:", interaction.customId);
        const match = interaction.customId.match(
            /^market_(prev|next):(\d+):(\d+)$/
        );

        if (!match) {
            return interaction.reply({
                content: "This marketplace button is invalid.",
                ephemeral: true
            });
        }

        const [, direction, ownerId, currentPage] = match;

        if (interaction.user.id !== ownerId) {
            return interaction.reply({
                content: "Only the person who opened this marketplace page can use these buttons.",
                ephemeral: true
            });
        }

        if (interaction.channelId !== config.channels.market) {
            return interaction.reply({
                content: "These marketplace buttons can only be used in the marketplace channel.",
                ephemeral: true
            });
        }

        await interaction.deferUpdate();
        console.log("MARKET INTERACTION ACKNOWLEDGED");

        try {
            const listings = await getListings();

            if (listings.length === 0) {
                return interaction.editReply({
                    content: "The BLACKLINE marketplace currently has no active listings.",
                    embeds: [],
                    components: []
                });
            }

            const requestedPage = Number(currentPage) +
                (direction === "next" ? 1 : -1);

            const totalPages = Math.ceil(listings.length / PAGE_SIZE);
            const safePage = Math.max(
                0,
                Math.min(requestedPage, totalPages - 1)
            );

            return interaction.editReply(
                buildMarketplace(listings, safePage, ownerId)
            );

        } catch (error) {
            console.error("Marketplace pagination error:", error);

            return interaction.followUp({
                content: "Unable to update marketplace listings. Please try again.",
                ephemeral: true
            });
        }
    }
};
