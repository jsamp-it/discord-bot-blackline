
-- BLACKLINE Gold Bar Market Migration
-- Creates historical candlestick storage and duplicate-event protection.

CREATE TABLE IF NOT EXISTS gold_bar_market_candles (
    candle_start DATETIME NOT NULL,
    open_price BIGINT UNSIGNED NOT NULL,
    high_price BIGINT UNSIGNED NOT NULL,
    low_price BIGINT UNSIGNED NOT NULL,
    close_price BIGINT UNSIGNED NOT NULL,
    buy_volume BIGINT UNSIGNED NOT NULL DEFAULT 0,
    sell_volume BIGINT UNSIGNED NOT NULL DEFAULT 0,
    event_count INT UNSIGNED NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (candle_start)
);

CREATE TABLE IF NOT EXISTS gold_bar_market_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    source_type VARCHAR(32) NOT NULL,
    source_id BIGINT UNSIGNED NOT NULL,
    market_side ENUM('buy', 'sell') NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    unit_price BIGINT UNSIGNED NOT NULL,
    source_created_at DATETIME DEFAULT NULL,
    processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    price_processed_at DATETIME DEFAULT NULL,

    PRIMARY KEY (id),
    UNIQUE KEY unique_market_source (source_type, source_id),
    KEY idx_market_events_processed (processed_at),
    KEY idx_market_price_pending (price_processed_at, id)
);

CREATE TABLE IF NOT EXISTS gold_bar_market_metadata (
    state_key VARCHAR(50) NOT NULL,
    state_value VARCHAR(255) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (state_key)
);