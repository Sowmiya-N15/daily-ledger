# Daily Ledger — Step-by-Step AWS Console Guide (No CLI, No SAM)

This walks you through hosting your expense tracker using only the AWS
web console — good for learning what each service actually does. It
takes about 30–40 minutes the first time.

**What you're building:**

```
Your browser
    │  (loads the page)
    ▼
S3 bucket (static website)  ──── the HTML file lives here
    │  (JavaScript in the page calls the API)
    ▼
API Gateway  ──────────────────  the "front door" for your data
    │
    ▼
Lambda function ───────────────  the code that runs when called
    │
    ├──▶ DynamoDB (2 tables)  ── where expenses & notes are stored
    └──▶ Google Gemini API  ─── generates the AI spending note
```

Do the steps **in this order** — each one needs something from the step before.

---

## Step 1 — Get a free Google Gemini API key

1. Go to https://aistudio.google.com/app/apikey
2. Sign in with a Google account, click **Create API key**.
3. Copy the key somewhere safe (a text file) — you'll paste it in Step 4.

---

## Step 2 — Create two DynamoDB tables

DynamoDB is where your expenses and notes will actually be stored.

1. In the AWS Console, search for **DynamoDB** and open it.
2. Click **Create table**.
   - **Table name**: `DailyLedgerExpenses`
   - **Partition key**: `id`, type **String**
   - Leave everything else as default (this uses "on-demand" billing —
     you only pay per request, nothing sitting idle costs money).
   - Click **Create table**.
3. Click **Create table** again for a second one:
   - **Table name**: `DailyLedgerNotes`
   - **Partition key**: `id`, type **String**
   - Click **Create table**.

You should now see both tables listed as "Active" after a few seconds.

---

## Step 3 — Create the Lambda function

Lambda is where your backend code actually runs — no server to manage.

1. Search for **Lambda** → click **Create function**.
2. Choose **Author from scratch**.
   - **Function name**: `dailyLedgerFunction`
   - **Runtime**: `Node.js 20.x`
   - **Architecture**: `x86_64` (default is fine)
   - Leave "Execution role" as **Create a new role with basic Lambda permissions**.
   - Click **Create function**.
3. You'll land on the function page with a **Code source** editor showing
   a file called `index.mjs`. **Delete all the placeholder code** and
   paste in the contents of `backend/index.mjs` (included in the zip below).
4. Click **Deploy** (top of the code editor) to save it.

### 3a — Give the function permission to use DynamoDB

1. On the function page, go to the **Configuration** tab → **Permissions**.
2. Click the **Role name** link (opens IAM in a new tab).
3. Click **Add permissions → Attach policies**.
4. Search for and check **AmazonDynamoDBFullAccess**, then **Add permissions**.
   > For a real production app you'd scope this down to just the two
   > tables — full access is fine for a quick demo.

### 3b — Set environment variables

1. Back on the Lambda function page → **Configuration** tab → **Environment variables** → **Edit** → **Add environment variable**. Add all four:

   | Key | Value |
   |---|---|
   | `EXPENSES_TABLE` | `DailyLedgerExpenses` |
   | `NOTES_TABLE` | `DailyLedgerNotes` |
   | `GEMINI_API_KEY` | *(the key you copied in Step 1)* |
   | `GEMINI_MODEL` | `gemini-2.0-flash` |

2. Click **Save**.

### 3c — Give it more time (Gemini calls take a couple seconds)

1. **Configuration** tab → **General configuration** → **Edit**.
2. Set **Timeout** to `15` sec.
3. Click **Save**.

---

## Step 4 — Create the API (API Gateway)

This is the public URL your webpage will call.

1. Search for **API Gateway** → **Create API**.
2. Find **REST API** (the plain one, *not* "HTTP API") → click **Build**.
   - **API name**: `DailyLedgerApi`
   - **Endpoint Type**: `Regional`
   - Click **Create API**.

### 4a — Create the resources and methods

You need these 5 resource paths, each connected to your one Lambda function:

- `/expenses` — methods **GET**, **POST**
- `/expenses/{id}` — method **DELETE**
- `/notes` — methods **GET**, **POST**
- `/notes/{id}` — method **DELETE**
- `/insight` — method **POST**

Repeat this pattern for each row above:

1. Click **Actions → Create Resource** (or the **Create Resource** button).
   - For a path like `/expenses`: **Resource Name** = `expenses`, **Resource Path** = `expenses`.
   - For `/expenses/{id}`: select the `/expenses` resource first, then **Create Resource** with **Resource Name** = `id`, **Resource Path** = `{id}` (the curly braces matter — this makes it a path parameter).
2. With the resource selected, click **Actions → Create Method** (or the **Create method** button), choose the HTTP verb (GET/POST/DELETE) from the dropdown.
3. Configure the method:
   - **Integration type**: `Lambda Function`
   - Check **Use Lambda Proxy integration**
   - **Lambda Function**: type `dailyLedgerFunction` and select it
   - Click **Save** — a popup will ask to give API Gateway permission to invoke your Lambda; click **OK**.

