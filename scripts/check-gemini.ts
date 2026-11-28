import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GEMINI_EXTRACTION_JSON_SCHEMA } from '../src/lib/intelligence/schema';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignore
}

async function ensureSigningSecret() {
  const envPath = path.resolve(process.cwd(), '.env');
  try {
    const content = await fs.readFile(envPath, 'utf8');
    if (content.includes('ORDERFLOW_SIGNING_SECRET=PENDING_GENERATE')) {
      const secret = crypto.randomBytes(32).toString('hex');
      await fs.writeFile(
        envPath,
        content.replace(
          'ORDERFLOW_SIGNING_SECRET=PENDING_GENERATE',
          `ORDERFLOW_SIGNING_SECRET=${secret}`,
        ),
        'utf8',
      );
      process.env.ORDERFLOW_SIGNING_SECRET = secret;
      console.log('Generated ORDERFLOW_SIGNING_SECRET in .env');
    }
  } catch {
    // Ignore
  }
}

async function testModel(model: string, apiKey: string, useThinkingZero: boolean) {
  const t0 = Date.now();
  const body = {
    systemInstruction: {
      parts: [{ text: 'Extract structured order mentions into JSON matching the schema.' }],
    },
    contents: [
      {
        parts: [
          {
            text: 'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM.',
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseJsonSchema: GEMINI_EXTRACTION_JSON_SCHEMA,
      ...(useThinkingZero ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      },
    );
    const json = await res.text();
    console.log(
      `${model} (thinkingZero=${useThinkingZero}): HTTP ${res.status} in ${Date.now() - t0}ms`,
    );
    console.log(json.slice(0, 700));
  } catch (err) {
    console.log(
      `${model} (thinkingZero=${useThinkingZero}): ERROR in ${Date.now() - t0}ms ->`,
      err instanceof Error ? `${err.name}: ${err.message}` : err,
    );
  }
}

async function main() {
  await ensureSigningSecret();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing.');

  await testModel('gemini-3.5-flash', apiKey, true);
  await testModel('gemini-2.5-flash', apiKey, true);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
