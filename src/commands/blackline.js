
const { SlashCommandBuilder } = require("discord.js");
const config = require("../config");
const { isModerator } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("blackline")
        .setDescription("BLACKLINE system administration.")
        .addSubcommand(subcommand =>
            subcommand
                .setName("status")
                .setDescription("Check BLACKLINE configuration.")
        ),

    async execute(interaction) {
        // Only moderators can use this command.
        if (!isModerator(interaction.member)) {
            return interaction.reply({
                content: "You are not authorized to use BLACKLINE administration.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        const guild = interaction.guild;

        const roleChecks = [
            ["Moderator Role", config.roles.moderator],
            ["Dealer Role", config.roles.dealer]
        ];

        const channelChecks = [
            ["Dealer Channel", config.channels.dealers],
            ["Market Channel", config.channels.market],
            ["Reviews Channel", config.channels.reviews],
            ["Logs Channel", config.channels.logs],
            ["Tickets Category", config.channels.ticketsCategory]
        ];

        const roleResults = await Promise.all(
            roleChecks.map(async ([name, id]) => {
                const role = await guild.roles.fetch(id).catch(() => null);
                return `${role ? "✅" : "❌"} ${name}`;
            })
        );

        const channelResults = await Promise.all(
            channelChecks.map(async ([name, id]) => {
                const channel = await guild.channels.fetch(id).catch(() => null);
                return `${channel ? "✅" : "❌"} ${name}`;
            })
        );

        await interaction.editReply({
            content: [
                "**BLACKLINE SYSTEM STATUS**",
                "",
                "**Roles**",
                ...roleResults,
                "",
                "**Channels**",
                ...channelResults,
                "",
                "Currency provider: UnbelievaBoat"
            ].join("\n")
        });
    }
};
