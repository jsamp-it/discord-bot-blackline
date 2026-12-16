const db = require("./database/connection");
const { updateGoldBarMarketMessage } = require("./utils/stockMarket");
const { recoverGoldBarSales } = require("./utils/goldBarSales");


const {
    initializeGoldBarMarketBaseline,
    updateGoldBarMarketPrice
} = require("./utils/goldBarMarketEngine");

const {
    log,
    setDiscordClient
} = require("./utils/logger");

require("dotenv").config();
process.on("uncaughtException", error => {
    console.error("Uncaught exception:", error);
    process.exit(1);
});

process.on("unhandledRejection", reason => {
    console.error("Unhandled promise rejection:", reason);
    process.exit(1);
});

const {
    Client,
    GatewayIntentBits
} = require("discord.js");

const fs = require("node:fs");
const path = require("node:path");

const client = new Client({
    intents: [GatewayIntentBits.Guilds]
});

client.commands = new Map();

const commandsPath = path.join(__dirname, "commands");

const commandFiles = fs.readdirSync(commandsPath)
    .filter(file => file.endsWith(".js"));

for (const file of commandFiles) {
    const command = require(path.join(commandsPath, file));
    client.commands.set(command.data.name, command);
}

let goldBarMarketTimerStarted = false;

function scheduleGoldBarMarketUpdate() {
    const minimumDelay = 5 * 60 * 1000;
    const maximumDelay = 10 * 60 * 1000;

    const delay = Math.floor(
        Math.random() * (maximumDelay - minimumDelay + 1)
    ) + minimumDelay;

    console.log(
        `Next Gold Bar market update in ${Math.round(delay / 60000)} minutes.`
    );

    setTimeout(async () => {
        try {
            const result = await updateGoldBarMarketPrice();

            console.log("Gold Bar market cycle completed:", result);

            await updateGoldBarMarketMessage(client);
        } catch (error) {
            console.error("Gold Bar market update failed:", error);
        } finally {
            scheduleGoldBarMarketUpdate();
        }
    }, delay);
}

function startGoldBarMarketTimer() {
    if (goldBarMarketTimerStarted) {
        return;
    }

    goldBarMarketTimerStarted = true;

    console.log("Gold Bar automatic market timer started.");

    scheduleGoldBarMarketUpdate();
}

client.once("clientReady", async () => {
    setDiscordClient(client);

    console.log("--------------------------------");
    console.log("       BLACKLINE ONLINE");
    console.log("--------------------------------");
    console.log(`Logged in as ${client.user.tag}`);
    console.log(`Loaded ${client.commands.size} commands`);
    console.log("--------------------------------");

    try {
    await updateGoldBarMarketMessage(client);
} catch (error) {
    console.error("Gold Bar stock market initialization failed:", error);
}

startGoldBarMarketTimer();
});

