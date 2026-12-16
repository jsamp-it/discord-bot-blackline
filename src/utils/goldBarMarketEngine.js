
async function initializeGoldBarMarketBaseline() {
    const db = require("../database/connection");
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Create a permanent lock row for baseline initialization.
        await connection.execute(
            `INSERT IGNORE INTO gold_bar_market_metadata
                (state_key, state_value)
             VALUES ('market_baseline_lock', '1')`
        );

        // Lock the row so another initializer must wait.
        await connection.execute(
            `SELECT state_value
             FROM gold_bar_market_metadata
             WHERE state_key = 'market_baseline_lock'
             FOR UPDATE`
        );

        const [existing] = await connection.execute(
            `SELECT state_key
             FROM gold_bar_market_metadata
             WHERE state_key IN (
                 'baseline_purchase_id',
                 'baseline_sale_id'
             )`
        );

        const hasPurchaseBaseline = existing.some(
            row => row.state_key === "baseline_purchase_id"
        );

        const hasSaleBaseline = existing.some(
            row => row.state_key === "baseline_sale_id"
        );

        if (hasPurchaseBaseline && hasSaleBaseline) {
            await connection.commit();
            console.log("Gold Bar market baseline already initialized.");
            return;
        }

        if (hasPurchaseBaseline || hasSaleBaseline) {
            throw new Error(
                "Incomplete Gold Bar market baseline. Manual review required."
            );
        }

        const [[purchase]] = await connection.execute(
            `SELECT COALESCE(MAX(id), 0) AS last_id
             FROM transactions`
        );

        const [[sale]] = await connection.execute(
            `SELECT COALESCE(MAX(id), 0) AS last_id
             FROM gold_bar_sales`
        );

        await connection.execute(
            `INSERT INTO gold_bar_market_metadata
                (state_key, state_value)
             VALUES
                ('baseline_purchase_id', ?),
                ('baseline_sale_id', ?),
                ('market_baseline_completed', '1')`,
            [
                String(purchase.last_id),
                String(sale.last_id)
            ]
        );

        await connection.commit();

        console.log(
            "Gold Bar market historical baseline initialized:",
            {
                purchaseId: purchase.last_id,
                saleId: sale.last_id
            }
        );
    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}


