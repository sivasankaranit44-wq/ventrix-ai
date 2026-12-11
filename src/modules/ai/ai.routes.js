const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit')

const LANGUAGES = require('../../lib/languages');
const { generateCampaign, chatReply } = require('../../lib/ai-campaign');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');

const router = express.Router();

const schema = z.object({
  goal: z.string().trim().min(5, 'Tell us the campaign goal.').max(500),
  audience: z.string().trim().max(100).optional(),
  tone: z.enum(['friendly', 'professional', 'urgent']).default('friendly'),
  language: z.enum(LANGUAGES).optional(),
});

router.use(requireAuth);
router.use(requireActive);
// each business: 30 AI requests per 15 minutes
router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => req.businessId,
  message: { error: 'Too many AI requests. Please try again in a few minutes.' },
}));
router.get('/languages', (req, res) => {
  res.json({ success: true, languages: LANGUAGES });
});
// POST /api/v1/ai/campaign
router.post('/campaign', async (req, res) => {
  const data = schema.parse(req.body);

  let options;
  try {
    options = await generateCampaign(data);
  } catch (err) {
    console.error('AI campaign failed:', err.message);
    throw new HttpError(502, 'AI could not generate messages. Try again.');
  }

  res.json({ success: true, options });
});

const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'model']),
    text: z.string().trim().min(1).max(4000),
  })).min(1).max(10),
});

router.post('/chat', async (req, res) => {
  const { messages } = chatSchema.parse(req.body);
  try {
    res.json({ success: true, reply: await chatReply(messages) });
  } catch (err) {
    console.error('AI chat failed:', err.message);
    throw new HttpError(502, 'AI could not reply. Try again.');
  }
});

module.exports = router;