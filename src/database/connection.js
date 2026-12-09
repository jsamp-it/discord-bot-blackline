

const mysql = require("mysql2/promise");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const poolConfig = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,

    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,

    allowPublicKeyRetrieval: true
};

// Enable TLS when connecting to TiDB Cloud.
if (process.env.DB_SSL === "true") {
    poolConfig.ssl = {
        ca: fs.readFileSync(
            path.join(__dirname, "../../certs/isrgrootx1.pem"),
            "utf8"
        ),
        rejectUnauthorized: true
    };
}

const pool = mysql.createPool(poolConfig);

module.exports = pool;
