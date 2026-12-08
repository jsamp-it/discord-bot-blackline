# BLACKLINE

**Discord Economy and Marketplace Bot for CPM1 Roleplay**

BLACKLINE is a Discord-based economy and marketplace management bot designed for CPM1 roleplay communities. It provides a centralized system for managing products, dealer inventories, marketplace listings, customer purchases, transaction evidence, and moderator reviews.

BLACKLINE integrates with **UnbelievaBoat** for player cash balances and uses **MySQL** to store its own marketplace and inventory records.

---

## Features

### 1. Product Management

BLACKLINE provides moderators with a product management panel.

Features include:
- Add new products to the catalog.
- Edit existing product information.
- Change product names, descriptions, and system stock prices.
- Deactivate products without permanently deleting them.
- Reactivate previously deactivated products.
- Browse active and inactive products.
- Record product management actions in audit logs.

Products use soft deactivation through the `is_active` field. This preserves existing product references and transaction history.

### 2. Dealer Inventory

Dealers have their own inventory records.

Features include:
- Purchase stock from the BLACKLINE product catalog.
- Track product quantities.
- Maintain reserved quantities.
- View dealer inventory.
- Manage available stock through marketplace listings.

Each dealer's inventory is associated with their Discord user ID.

### 3. Marketplace Listings

Dealers can manage their marketplace listings through the Listing Manager.

The marketplace supports:
- Creating listings.
- Setting listing quantities.
- Setting individual selling prices.
- Editing existing listings.
- Cancelling listings.
- Tracking sold and reserved quantities.
- Browsing active marketplace listings.

Listing statuses:
- `active`
- `sold_out`
- `cancelled`

### 4. Customer Purchases

Customers can browse marketplace listings and purchase available products.

The purchase system uses:
- Listing IDs.
- Product IDs.
- Purchase quantities.
- Unit prices.
- Total purchase amounts.
- Purchase tickets.

A purchase ticket is associated with the buyer, dealer, product, and marketplace listing.

### 5. Purchase Tickets and Evidence

BLACKLINE maintains purchase records through Discord ticket channels.

Features include:
- Purchase ticket creation.
- Buyer and dealer identification.
- Purchase quantity and price records.
- Transaction evidence submission.
- Screenshot attachment storage.
- Purchase status tracking.

Customers can use `/submit-evidence` to submit screenshot evidence associated with a purchase.

### 6. Moderator Transaction Review

Moderators can review purchase transactions through BLACKLINE.

The review system includes:
- Purchase review management.
- Transaction approval.
- Transaction rejection.
- Moderator identification.
- Review timestamps.
- Purchase recovery for transactions with completed payments.

BLACKLINE maintains transaction records in MySQL to help preserve transaction history and support recovery operations.

### 7. UnbelievaBoat Integration

BLACKLINE uses UnbelievaBoat as its external economy provider.

It does not maintain a separate player wallet or independent currency system.

Integration capabilities include:
- Retrieving player cash balances.
- Adding or deducting player cash through the UnbelievaBoat API.
- Associating economy requests with a Discord guild and user.
- Providing reasons for cash adjustments.

Player balances remain managed by UnbelievaBoat. BLACKLINE stores marketplace, inventory, and transaction information separately.

### 8. Audit Logs

BLACKLINE maintains audit logs for important system operations.

The audit log records:
- Actor Discord ID.
- Action performed.
- Target type.
- Target ID.
- Additional JSON details.
- Timestamp.

This provides a record of important administrative and marketplace changes.

---

## Slash Commands

### General Commands

| Command | Description |
|---|---|
| `/ping` | Check BLACKLINE's connection status. |
| `/balance` | Check your UnbelievaBoat balance. |
| `/balance user` | Check another player's balance. |
| `/blackline status` | Check BLACKLINE configuration. |

### Product Management

| Command | Description |
|---|---|
| `/product add` | Open the moderator product management panel. |
| `/product list` | View available catalog products. |

The product management panel provides buttons for:
- Add Product
- Edit Product
- Remove Product
- Browse Products
- Reactivate Product

Product management is restricted to moderators.

### Dealer Commands

| Command | Description |
|---|---|
| `/stock buy` | Purchase stock from BLACKLINE. |
| `/inventory` | View your inventory. |
| `/listing` | Open the dealer Listing Manager. |

### Marketplace Commands

| Command | Description |
|---|---|
| `/market` | Browse active marketplace listings. |
| `/buy` | Purchase products from a marketplace listing. |

### Transaction Commands

| Command | Description |
|---|---|
| `/submit-evidence` | Submit screenshot evidence for a purchase ticket. |
| `/review` | Manage purchase transaction reviews. |
| `/review recover` | Recover a purchase with completed payments. |

Command availability and permissions depend on the configured Discord roles.

---

## How BLACKLINE Works

### Product and Stock Management

1. A moderator adds products to the BLACKLINE catalog.
2. Each product receives a unique product ID and system stock price.
3. Dealers use `/stock buy` to purchase available stock.
4. Purchased quantities are recorded in dealer inventory.
5. Dealers can use the Listing Manager to create marketplace listings.

### Marketplace Purchase Workflow

1. A customer browses active listings using `/market`.
2. The customer selects a listing ID.
3. The customer uses `/buy` and specifies the desired quantity.
4. BLACKLINE records the purchase and associated ticket information.
5. A purchase ticket is associated with the buyer and dealer.
6. The customer submits transaction evidence using `/submit-evidence`.
7. The transaction becomes available for moderator review.
8. A moderator reviews the purchase and processes the appropriate review action.
9. BLACKLINE maintains the resulting transaction and inventory records.

