const express = require('express');
const { z } = require('zod');

const LANGUAGES = require('../../lib/languages');
const { generateCampaign } = require('../../lib/ai-campaign');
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

module.exports = router;