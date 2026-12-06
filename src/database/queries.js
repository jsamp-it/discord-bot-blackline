
const db = require("./connection");

// Get all active products
async function getProducts() {
    const [rows] = await db.execute(
        `SELECT * FROM products
         WHERE is_active = TRUE
         ORDER BY name ASC`
    );

    return rows;
}

// Get a product by its ID
async function getProductById(productId) {
    const [rows] = await db.execute(
        `SELECT * FROM products WHERE id = ?`,
        [productId]
    );

    return rows[0] || null;
}

// Get a dealer's inventory
async function getDealerInventory(dealerId) {
    const [rows] = await db.execute(
        `SELECT
            p.id AS product_id,
            p.name,
            di.quantity,
            di.reserved_quantity
         FROM dealer_inventory di
         JOIN products p ON p.id = di.product_id
         WHERE di.dealer_id = ?
         ORDER BY p.name ASC`,
        [dealerId]
    );

    return rows;
}

module.exports = {
    getProducts,
    getProductById,
    getDealerInventory
};