### Economy Integration

UnbelievaBoat is the source of truth for player cash balances.

BLACKLINE uses the UnbelievaBoat API for balance retrieval and cash adjustments. It does not create a separate currency or wallet.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | JavaScript runtime |
| Discord.js v14 | Discord bot framework |
| MySQL | Database management |
| mysql2 | MySQL database driver |
| Axios | HTTP requests to external APIs |
| dotenv | Environment variable management |
| UnbelievaBoat API | Player economy integration |
| Render | Cloud hosting |

---

## Project Structure

```text
blackline/
│
├── src/
│   ├── commands/
│   │   ├── balance.js
│   │   ├── blackline.js
│   │   ├── buy.js
│   │   ├── inventory.js
│   │   ├── listing.js
│   │   ├── market.js
│   │   ├── ping.js
│   │   ├── products.js
│   │   ├── review.js
│   │   ├── stock.js
│   │   └── submit-evidence.js
│   │
│   ├── database/
│   │   ├── connection.js
│   │   ├── queries.js
│   │   ├── schema.sql
│   │   └── test-connection.js
│   │
│   ├── handlers/
│   │   └── deploy-commands.js
│   │
│   ├── utils/
│   │   ├── permissions.js
│   │   └── unbelievaboat.js
│   │
│   ├── config.js
│   └── index.js
│
├── .env
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

---

## Database Structure

BLACKLINE currently uses eight main MySQL tables.

| Table | Purpose |
|---|---|
| `products` | Stores the product catalog. |
| `dealer_inventory` | Stores dealer stock quantities. |
| `customer_inventory` | Stores customer inventory quantities. |
| `market_listings` | Stores dealer marketplace listings. |
| `purchase_tickets` | Stores purchase ticket information. |
| `transactions` | Stores transaction and review records. |
| `transaction_evidence` | Stores submitted transaction evidence. |
| `audit_logs` | Stores administrative and system activity records. |

The database uses InnoDB, primary keys, foreign keys, unique constraints, and indexes to maintain relationships and improve data management.

---

## Installation

### Requirements

Before installing BLACKLINE, make sure you have:

- Node.js
- npm
- MySQL Server
- A Discord application and bot
- A Discord server
- An UnbelievaBoat API token

### 1. Clone the Repository

```bash
git clone https://github.com/jsamp-it/discord-bot-blackline.git
```

Navigate to the project directory:

```bash
cd discord-bot-blackline
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the root directory.

Use the following template:

```env
# Discord Configuration
DISCORD_TOKEN=
CLIENT_ID=
GUILD_ID=

# BLACKLINE Roles
MODERATOR_ROLE_ID=
DEALER_ROLE_ID=
CUSTOMER_ROLE_ID=

# BLACKLINE Channels
DEALER_CHANNEL_ID=
MARKET_CHANNEL_ID=
REVIEWS_CHANNEL_ID=
LOGS_CHANNEL_ID=
TICKETS_CATEGORY_ID=

# UnbelievaBoat API
UNBELIEVABOAT_API_TOKEN=

# MySQL Database
DB_HOST=
DB_PORT=3306
DB_USER=
DB_PASSWORD=
DB_NAME=blackline
```

Replace the empty values with the appropriate credentials and Discord IDs.

**Never upload your `.env` file to GitHub.**

### 4. Create the MySQL Database

Create the database:

```sql
CREATE DATABASE blackline;
```

Import the database schema:

```bash
mysql -u root -p blackline < src/database/schema.sql
```

Configure the database connection variables in `.env`.

### 5. Deploy Slash Commands

Register BLACKLINE's slash commands to the configured Discord server:

```bash
npm run deploy
```

### 6. Start BLACKLINE

Start the bot:

```bash
npm start
```

For development:

```bash
npm run dev
```

---

## Hosting on Render

BLACKLINE can be hosted on Render as a Background Worker so it can run independently of your local computer.

### Recommended Configuration

| Setting | Value |
|---|---|
| Service Type | Background Worker |
| Runtime | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Branch | `main` |

### Deployment Steps

1. Push the BLACKLINE project to GitHub.
2. Open the Render dashboard.
3. Create a new Background Worker.
4. Connect the GitHub repository.
5. Select the `main` branch.
6. Configure the build and start commands.
7. Add the required environment variables.
8. Deploy the service.

### Database Hosting

BLACKLINE uses MySQL, so the database must be hosted on a MySQL-compatible provider that Render can access.

The database connection information must be configured in Render's environment variables.

The local MySQL server on your computer will not be available to Render unless you provide a properly configured remote database connection.

For continuous 24/7 operation, use a Render service plan that does not spin down when idle.

---

## Security and Data Management

BLACKLINE follows these design principles:

- UnbelievaBoat remains the source of truth for player cash balances.
- No independent player currency or wallet is created.
- Product deactivation is preferred over permanent deletion.
- Transaction records are maintained in MySQL.
- Important management actions are recorded in audit logs.
- Discord role IDs are configured through environment variables.
- API tokens and database credentials must remain private.
- Database relationships use foreign keys where applicable.

---

## GitHub Repository

Source code:

https://github.com/jsamp-it/discord-bot-blackline

---

## Project Information

**Project Name:** BLACKLINE  
**Version:** 1.0.0  
**Platform:** Discord  
**Purpose:** CPM1 Roleplay Economy and Marketplace Management

BLACKLINE is designed to provide a structured marketplace environment for dealers and customers while allowing moderators to manage products, transactions, and marketplace operations through Discord.

---

*BLACKLINE — Centralized Economy and Marketplace Management for CPM1 Roleplay.*