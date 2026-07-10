import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, ScanCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";

const client = new DynamoDBClient({});
const ddb = DynamoDBDocumentClient.from(client);

const EXPENSES_TABLE = process.env.EXPENSES_TABLE;
const NOTES_TABLE = process.env.NOTES_TABLE;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type,x-api-key",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
};

function response(statusCode, body) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: body === null ? "" : JSON.stringify(body),
  };
}

export const handler = async (event) => {
  const method = event.httpMethod;
  const resource = event.resource; // /expenses, /expenses/{id}, /notes, /notes/{id}, /insight

  try {
    if (method === "OPTIONS") return response(200, {});

    // ---- Expenses ----
    if (resource === "/expenses" && method === "GET") {
      const data = await ddb.send(new ScanCommand({ TableName: EXPENSES_TABLE }));
      return response(200, data.Items || []);
    }

    if (resource === "/expenses" && method === "POST") {
      const body = JSON.parse(event.body || "{}");
      if (!body.item || !body.amount) {
        return response(400, { error: "item and amount are required" });
      }
      const record = {
        id: randomUUID(),
        item: String(body.item),
        amount: Number(body.amount),
        date: body.date || new Date().toISOString().slice(0, 10),
        category: body.category || "Other",
        paymentMethod: body.paymentMethod || "Other",
        createdAt: new Date().toISOString(),
      };
      await ddb.send(new PutCommand({ TableName: EXPENSES_TABLE, Item: record }));
      return response(200, record);
    }

    if (resource === "/expenses/{id}" && method === "DELETE") {
      const id = event.pathParameters?.id;
      if (!id) return response(400, { error: "id required" });
      await ddb.send(new DeleteCommand({ TableName: EXPENSES_TABLE, Key: { id } }));
      return response(204, null);
    }

    // ---- Notes ----
    if (resource === "/notes" && method === "GET") {
      const data = await ddb.send(new ScanCommand({ TableName: NOTES_TABLE }));
      return response(200, data.Items || []);
    }

    if (resource === "/notes" && method === "POST") {
      const body = JSON.parse(event.body || "{}");
      if (!body.text) return response(400, { error: "text required" });
      const record = {
        id: randomUUID(),
        text: String(body.text),
        createdAt: new Date().toISOString(),
      };
      await ddb.send(new PutCommand({ TableName: NOTES_TABLE, Item: record }));
      return response(200, record);
    }

    if (resource === "/notes/{id}" && method === "DELETE") {
      const id = event.pathParameters?.id;
      if (!id) return response(400, { error: "id required" });
      await ddb.send(new DeleteCommand({ TableName: NOTES_TABLE, Key: { id } }));
      return response(204, null);
    }

    // ---- AI insight (Google Gemini) ----
    if (resource === "/insight" && method === "POST") {
      const body = JSON.parse(event.body || "{}");
      const facts = body.facts || {};
      const noteText = await getGeminiInsight(facts);
      const record = {
        id: randomUUID(),
        text: noteText,
        createdAt: new Date().toISOString(),
      };
      await ddb.send(new PutCommand({ TableName: NOTES_TABLE, Item: record }));
      return response(200, record);
    }

    return response(404, { error: "Not found" });
  } catch (err) {
    console.error(err);
    return response(500, { error: err.message || "Internal error" });
  }
};

async function getGeminiInsight(facts) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured on the Lambda function");
  }

  const prompt = `You are a friendly personal-finance assistant. Based on the spending summary below (currency: ${
    facts.currency || "INR"
  }), write ONE short, warm note (3-4 sentences) for the user with one concrete, actionable money-saving tip. Speak naturally, don't just restate the JSON, and don't use markdown formatting.

Spending summary:
${JSON.stringify(facts, null, 2)}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 300, temperature: 0.7 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned no text in its response");
  return text.trim();
}