async function recordGoldBarMarketEvent(
    connection,
    {
        sourceType,
        sourceId,
        marketSide,
        quantity,
        unitPrice,
        sourceCreatedAt = null
    }
) {
    if (!["purchase", "sale"].includes(sourceType)) {
        throw new Error("Invalid Gold Bar market event source type.");
    }

    if (!["buy", "sell"].includes(marketSide)) {
        throw new Error("Invalid Gold Bar market side.");
    }

    if (
    (sourceType === "purchase" && marketSide !== "buy") ||
    (sourceType === "sale" && marketSide !== "sell")
) {
    throw new Error(
        "Gold Bar market event source and market side do not match."
    );
}

    if (
        !Number.isSafeInteger(Number(sourceId)) ||
        Number(sourceId) <= 0 ||
        !Number.isSafeInteger(Number(quantity)) ||
        Number(quantity) <= 0 ||
        !Number.isSafeInteger(Number(unitPrice)) ||
        Number(unitPrice) <= 0
    ) {
        throw new Error("Invalid Gold Bar market event data.");
    }

    const baselineKey = sourceType === "purchase"
        ? "baseline_purchase_id"
        : "baseline_sale_id";

    const [[baseline]] = await connection.execute(
        `SELECT state_value
         FROM gold_bar_market_metadata
         WHERE state_key = ?
         LIMIT 1`,
        [baselineKey]
    );

    if (!baseline) {
        throw new Error(
            "Gold Bar market baseline has not been initialized."
        );
    }

    // Historical records must never affect live market activity.
    if (Number(sourceId) <= Number(baseline.state_value)) {
        return false;
    }

    const [result] = await connection.execute(
        `INSERT IGNORE INTO gold_bar_market_events
            (source_type, source_id, market_side, quantity,
             unit_price, source_created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
            sourceType,
            Number(sourceId),
            marketSide,
            Number(quantity),
            Number(unitPrice),
            sourceCreatedAt
        ]
    );

    return result.affectedRows === 1;
}


async function updateGoldBarMarketPrice() {
    const db = require("../database/connection");

    const MIN_PRICE = 100000;
    const MAX_PRICE = 1000000;
    const MAX_CHANGE = 0.02;

    // Market behavior settings.
    const LIQUIDITY_SCALE = 100;
    const MAX_TRADE_INFLUENCE = 20;
    const MAX_PRESSURE = 0.015;
    const MAX_RANDOM_SENTIMENT = 0.003;

    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Lock the Gold Bar product so market updates cannot overlap.
        const [[product]] = await connection.execute(
            `SELECT current_market_price
             FROM products
             WHERE id = 6 AND name = 'Gold Bar'
             FOR UPDATE`
        );

        if (!product || product.current_market_price === null) {
            throw new Error("Gold Bar market price is unavailable.");
        }

        const previousPrice = Number(product.current_market_price);

        if (
            !Number.isSafeInteger(previousPrice) ||
            previousPrice < MIN_PRICE ||
            previousPrice > MAX_PRICE
        ) {
            throw new Error("Gold Bar market price is outside valid limits.");
        }

                // Read unprocessed trades after the historical baseline.
        // Lock rows to prevent concurrent processing.
        const [[purchaseBaseline]] = await connection.execute(
            `SELECT state_value
             FROM gold_bar_market_metadata
             WHERE state_key = 'baseline_purchase_id'
             LIMIT 1`
        );

        const [[saleBaseline]] = await connection.execute(
            `SELECT state_value
             FROM gold_bar_market_metadata
             WHERE state_key = 'baseline_sale_id'
             LIMIT 1`
        );

        if (!purchaseBaseline || !saleBaseline) {
            throw new Error(
                "Gold Bar market baseline has not been initialized."
            );
        }

        const [events] = await connection.execute(
            `SELECT id, source_type, source_id, market_side, quantity
             FROM gold_bar_market_events
             WHERE price_processed_at IS NULL
               AND (
                   (source_type = 'purchase' AND source_id > ?)
                   OR
                   (source_type = 'sale' AND source_id > ?)
               )
             ORDER BY id ASC
             LIMIT 1000
             FOR UPDATE`,
            [
                purchaseBaseline.state_value,
                saleBaseline.state_value
            ]
        );

        let buyVolume = 0;
        let sellVolume = 0;

        for (const event of events) {
            const quantity = Number(event.quantity);

            if (!Number.isSafeInteger(quantity) || quantity <= 0) {
                throw new Error(
                    `Invalid quantity in market event #${event.id}.`
                );
            }

            if (event.market_side === "buy") {
                buyVolume += quantity;
            } else if (event.market_side === "sell") {
                sellVolume += quantity;
            } else {
                throw new Error(
                    `Invalid market side in event #${event.id}.`
                );
            }

            if (
                !Number.isSafeInteger(buyVolume) ||
                !Number.isSafeInteger(sellVolume)
            ) {
                throw new Error(
                    "Gold Bar market volume exceeded safe integer limits."
                );
            }
        }

        // Calculate influence from total market volume.
        // Splitting trades will not increase their combined influence.
        const buyInfluence = Math.min(
            Math.sqrt(buyVolume),
            MAX_TRADE_INFLUENCE
        );

        const sellInfluence = Math.min(
            Math.sqrt(sellVolume),
            MAX_TRADE_INFLUENCE
        );

        const signedInfluence = buyInfluence - sellInfluence;


        // Convert net buying/selling pressure into a bounded movement.
        const pressureRatio = Math.tanh(
            signedInfluence / LIQUIDITY_SCALE
        );

        const pressureChange = pressureRatio * MAX_PRESSURE;

        // Read previous market momentum.
        const [[momentumRow]] = await connection.execute(
            `SELECT state_value
             FROM gold_bar_market_metadata
             WHERE state_key = 'market_momentum'
             LIMIT 1`
        );

        const previousMomentum = momentumRow
            ? Number(momentumRow.state_value)
            : 0;

        if (!Number.isFinite(previousMomentum)) {
            throw new Error("Invalid Gold Bar market momentum.");
        }

        // Small random market sentiment and controlled momentum.
        const randomSentiment =
            (Math.random() * 2 - 1) * MAX_RANDOM_SENTIMENT;

        const momentumInfluence = previousMomentum * 0.25;

        let priceChange =
            pressureChange +
            randomSentiment +
            momentumInfluence;

        // Strictly limit each update to +/- 2%.
        priceChange = Math.max(
            -MAX_CHANGE,
            Math.min(MAX_CHANGE, priceChange)
        );

        const proposedPrice = Math.round(
            previousPrice * (1 + priceChange)
        );

        const newPrice = Math.max(
            MIN_PRICE,
            Math.min(MAX_PRICE, proposedPrice)
        );

        const actualChange = (newPrice - previousPrice) / previousPrice;

        // Keep a smaller portion of the previous movement as momentum.
        const newMomentum = Math.max(
            -0.005,
            Math.min(0.005, actualChange * 0.35)
        );

        // Save the new market price.
        await connection.execute(
            `UPDATE products
             SET current_market_price = ?
             WHERE id = 6 AND name = 'Gold Bar'`,
            [newPrice]
        );

        // Store momentum for the next market update.
        await connection.execute(
            `INSERT INTO gold_bar_market_metadata
                (state_key, state_value)
             VALUES ('market_momentum', ?)
             ON DUPLICATE KEY UPDATE
                state_value = VALUES(state_value)`,
            [String(newMomentum)]
        );

        // Create or update the current 30-minute UTC candle.
        const now = new Date();
        now.setUTCMinutes(
            Math.floor(now.getUTCMinutes() / 30) * 30,
            0,
            0
        );

        const candleStart = now
            .toISOString()
            .slice(0, 19)
            .replace("T", " ");

        await connection.execute(
            `INSERT INTO gold_bar_market_candles
                (candle_start, open_price, high_price, low_price,
                 close_price, buy_volume, sell_volume, event_count)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                high_price = GREATEST(high_price, VALUES(high_price)),
                low_price = LEAST(low_price, VALUES(low_price)),
                close_price = VALUES(close_price),
                buy_volume = buy_volume + VALUES(buy_volume),
                sell_volume = sell_volume + VALUES(sell_volume),
                event_count = event_count + VALUES(event_count)`,
            [
                candleStart,
                previousPrice,
                Math.max(previousPrice, newPrice),
                Math.min(previousPrice, newPrice),
                newPrice,
                buyVolume,
                sellVolume,
                events.length
            ]
        );

        // Mark trades as processed only after all market updates succeed.
        if (events.length > 0) {
            const eventIds = events.map(event => event.id);
            const placeholders = eventIds.map(() => "?").join(", ");

            const [processed] = await connection.execute(
                `UPDATE gold_bar_market_events
                 SET price_processed_at = UTC_TIMESTAMP()
                 WHERE price_processed_at IS NULL
                   AND id IN (${placeholders})`,
                eventIds
            );

            if (processed.affectedRows !== events.length) {
                throw new Error(
                    "Not all Gold Bar market events were processed."
                );
            }
        }

        await connection.commit();

        const result = {
            previousPrice,
            newPrice,
            changePercent: Number((actualChange * 100).toFixed(3)),
            processedEvents: events.length,
            buyVolume,
            sellVolume
        };

        console.log("Gold Bar market price updated:", result);

        return result;
    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}


module.exports = {
    initializeGoldBarMarketBaseline,
    recordGoldBarMarketEvent,
    updateGoldBarMarketPrice
};
