const express = require('express');
const { z } = require('zod');

const prisma = require('../../lib/prisma');
const LANGUAGES = require('../../lib/languages');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');

const router = express.Router();

const CATEGORIES = ['MARKETING', 'UTILITY'];

// Variables must be {{1}}, {{2}}, {{3}} ... in order, like WhatsApp requires.
function variablesAreSequential(body) {
  const found = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const unique = [...new Set(found)].sort((a, b) => a - b);
  return unique.every((n, i) => n === i + 1);
}

const templateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Template name is required.')
    .max(100)
    .regex(/^[a-z0-9_]+$/, 'Use only lowercase letters, numbers and underscores in the name.'),
  language: z.enum(LANGUAGES, { error: 'Choose a valid language.' }),
  category: z
    .enum(CATEGORIES, { error: 'Category must be MARKETING or UTILITY.' })
    .default('MARKETING'),
  body: z
    .string()
    .trim()
    .min(1, 'Message text is required.')
    .max(1024, 'Message text can be at most 1024 characters.')
    .refine(variablesAreSequential, 'Variables must be numbered {{1}}, {{2}}, {{3}} in order.'),
});

router.use(requireAuth);
router.use(requireActive);

// GET /api/v1/templates?language=Tamil
router.get('/', async (req, res) => {
  const language = String(req.query.language || '').trim();

  const templates = await prisma.template.findMany({
    where: {
      businessId: req.businessId,
      ...(LANGUAGES.includes(language) ? { language } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  res.json({ success: true, templates });
});

// POST /api/v1/templates
router.post('/', async (req, res) => {
  const data = templateSchema.parse(req.body);

  const exists = await prisma.template.findUnique({
    where: {
      businessId_name_language: {
        businessId: req.businessId,
        name: data.name,
        language: data.language,
      },
    },
  });

  if (exists) {
    throw new HttpError(409, 'A template with this name already exists in this language.');
  }

  const template = await prisma.template.create({
    data: { ...data, businessId: req.businessId },
  });

  res.status(201).json({ success: true, template });
});

// PUT /api/v1/templates/:id
router.put('/:id', async (req, res) => {
  const data = templateSchema.parse(req.body);

  const template = await prisma.template.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (!template) throw new HttpError(404, 'Template not found.');

  const clash = await prisma.template.findFirst({
    where: {
      businessId: req.businessId,
      name: data.name,
      language: data.language,
      NOT: { id: template.id },
    },
  });

  if (clash) {
    throw new HttpError(409, 'A template with this name already exists in this language.');
  }

  const updated = await prisma.template.update({
    where: { id: template.id },
    data,
  });

  res.json({ success: true, template: updated });
});

// DELETE /api/v1/templates/:id
router.delete('/:id', async (req, res) => {
  const result = await prisma.template.deleteMany({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (result.count === 0) throw new HttpError(404, 'Template not found.');

  res.json({ success: true });
});

module.exports = router;