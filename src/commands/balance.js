
const { SlashCommandBuilder } = require("discord.js");
const config = require("../config");
const { getUserBalance } = require("../utils/unbelievaboat");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("balance")
        .setDescription("Check your UnbelievaBoat balance.")
        .addUserOption(option =>
            option
                .setName("user")
                .setDescription("Player whose balance you want to check.")
                .setRequired(false)
        ),

    async execute(interaction) {
        const target = interaction.options.getUser("user") || interaction.user;

        await interaction.deferReply({ ephemeral: true });

        try {
            const balance = await getUserBalance(
                interaction.guildId,
                target.id
            );

            await interaction.editReply({
                content: [
                    "**BLACKLINE SYSTEMS**",
                    `Player: ${target.username}`,
                    `UnbelievaBoat Balance: ${balance.cash ?? "Unknown"}`,
                    `Bank: ${balance.bank ?? "Unknown"}`
                ].join("\n")
            });
        } catch (error) {
            await interaction.editReply({
                content: error.message
            });
        }
    }
};
