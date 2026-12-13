const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');

const LANGUAGES = require('../../lib/languages');
const {
  generateCampaign, chatReply, supportReply,
  translateText, suggestNames, campaignSummary,
} = require('../../lib/ai-campaign');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');

const router = express.Router();

router.use(requireAuth);
router.use(requireActive);
// each business: 60 AI requests per 15 minutes
router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => req.businessId,
  message: { error: 'Too many AI requests. Please try again in a few minutes.' },
}));

async function ai(task, work) {
  try {
    return await work();
  } catch (err) {
    console.error(`AI ${task} failed:`, err.message);
    throw new HttpError(502, `AI could not ${task}. Try again.`);
  }
}

const campaignSchema = z.object({
  goal: z.string().trim().min(5, 'Tell us the campaign goal.').max(500),
  audience: z.string().trim().max(100).optional(),
  tone: z.enum(['friendly', 'professional', 'urgent']).default('friendly'),
  language: z.enum(LANGUAGES).optional(),
});
const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'model']),
    text: z.string().trim().min(1).max(4000),
  })).min(1).max(10),
});
const translateSchema = z.object({
  text: z.string().trim().min(1).max(1024),
  from: z.enum(LANGUAGES).optional(),
  to: z.enum(LANGUAGES),
});
const namesSchema = z.object({
  goal: z.string().trim().min(3, 'Describe the campaign first.').max(300),
  language: z.enum(LANGUAGES).optional(),
});
const count = z.number().int().min(0);
const summarySchema = z.object({
  name: z.string().trim().max(100),
  status: z.string().trim().max(20),
  total: count, sent: count, failed: count, skipped: count,
  language: z.enum(LANGUAGES).optional(),
});

router.get('/languages', (req, res) => {
  res.json({ success: true, languages: LANGUAGES });
});

router.post('/campaign', async (req, res) => {
  const data = campaignSchema.parse(req.body);
  const options = await ai('generate messages', () => generateCampaign(data));
  res.json({ success: true, options });
});

router.post('/chat', async (req, res) => {
  const { messages } = chatSchema.parse(req.body);
  res.json({ success: true, reply: await ai('reply', () => chatReply(messages)) });
});

router.post('/support-chat', async (req, res) => {
  const { messages } = chatSchema.parse(req.body);
  res.json({ success: true, reply: await ai('reply', () => supportReply(messages)) });
});

router.post('/translate', async (req, res) => {
  const data = translateSchema.parse(req.body);
  res.json({ success: true, text: await ai('translate', () => translateText(data)) });
});

router.post('/names', async (req, res) => {
  const data = namesSchema.parse(req.body);
  res.json({ success: true, names: await ai('suggest names', () => suggestNames(data)) });
});

router.post('/summary', async (req, res) => {
  const data = summarySchema.parse(req.body);
  res.json({ success: true, summary: await ai('summarise the campaign', () => campaignSummary(data)) });
});

module.exports = router;