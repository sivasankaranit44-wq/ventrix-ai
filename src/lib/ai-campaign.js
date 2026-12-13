const MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.8-flash';

async function gemini({ system, contents, json = false }) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL()}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents,
        ...(json ? { generationConfig: { responseMimeType: 'application/json' } } : {}),
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
  if (!text) throw new Error('AI returned an empty response');
  return text;
}

const ask = (prompt, json = false) =>
  gemini({ contents: [{ role: 'user', parts: [{ text: prompt }] }], json });

const toContents = (messages) => messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));

async function generateCampaign({ goal, audience = 'All contacts', tone = 'friendly', language = 'English' }) {
  const prompt = `Write 3 different WhatsApp marketing messages.
Goal: ${goal}
Audience: ${audience}
Tone: ${tone}
Language: ${language}
Rules: under 500 characters each. Use {{1}} for the customer name, never at the very start or end.
Do not invent prices, discounts or dates. Do not add any opt-out or unsubscribe line.
Return JSON only: {"options":[{"title":"","message":""}]}`;
  return JSON.parse(await ask(prompt, true)).options;
}

async function chatReply(messages) {
  return gemini({
    system: "You are a WhatsApp marketing assistant. Reply briefly in plain text, in the user's language. Do not invent statistics or prices.",
    contents: toContents(messages),
  });
}

const SUPPORT_SYSTEM = `You are the support assistant inside Ventrix AI, a WhatsApp marketing app. Help users use the app.
Reply briefly (under 120 words) in plain text, in the same language the user writes in (English, Tamil, Hindi, Telugu, or Tamil written in English letters).
What the app does:
- Contacts: add one by one, or import an Excel/CSV file with name and phone columns (the user must confirm the contacts agreed to receive messages). Contacts have a language, a lead status (Fresh lead, Customer, Hot Lead, Interested, Follow-up) and can be marked opted in or opted out. Groups are on the Contacts page.
- Templates: reusable messages. {{1}} is the contact's name; {{2}}, {{3}} are values typed when creating a campaign. The same template name in different languages counts as versions of one template.
- Bulk Messages and Campaigns: choose an audience and a template, then send. The first 100 messages go out immediately; click "Send next 100" for the rest.
- Scheduler: pick audience, template, date and time (at least 1 minute ahead, in the device time zone). A scheduled campaign can be edited or cancelled before it is sent.
- Inbox: customer messages and auto-reply. Free-text replies are allowed only within 24 hours of the customer's last message; after that, use a template campaign.
- Customers who send STOP are marked opted out and skipped in later campaigns.
Rules: do not invent prices, plan limits, delivery guarantees or features that are not listed above. For billing, account problems or anything you are unsure about, tell the user to use the "Contact our team" options on the Support page. Never ask for passwords or OTP codes.`;

async function supportReply(messages) {
  return gemini({ system: SUPPORT_SYSTEM, contents: toContents(messages) });
}

const holes = (s) => (s.match(/\{\{\d+\}\}/g) || []).sort().join(',');

async function translateText({ text, from, to }) {
  const prompt = `Translate this WhatsApp message${from ? ` from ${from}` : ''} into ${to}.
Rules: keep placeholders like {{1}} and {{2}} exactly as they are. Keep emojis, line breaks, numbers and links unchanged.
Do not add explanations, notes or quotation marks. Return only the translated message.
Message:
${text}`;
  const out = (await ask(prompt)).trim();
  if (holes(out) !== holes(text)) throw new Error('Translation changed the placeholders');
  return out;
}

async function suggestNames({ goal, language = 'English' }) {
  const prompt = `Suggest 3 short names (maximum 6 words each) for a WhatsApp marketing campaign.
Campaign idea: ${goal}
Language of the names: ${language}
Return JSON only: {"names":["","",""]}`;
  const names = JSON.parse(await ask(prompt, true)).names || [];
  return names.map((n) => String(n).trim().slice(0, 100)).filter(Boolean).slice(0, 3);
}

async function campaignSummary({ name, status, total, sent, failed, skipped, language = 'English' }) {
  const prompt = `Summarise this WhatsApp campaign in 2 to 3 plain sentences, then give one practical next step.
Campaign: ${name}
Status: ${status}
Contacts: ${total}, sent: ${sent}, failed: ${failed}, skipped (opted out or invalid): ${skipped}
Use only these numbers. Do not invent reply rates, revenue or timings.
Language: ${language}. Reply in plain text.`;
  return (await ask(prompt)).trim();
}

module.exports = { generateCampaign, chatReply, supportReply, translateText, suggestNames, campaignSummary };