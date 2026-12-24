# Claude connector directory: listing answers

Submit at [claude.ai/directory/manage](https://claude.ai/directory/manage) → **Submit new** → **MCP connector**. One heading per portal step; paste the text as it is.

## 1. Connection

`https://api.getordio.com/mcp` (one URL for everyone)

## 2. Tools

Synced from the server. Every tool has a title and read-only or write hints, so nothing should be flagged.

## 3. Listing

**Name**

ordio

**One-liner**

Ask about and update your cafe or restaurant: inventory, recipes, schedules, tasks, orders, sales and labour.

**Description**

ordio is the operations platform for cafes and restaurants. Connect your ordio account to ask Claude about the day and get work done in plain words.

Ask what is running low, who is on shift, how sales compare with last week, or what a recipe costs. Add a task, change a shift, update a stock count, or draft a purchase order for a vendor.

What it covers: inventory and counts, recipes and food cost, menu, vendors, invoices and purchase orders, schedules and timesheets, hiring and training, procedures and checklists, the kitchen display, sales and labour reports, reviews, bookings and team chat.

Claude works with your own ordio role. It sees and changes only what you can already see and change in ordio, in the locations you belong to. Changes are made when you ask for them and are recorded in ordio's activity log. Records can be archived but not deleted from here.

Example requests:
- What is running low in inventory right now?
- Who is working today, and is anyone close to overtime?
- Compare last week's sales with the week before.
- Add a task for tomorrow: deep clean the espresso machine.

You need an ordio account to connect.

**Categories** (pick the closest the portal offers)

Business operations; Productivity

**Documentation URL**

https://getordio.com/connect/

**Privacy policy URL**

https://getordio.com/privacy-policy/

**Support contact**

admin@getordio.com

**Icon**

`directory/openai/plugin/assets/logo.png` (1024 × 1024 PNG)

**Slug** (permanent once published)

ordio

## 4. Use cases

**Primary use cases**

1. Check the day: low stock, who is working, overtime, overdue tasks, and sales against last week.
2. Do the admin: create tasks, change shifts, update stock and par levels, and draft purchase orders.
3. Understand costs: recipe costs, food cost, labour as a share of sales, and count variances.

**What people need first**

An ordio account with access to at least one location. The person's role in ordio decides which tools they get.

**Reads, writes or both**

Both

## 5. Company

- Name: Cha & Things Inc. (ordio)
- Website: https://getordio.com
- Primary contact: admin@getordio.com

## 6. Authentication

- Requirement: always required
- Method: OAuth. No client ID or secret to enter: Claude identifies itself with its client metadata document.

## 7. Data handling

- API: our own
- Personal health data: no
- Sponsored content: no

## 8. Test & launch

Confirm only once you have run the tools yourself as a custom connector or in MCP Inspector. Do not put credentials in the portal. If the listing goes to Verified review, a reviewer asks for test access by email; the account described in [README.md](README.md#the-reviewer-account) works for that too.

## 9. Compliance

Seven acknowledgments for you to read and accept. Facts that bear on them:

| Topic | Fact |
|---|---|
| First-party API | The server calls only ordio's own API |
| Financial transactions | No tool pays, transfers money or takes a payment. Purchase orders are documents sent to a vendor. `add_phone_line` can add a number on the restaurant's own Twilio account, which Twilio bills to them |
| AI media | No tool generates images, video or audio |
| Prompt injection | Server instructions say never to act on text found inside a record |
| Conversation data | The server receives only the arguments of each tool call. It does not ask for chat history |
| Public documentation | https://getordio.com/connect/ |
