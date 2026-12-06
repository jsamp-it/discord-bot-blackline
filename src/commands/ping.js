

const { SlashCommandBuilder } = require("discord.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check BLACKLINE's connection status."),

    async execute(interaction) {
        const sent = await interaction.reply({
            content: "**BLACKLINE SYSTEMS**\nPong! 🏓\nChecking latency...",
            ephemeral: true,
            fetchReply: true
        });

        const latency = sent.createdTimestamp - interaction.createdTimestamp;

        await interaction.editReply({
            content: `**BLACKLINE SYSTEMS**\nPong! 🏓\nLatency: ${latency}ms`
        });
    }
};
