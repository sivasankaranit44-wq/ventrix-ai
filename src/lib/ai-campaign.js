async function generateCampaign({ goal, audience = "All contacts", tone = "friendly", language = "English" }) {
  const prompt = `Write 3 different WhatsApp marketing messages.
Goal: ${goal}
Audience: ${audience}
Tone: ${tone}
Language: ${language}
Rules: under 500 characters each. Use {{1}} for the customer name, never at the very start or end.
Do not invent prices, discounts or dates. Do not add any opt-out or unsubscribe line.
Return JSON only: {"options":[{"title":"","message":""}]}`;

  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    }
  );

  if (!res.ok) throw new Error(`Gemini error ${res.status}: ${await res.text()}`);

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("");
  if (!text) throw new Error("AI returned an empty response");
  return JSON.parse(text).options;
}

async function chatReply(messages) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'You are a WhatsApp marketing assistant. Reply briefly in plain text, in the user\'s language. Do not invent statistics or prices.' }] },
        contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini error ${res.status}`);
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
  if (!text) throw new Error('Empty AI response');
  return text;
}

module.exports = { generateCampaign, chatReply };