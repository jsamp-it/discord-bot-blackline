
const db = require("./connection");

async function testConnection() {
    try {
        const [rows] = await db.query(
            "SELECT DATABASE() AS databaseName, VERSION() AS mysqlVersion"
        );

        console.log("--------------------------------");
        console.log("     BLACKLINE DATABASE");
        console.log("--------------------------------");
        console.log("Connection: SUCCESS");
        console.log("Database:", rows[0].databaseName);
        console.log("MySQL Version:", rows[0].mysqlVersion);
        console.log("--------------------------------");

    } catch (error) {
        console.error("Database connection failed:");
        console.error(error.message);
    } finally {
        await db.end();
    }
}

testConnection();