client.on("interactionCreate", async interaction => {

    let interactionType = "OTHER";
    let action = "INTERACTION_OTHER";
    let component = null;

    if (interaction.isChatInputCommand()) {
        interactionType = "SLASH_COMMAND";
        action = "COMMAND_USED";
    } else if (interaction.isButton()) {
        interactionType = "BUTTON";
        action = "BUTTON_USED";
        component = interaction.customId.split(/[:_]/)[0];
    } else if (interaction.isStringSelectMenu()) {
        interactionType = "DROPDOWN";
        action = "DROPDOWN_USED";
        component = interaction.customId.split(/[:_]/)[0];
    } else if (interaction.isModalSubmit()) {
        interactionType = "MODAL";
        action = "MODAL_SUBMITTED";
        component = interaction.customId.split(/[:_]/)[0];
    }

    // Logging must never interrupt normal interaction processing.
    log({
        actorId: interaction.user.id,
        action,
        targetType: "guild",
        targetId: interaction.guildId,
        details: {
            interactionType,
            command: interaction.commandName || null,
            component,
            channelId: interaction.channelId
        }
    }).catch(error => {
        console.error("[LOGGER] Interaction logging failed:", error);
    });

        try {
        // Handle slash commands
        if (interaction.isChatInputCommand()) {
            const command = client.commands.get(
                interaction.commandName
            );

            if (!command) return;

            await command.execute(interaction);
            return;
        }
        if (interaction.isButton()) {

                        // Purchase cancellation buttons
            if (
                interaction.customId.startsWith("purchase_cancel_buyer:") ||
                interaction.customId.startsWith("purchase_cancel_dealer:")
            ) {
                const buyCommand = client.commands.get("buy");

                if (buyCommand?.handleButton) {
                    await buyCommand.handleButton(interaction);
                }

                return;
            }

                        // Gold Bar quick-sell buttons
            if (interaction.customId.startsWith("goldbar:")) {
                const inventoryCommand = client.commands.get("inventory");

                if (inventoryCommand?.handleButton) {
                    await inventoryCommand.handleButton(interaction);
                }

                return;
            }

            // Stock purchase buttons
            if (
                interaction.customId.startsWith("stock_confirm:") ||
                interaction.customId.startsWith("stock_cancel:")
            ) {
                const stockCommand = client.commands.get("stock");

                if (stockCommand?.handleButton) {
                    await stockCommand.handleButton(interaction);
                }

                return;
            }

            // Moderator review buttons
            if (
                interaction.customId.startsWith("review_approve:") ||
                interaction.customId.startsWith("review_reject:")
            ) {
                const reviewCommand = client.commands.get("review");

                if (reviewCommand?.handleButton) {
                    await reviewCommand.handleButton(interaction);
                }

                return;
            }

            // Listing manager buttons
            if (
                interaction.customId.startsWith("listing_")
            ) {
                const listingCommand = client.commands.get("listing");

                if (listingCommand?.handleButton) {
                    await listingCommand.handleButton(interaction);
                }

                return;
            }

            // Marketplace pagination buttons
if (interaction.customId.startsWith("market_")) {
    console.log("Marketplace button received:", interaction.customId);

    const marketCommand = client.commands.get("market");

    if (marketCommand?.handleButton) {
        await marketCommand.handleButton(interaction);
    } else {
        console.error("Marketplace command or handleButton not found.");
    }

    return;
}

                        // Product management buttons
            if (interaction.customId.startsWith("product_")) {
                const productCommand = client.commands.get("product");

                if (productCommand?.handleButton) {
                    await productCommand.handleButton(interaction);
                }

                return;
            }
        }



        // Handle listing and product dropdown selections
        if (interaction.isStringSelectMenu()) {
            // Listing dropdown selections
            if (interaction.customId.startsWith("listing_")) {
                const listingCommand = client.commands.get("listing");

                if (listingCommand?.handleSelectMenu) {
                    await listingCommand.handleSelectMenu(interaction);
                }

                return;
            }

            // Product dropdown selections
            if (interaction.customId.startsWith("product_")) {
                const productCommand = client.commands.get("product");

                if (productCommand?.handleSelectMenu) {
                    await productCommand.handleSelectMenu(interaction);
                }

                return;
            }
        }


        // Handle listing modal submissions
        if (interaction.isModalSubmit()) {
                if (interaction.customId.startsWith("goldbar:")) {
        const inventoryCommand = client.commands.get("inventory");

        if (inventoryCommand?.handleModalSubmit) {
            await inventoryCommand.handleModalSubmit(interaction);
        }

        return;
    }
    if (interaction.customId.startsWith("listing_")) {
        const listingCommand = client.commands.get("listing");

        if (listingCommand?.handleModalSubmit) {
            await listingCommand.handleModalSubmit(interaction);
        }

        return;
    }

    if (interaction.customId.startsWith("product_")) {
        const productCommand = client.commands.get("product");

       if (productCommand?.handleModalSubmit) {
    console.log("PRODUCT MODAL ROUTING:", interaction.customId);
    await productCommand.handleModalSubmit(interaction);
}

        return;
    }
}


    } catch (error) {
        console.error("Interaction error:", error);

        const message = {
            content: "An unexpected error occurred while processing your request.",
            ephemeral: true
        };

        if (interaction.deferred || interaction.replied) {
            await interaction.followUp(message).catch(console.error);
        } else {
            await interaction.reply(message).catch(console.error);
        }
    }
});

async function recoverStockPurchases() {
    console.log("Checking unfinished stock purchases...");

    const [notAttempted] = await db.execute(
        `UPDATE stock_purchases
         SET status = 'failed'
         WHERE status = 'processing'
           AND payment_started_at IS NULL`
    );

    const [uncertain] = await db.execute(
        `UPDATE stock_purchases
         SET status = 'needs_review'
         WHERE status = 'processing'
           AND payment_started_at IS NOT NULL`
    );

    console.log(
        `${notAttempted.affectedRows} unfinished stock purchases marked as failed.`
    );

    console.log(
        `${uncertain.affectedRows} stock purchases require manual review.`
    );
}


async function recoverPurchaseTransactions() {
    console.log("Checking unfinished purchase transactions...");

    // No payment attempt was recorded: safe to return to pending review.
    const [notAttempted] = await db.execute(
        `UPDATE transactions
         SET status = 'pending_review',
             error_message = 'Bot restarted before buyer payment was attempted. Safe to review again.'
         WHERE status = 'processing'
           AND buyer_payment_started_at IS NULL
           AND buyer_payment_response IS NULL
           AND dealer_payment_started_at IS NULL
           AND dealer_payment_response IS NULL`
    );

    // Any remaining processing transaction may involve a completed payment.
    const [uncertain] = await db.execute(
        `UPDATE transactions
         SET status = 'needs_review',
             error_message = 'Bot restarted during purchase processing. Check both UnbelievaBoat balances and transaction histories. Do not retry payments.'
         WHERE status = 'processing'`
    );

    console.log(
        `Returned ${notAttempted.affectedRows} transactions to pending review.`
    );

    console.log(
        `${uncertain.affectedRows} purchase transactions require manual review.`
    );
}

recoverStockPurchases()
    .then(() => recoverPurchaseTransactions())
    .then(() => initializeGoldBarMarketBaseline())
    .then(() => recoverGoldBarSales())
    .then(() => client.login(process.env.DISCORD_TOKEN))
    .catch(error => {
        console.error("Purchase recovery failed:", error);
        process.exit(1);
    });


