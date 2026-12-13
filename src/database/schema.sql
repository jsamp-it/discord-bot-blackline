
USE blackline;

-- 1. PRODUCTS
CREATE TABLE IF NOT EXISTS products (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    system_price BIGINT UNSIGNED NOT NULL,
current_market_price BIGINT UNSIGNED NULL,
is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. DEALER INVENTORY
CREATE TABLE IF NOT EXISTS dealer_inventory (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    dealer_id VARCHAR(20) NOT NULL,
    product_id INT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL DEFAULT 0,
    reserved_quantity INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY unique_dealer_product (dealer_id, product_id),

    FOREIGN KEY (product_id)
        REFERENCES products(id)
) ENGINE=InnoDB;

-- 3. CUSTOMER INVENTORY
CREATE TABLE IF NOT EXISTS customer_inventory (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id VARCHAR(20) NOT NULL,
    product_id INT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY unique_customer_product (customer_id, product_id),

    FOREIGN KEY (product_id)
        REFERENCES products(id)
) ENGINE=InnoDB;

-- 4. MARKET LISTINGS
CREATE TABLE IF NOT EXISTS market_listings (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    dealer_id VARCHAR(20) NOT NULL,
    product_id INT UNSIGNED NOT NULL,
    total_quantity INT UNSIGNED NOT NULL,
    reserved_quantity INT UNSIGNED NOT NULL DEFAULT 0,
    sold_quantity INT UNSIGNED NOT NULL DEFAULT 0,
    unit_price BIGINT UNSIGNED NOT NULL,
    status ENUM('active', 'sold_out', 'cancelled')
        NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (product_id)
        REFERENCES products(id),

    INDEX idx_listing_status (status),
    INDEX idx_listing_dealer (dealer_id)
) ENGINE=InnoDB;

-- 5. PURCHASE TICKETS
CREATE TABLE IF NOT EXISTS purchase_tickets (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    discord_channel_id VARCHAR(20) NOT NULL UNIQUE,
    listing_id INT UNSIGNED NOT NULL,
    buyer_id VARCHAR(20) NOT NULL,
    dealer_id VARCHAR(20) NOT NULL,
    product_id INT UNSIGNED NOT NULL,

    quantity INT UNSIGNED NOT NULL,
    unit_price BIGINT UNSIGNED NOT NULL,
    total_price BIGINT UNSIGNED NOT NULL,

    status ENUM(
        'open',
        'awaiting_review',
        'approved',
        'rejected',
        'cancelled'
    ) NOT NULL DEFAULT 'open',

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (listing_id)
        REFERENCES market_listings(id),

    FOREIGN KEY (product_id)
        REFERENCES products(id),

    INDEX idx_ticket_buyer (buyer_id),
    INDEX idx_ticket_dealer (dealer_id),
    INDEX idx_ticket_status (status)
) ENGINE=InnoDB;

-- 6. TRANSACTIONS
CREATE TABLE IF NOT EXISTS transactions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT UNSIGNED NOT NULL UNIQUE,

    buyer_id VARCHAR(20) NOT NULL,
    dealer_id VARCHAR(20) NOT NULL,
    moderator_id VARCHAR(20),

    total_amount BIGINT UNSIGNED NOT NULL,

    status ENUM(
        'pending_review',
        'processing',
        'approved',
        'rejected',
        'payment_failed',
        'needs_review'
    ) NOT NULL DEFAULT 'pending_review',

    reviewed_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    buyer_payment_started_at DATETIME DEFAULT NULL,
    buyer_payment_response JSON DEFAULT NULL,
    dealer_payment_started_at DATETIME DEFAULT NULL,
    dealer_payment_response JSON DEFAULT NULL,
    error_message TEXT,

    FOREIGN KEY (ticket_id)
        REFERENCES purchase_tickets(id),

    INDEX idx_transaction_status (status)
) ENGINE=InnoDB;

-- 7. TRANSACTION EVIDENCE
CREATE TABLE IF NOT EXISTS transaction_evidence (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT UNSIGNED NOT NULL,
    submitted_by VARCHAR(20) NOT NULL,
    discord_attachment_id VARCHAR(30) NOT NULL,
    attachment_url TEXT NOT NULL,
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (ticket_id)
        REFERENCES purchase_tickets(id)
) ENGINE=InnoDB;

-- 8. AUDIT LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    actor_id VARCHAR(20),
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(50),
    target_id VARCHAR(50),
    details JSON,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_audit_actor (actor_id),
    INDEX idx_audit_action (action),
    INDEX idx_audit_created (created_at)
) ENGINE=InnoDB;

-- 9. STOCK PURCHASES
CREATE TABLE IF NOT EXISTS stock_purchases (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    discord_interaction_id VARCHAR(30) NOT NULL UNIQUE,
    dealer_id VARCHAR(20) NOT NULL,
    product_id INT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    unit_price BIGINT UNSIGNED NOT NULL,
    total_cost BIGINT UNSIGNED NOT NULL,

    status ENUM(
        'pending',
        'processing',
        'payment_confirmed',
        'completed',
        'failed',
        'needs_review'
    ) NOT NULL DEFAULT 'pending',

    payment_response JSON DEFAULT NULL,
    payment_started_at DATETIME DEFAULT NULL,
    error_message TEXT,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (product_id)
        REFERENCES products(id),

    INDEX idx_stock_dealer (dealer_id),
    INDEX idx_stock_status (status),
    INDEX idx_stock_product (product_id)
) ENGINE=InnoDB;

-- 10. GOLD BAR SALES
CREATE TABLE IF NOT EXISTS gold_bar_sales (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    discord_interaction_id VARCHAR(30) NOT NULL UNIQUE,
    customer_id VARCHAR(20) NOT NULL,
    seller_type ENUM('customer', 'dealer') NOT NULL DEFAULT 'customer',
    product_id INT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    unit_price BIGINT UNSIGNED NOT NULL,
    total_amount BIGINT UNSIGNED NOT NULL,

    status ENUM(
        'processing',
        'payment_confirmed',
        'completed',
        'failed',
        'needs_review'
    ) NOT NULL DEFAULT 'processing',

    payment_started_at DATETIME DEFAULT NULL,
    payment_response JSON DEFAULT NULL,
    inventory_restored_at DATETIME DEFAULT NULL,
    error_message TEXT,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (product_id) REFERENCES products(id),

    INDEX idx_gold_sale_customer (customer_id),
    INDEX idx_gold_sale_status (status)
) ENGINE=InnoDB;


-- 11. STOCK MARKET STATE
CREATE TABLE IF NOT EXISTS stock_market_state (
    state_key VARCHAR(50) PRIMARY KEY,
    channel_id VARCHAR(20) NOT NULL,
    message_id VARCHAR(20) DEFAULT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
