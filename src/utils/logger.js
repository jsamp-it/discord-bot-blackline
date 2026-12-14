
const db = require("../database/connection");
const config = require("../config");

let discordClient = null;

function setDiscordClient(client) {
    discordClient = client;
}

async function notifyExistingLog({
    logId,
    actorId = null,
    action,
    targetType = null,
    targetId = null,
    details = {}
}) {
    if (!discordClient) {
        console.error("[LOGGER] Discord client is not available.");
        return;
    }

    try {
        const channel = await discordClient.channels.fetch(
            config.channels.logs
        );

        if (!channel || !channel.isTextBased()) {
            throw new Error("Configured logs channel is unavailable.");
        }

        await channel.send({
            embeds: [{
                color: 0x2B2D31,
                title: `BLACKLINE LOG: ${action}`,
                fields: [
                    {
                        name: "Log ID",
                        value: String(logId),
                        inline: true
                    },
                    {
                        name: "Actor",
                        value: actorId ? `<@${actorId}>` : "System",
                        inline: true
                    },
                    {
                        name: "Target",
                        value: targetType
                            ? `${targetType}: ${targetId ?? "N/A"}`
                            : "N/A",
                        inline: true
                    },
                    {
                        name: "Details",
                        value: formatDetails(details)
                    }
                ],
                timestamp: new Date().toISOString(),
                footer: {
                    text: "BLACKLINE Centralized Logging"
                }
            }]
        });
    } catch (error) {
        console.error(
            `[LOGGER] Discord notification failed for log #${logId}:`,
            error.message
        );
    }
}

async function log({
    actorId = null,
    action,
    targetType = null,
    targetId = null,
    details = {},
    notify = false
}) {
    if (!action || typeof action !== "string") {
        throw new Error("Logger requires a valid action.");
    }

    const [result] = await db.execute(
        `INSERT INTO audit_logs
            (actor_id, action, target_type, target_id, details)
         VALUES (?, ?, ?, ?, ?)`,
        [
            actorId ? String(actorId) : null,
            action,
            targetType,
            targetId !== null ? String(targetId) : null,
            JSON.stringify(details)
        ]
    );

    const logId = result.insertId;

    if (notify) {
        await notifyExistingLog({
            logId,
            actorId,
            action,
            targetType,
            targetId,
            details
        });
    }

    return logId;
}

function formatDetails(details) {
    const text = Object.entries(details)
        .map(([key, value]) => {
            let formatted;

            if (value === null || value === undefined) {
                formatted = "N/A";
            } else if (typeof value === "object") {
                formatted = JSON.stringify(value);
            } else {
                formatted = String(value);
            }

            return `**${key}:** ${formatted}`;
        })
        .join("\n");

    return text.slice(0, 1000) || "No additional details.";
}

module.exports = {
    log,
    notifyExistingLog,
    setDiscordClient
};