Do this for all 5 method/resource combinations listed above.

### 4b — Require an API key on every method

For **each** of the 5 methods you just created:

1. Click the method (e.g. `GET` under `/expenses`) → **Method Request**.
2. Set **API Key Required** to **true**.
3. Save.

### 4c — Enable CORS (so your browser is allowed to call the API)

For **each** resource (`/expenses`, `/expenses/{id}`, `/notes`, `/notes/{id}`, `/insight`):

1. Select the resource → **Actions → Enable CORS**.
2. Leave the defaults, check all the methods listed, click **Enable CORS and replace existing CORS headers**.

### 4d — Deploy the API

1. **Actions → Deploy API**.
2. **Deployment stage**: `[New Stage]` → **Stage name**: `prod`.
3. Click **Deploy**.
4. At the top of the **Stages → prod** page you'll see an **Invoke URL** —
   copy it. It looks like:
   `https://abcd1234.execute-api.ap-south-1.amazonaws.com/prod`

---

## Step 5 — Create an API key

1. In the left sidebar of API Gateway, click **API Keys → Create API Key**.
   - **Name**: `DailyLedgerKey`
   - Click **Save**.
2. Click on the key you just created, then **Show** next to the value — copy it.

### 5a — Create a Usage Plan and attach the key (required, or the key won't work)

1. Left sidebar → **Usage Plans → Create**.
   - **Name**: `DailyLedgerUsagePlan`
   - Set a simple throttle, e.g. Rate = `10`, Burst = `20` (optional but good practice)
   - Click **Next**.
2. **Add API Stage**: select `DailyLedgerApi` → stage `prod` → click the **+** → **Next**.
3. **Add API Key to Usage Plan**: select `DailyLedgerKey` → click the **+** → **Done**.

You now have: Invoke URL (Step 4d) + API Key value (Step 5) — both needed next.

---

## Step 6 — Point the frontend at your new backend

1. Open `frontend/index.html` (from the zip) in a text editor.
2. Find this block near the top of the `<script>` tag:

```js
const CONFIG = {
  API_BASE_URL: 'https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com/prod',
  API_KEY: 'YOUR_API_GATEWAY_KEY_HERE'
};
```

3. Replace `API_BASE_URL` with your **Invoke URL** from Step 4d (no trailing slash) and `API_KEY` with the value from Step 5.
4. Save the file.

---

## Step 7 — Host the frontend on S3

1. Search for **S3** → **Create bucket**.
   - **Bucket name**: something globally unique, e.g. `daily-ledger-demo-yourname123`
   - **Uncheck "Block all public access"** (you'll see a warning — check the
     acknowledgement box; this is fine for a public demo site).
   - Leave everything else default → **Create bucket**.
2. Open the bucket → **Upload** → add your edited `index.html` → **Upload**.
3. Go to the bucket's **Properties** tab → scroll to **Static website hosting** → **Edit**.
   - Enable it, **Index document**: `index.html` → **Save changes**.
4. Go to the **Permissions** tab → **Bucket policy** → **Edit**, paste this
   (replace `YOUR-BUCKET-NAME`):

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "PublicReadGetObject",
    "Effect": "Allow",
    "Principal": "*",
    "Action": "s3:GetObject",
    "Resource": "arn:aws:s3:::YOUR-BUCKET-NAME/*"
  }]
}
```

5. Save. Go back to **Properties → Static website hosting** — copy the
   **Bucket website endpoint** URL. That's your live site.

---

## Step 8 — Test it

Open the S3 website URL in your browser:
- Add a couple of expenses — they should appear in "Recent Entries" and the charts.
- Click **"✎ Add an AI note on my spending"** — this calls Lambda → Gemini → saves a note card.

If something fails, open the browser console (press F12 → Console tab) —
the app logs clear messages like *"Could not load expenses — check
CONFIG.API_BASE_URL / API_KEY."* You can also check **CloudWatch Logs**
(search "CloudWatch" → Log groups → `/aws/lambda/dailyLedgerFunction`)
to see exactly what the Lambda function is doing/erroring on.

---

## Step 9 — Cleaning up afterwards (to avoid any ongoing charges)

1. **S3**: empty the bucket (select all objects → Delete), then delete the bucket.
2. **API Gateway**: delete the `DailyLedgerApi` API (also removes the usage plan link — delete the Usage Plan and API Key separately from their own pages).
3. **Lambda**: delete `dailyLedgerFunction`.
4. **DynamoDB**: delete both tables.
5. **IAM**: optionally delete the auto-created execution role.

---

## What each service is actually doing (for the "why")

| Service | Role in this app |
|---|---|
| **S3** | Just serves the static HTML file — like a simple web host |
| **API Gateway** | Takes HTTP requests from your JS, checks the API key, forwards to Lambda |
| **Lambda** | Runs your backend code on-demand (no server running 24/7) |
| **DynamoDB** | A simple NoSQL database — one row per expense/note |
| **Gemini API** | External AI service Lambda calls to write the spending note |

This is AWS's standard "serverless web app" pattern — nothing runs (and
nothing costs money) when nobody's using it.
