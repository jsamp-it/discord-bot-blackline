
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
    isModerator
} = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("submit-evidence")
        .setDescription("Submit screenshot evidence for a purchase ticket.")
        .addAttachmentOption(option =>
            option
                .setName("screenshot")
                .setDescription("Upload the screenshot proving the transaction.")
                .setRequired(true)
        ),

    async execute(interaction) {
        const attachment = interaction.options.getAttachment("screenshot");
        const channelId = interaction.channelId;
        const submitterId = interaction.user.id;

        await interaction.deferReply({ ephemeral: true });

        let connection;
        let reviewMessage;
        let committed = false;

        try {
            if (!attachment.contentType?.startsWith("image/")) {
                return interaction.editReply({
                    content: "Please upload an image file as evidence."
                });
            }

            const reviewChannel = await interaction.guild.channels.fetch(
                config.channels.reviews
            );

            if (!reviewChannel || !reviewChannel.isTextBased()) {
                throw new Error("The deals review channel is unavailable.");
            }

            connection = await db.getConnection();
            await connection.beginTransaction();

            const [tickets] = await connection.execute(
                `SELECT pt.*, p.name AS product_name
                 FROM purchase_tickets pt
                 JOIN products p ON p.id = pt.product_id
                 WHERE pt.discord_channel_id = ?
                 FOR UPDATE`,
                [channelId]
            );

            if (tickets.length === 0) {
                throw new Error(
                    "This command can only be used inside a BLACKLINE purchase ticket."
                );
            }

            const ticket = tickets[0];

                const isBuyer = ticket.buyer_id === submitterId;
                const isAssignedDealer = ticket.dealer_id === submitterId;
                const isStaff = isModerator(interaction.member);

                if (!isBuyer && !isAssignedDealer && !isStaff) {
                    throw new Error(
                        "Only the buyer, assigned dealer, or a moderator can submit evidence for this ticket."
                    );
                }

                if (ticket.status !== "open") {
                                throw new Error(
                                    `Evidence cannot be submitted because this ticket is currently ${ticket.status}.`
                                );
                            }

            await connection.execute(
                `INSERT INTO transaction_evidence
                 (ticket_id, submitted_by, discord_attachment_id, attachment_url)
                 VALUES (?, ?, ?, ?)`,
                [
    ticket.id,
    submitterId,
    attachment.id,
    attachment.url
                ]
            );

                        const [ticketUpdate] = await connection.execute(
                `UPDATE purchase_tickets
                 SET status = 'awaiting_review'
                 WHERE id = ?
                   AND status = 'open'`,
                [ticket.id]
            );

            if (ticketUpdate.affectedRows !== 1) {
                throw new Error(
                    "Unable to update the purchase ticket status."
                );
            }
            
            const fileName = attachment.name ||
                `evidence-${ticket.id}.png`;

            const evidenceEmbed = new EmbedBuilder()
                .setColor(0x3498DB)
                .setTitle("BLACKLINE - Deal Verification")
                .setDescription(
                    "Please inspect the screenshot and verify whether the exchange was successful."
                )
                .addFields(
                    {
                        name: "Ticket",
                        value: `#${ticket.id}`,
                        inline: true
                    },
                    {
                        name: "Buyer",
                        value: `<@${ticket.buyer_id}>`,
                        inline: true
                    },
                    {
                        name: "Dealer",
                        value: `<@${ticket.dealer_id}>`,
                        inline: true
                    },
                    {
                        name: "Product",
                        value: ticket.product_name,
                        inline: true
                    },
                    {
                        name: "Quantity",
                        value: String(ticket.quantity),
                        inline: true
                    },
                    {
                        name: "Total",
                        value: Number(ticket.total_price).toLocaleString(),
                        inline: true
                    }
                )
                .setImage(`attachment://${fileName}`)
                .setFooter({
                    text: `BLACKLINE Ticket #${ticket.id}`
                })
                .setTimestamp();

            const reviewButtons = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId(`review_approve:${ticket.id}`)
                        .setLabel("Exchange Successful")
                        .setStyle(ButtonStyle.Success),

                    new ButtonBuilder()
                        .setCustomId(`review_reject:${ticket.id}`)
                        .setLabel("Exchange Failed")
                        .setStyle(ButtonStyle.Danger)
                );

            reviewMessage = await reviewChannel.send({
                content: `<@&${config.roles.moderator}>`,
                embeds: [evidenceEmbed],
                files: [
                    {
                        attachment: attachment.url,
                        name: fileName
                    }
                ],
                components: [reviewButtons],
                allowedMentions: {
                    roles: [config.roles.moderator]
                }
            });

            const savedAttachment = reviewMessage.attachments.first();

            if (savedAttachment) {
                await connection.execute(
                    `UPDATE transaction_evidence
                     SET attachment_url = ?
                     WHERE ticket_id = ?
                     ORDER BY id DESC
                     LIMIT 1`,
                    [savedAttachment.url, ticket.id]
                );
            }

            await connection.commit();
            committed = true;

            await interaction.channel.send({
                content:
                    "Screenshot evidence has been submitted to the moderator review channel. Please wait for the review decision."
            });

            return interaction.editReply({
                content:
                    "Your screenshot has been submitted successfully. Moderators can now review the exchange in #deals-review."
            });

        } catch (error) {
            if (connection && !committed) {
                await connection.rollback().catch(() => {});
            }

            if (reviewMessage && !committed) {
                await reviewMessage.delete().catch(() => {});
            }

            console.error("Evidence submission error:", error);

            return interaction.editReply({
    content: error.message.startsWith("This command") ||
        error.message.startsWith("Only the buyer") ||
        error.message.startsWith("Evidence cannot")
        ? error.message
        : "An error occurred while submitting evidence. Please contact a moderator if the problem continues."
});

        } finally {
            if (connection) {
                connection.release();
            }
        }
    }
};
