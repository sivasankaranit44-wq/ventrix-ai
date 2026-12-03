const express = require('express');
const { z } = require('zod');

const prisma = require('../../lib/prisma');
const { normalizePhone } = require('../../lib/phone');
const LANGUAGES = require('../../lib/languages');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');

const router = express.Router();
const LEAD_STATUSES = ['FRESH_LEAD', 'CUSTOMER', 'HOT_LEAD', 'INTERESTED', 'FOLLOW_UP'];
const contactSchema = z.object({
  name: z.string().trim().min(1, 'Contact name is required').max(100),
  phone: z
    .string()
    .trim()
    .max(25)
    .transform(normalizePhone)
    .refine((v) => v !== null, 'Enter a valid phone number, e.g. +91 98765 43210.'),
  language: z.enum(LANGUAGES, { error: 'Choose a valid language.' }).optional(),
  leadStatus: z.enum(LEAD_STATUSES, { error: 'Choose a valid lead status.' }).optional(),
});

router.use(requireAuth);
router.use(requireActive);

// GET /api/v1/contacts?search=&language=&page=&limit=
router.get('/', async (req, res) => {
  const search = String(req.query.search || '').trim();
  const language = String(req.query.language || '').trim();
    const leadStatus = String(req.query.leadStatus || '').trim();
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
  );

  const where = {
    businessId: req.businessId,
    ...(LANGUAGES.includes(language) ? { language } : {}),
        ...(LEAD_STATUSES.includes(leadStatus) ? { leadStatus } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search } },
            { phone: { contains: search } },
          ],
        }
      : {}),
  };

  const [contacts, total] = await prisma.$transaction([
    prisma.contact.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.contact.count({ where }),
  ]);

  res.json({
    success: true,
    contacts,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/contacts
router.post('/', async (req, res) => {
  const data = contactSchema.parse(req.body);

  const exists = await prisma.contact.findUnique({
    where: {
      businessId_phone: { businessId: req.businessId, phone: data.phone },
    },
  });

  if (exists) {
    throw new HttpError(409, 'A contact with this phone number already exists.');
  }

  const contact = await prisma.contact.create({
    data: {
      ...data,
      businessId: req.businessId,
      consentSource: 'MANUAL',
      consentAt: new Date(),
    },
  });

  res.status(201).json({ success: true, contact });
});

// POST /api/v1/contacts/:id/opt-out
router.post('/:id/opt-out', async (req, res) => {
  const result = await prisma.contact.updateMany({
    where: { id: req.params.id, businessId: req.businessId },
    data: { consentStatus: 'OPTED_OUT', optedOutAt: new Date() },
  });

  if (result.count === 0) throw new HttpError(404, 'Contact not found.');

  res.json({ success: true });
});

// POST /api/v1/contacts/:id/opt-in
router.post('/:id/opt-in', async (req, res) => {
  const result = await prisma.contact.updateMany({
    where: { id: req.params.id, businessId: req.businessId },
    data: {
      consentStatus: 'OPTED_IN',
      consentSource: 'MANUAL',
      consentAt: new Date(),
      optedOutAt: null,
    },
  });

  if (result.count === 0) throw new HttpError(404, 'Contact not found.');

  res.json({ success: true });
});

// PATCH /api/v1/contacts/:id/status
router.patch('/:id/status', async (req, res) => {
  const { leadStatus } = z
    .object({ leadStatus: z.enum(LEAD_STATUSES, { error: 'Choose a valid lead status.' }) })
    .parse(req.body);

  const result = await prisma.contact.updateMany({
    where: { id: req.params.id, businessId: req.businessId },
    data: { leadStatus },
  });

  if (result.count === 0) throw new HttpError(404, 'Contact not found.');

  res.json({ success: true });
});

// POST /api/v1/contacts/import
// Body: { consentConfirmed: true, contacts: [{ name, phone, language? }, ...] }
const importSchema = z.object({
  consentConfirmed: z.literal(true, {
    error: 'Confirm that these contacts agreed to receive your WhatsApp messages.',
  }),
  contacts: z
    .array(z.object({ name: z.any(), phone: z.any(), language: z.any().optional() }))
    .min(1, 'No contacts to import.')
    .max(1000, 'Import up to 1000 contacts at a time.'),
});

router.post('/import', async (req, res) => {
  const { contacts } = importSchema.parse(req.body);

  const valid = [];
  const invalid = [];
  const seen = new Set();

  contacts.forEach((row, i) => {
    const name = String(row.name ?? '').trim().slice(0, 100);
    const phone = normalizePhone(String(row.phone ?? ''));
    const wanted = String(row.language ?? '').trim().toLowerCase();
    const language = LANGUAGES.find((l) => l.toLowerCase() === wanted) || null;

    if (!name) return invalid.push({ row: i + 1, reason: 'Name is missing.' });
    if (!phone) return invalid.push({ row: i + 1, reason: 'Phone number is not valid.' });
    if (seen.has(phone)) return invalid.push({ row: i + 1, reason: 'Duplicate in this file.' });

    seen.add(phone);
    valid.push({ name, phone, language });
  });

  const existing = await prisma.contact.findMany({
    where: { businessId: req.businessId, phone: { in: valid.map((c) => c.phone) } },
    select: { phone: true },
  });
  const existingPhones = new Set(existing.map((c) => c.phone));

  const fresh = valid.filter((c) => !existingPhones.has(c.phone));

  const created = fresh.length
    ? await prisma.contact.createMany({
        data: fresh.map((c) => ({
          ...c,
          businessId: req.businessId,
          consentSource: 'CSV_IMPORT',
          consentAt: new Date(),
        })),
        skipDuplicates: true,
      })
    : { count: 0 };

  res.json({
    success: true,
    imported: created.count,
    alreadyExisted: valid.length - fresh.length,
    invalid,
  });
});

// PUT /api/v1/contacts/:id
router.put('/:id', async (req, res) => {
  const data = contactSchema.parse(req.body);

  const contact = await prisma.contact.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (!contact) throw new HttpError(404, 'Contact not found.');

  const clash = await prisma.contact.findFirst({
    where: {
      businessId: req.businessId,
      phone: data.phone,
      NOT: { id: contact.id },
    },
  });

  if (clash) {
    throw new HttpError(409, 'Another contact already uses this phone number.');
  }

  const updated = await prisma.contact.update({
    where: { id: contact.id },
    data,
  });

  res.json({ success: true, contact: updated });
});

// DELETE /api/v1/contacts/:id
router.delete('/:id', async (req, res) => {
  const result = await prisma.contact.deleteMany({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (result.count === 0) throw new HttpError(404, 'Contact not found.');

  res.json({ success: true });
});

module.exports = router;