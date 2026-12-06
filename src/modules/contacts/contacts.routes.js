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

// GET /api/v1/contacts?search=&language=&leadStatus=&page=&limit=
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

// ---------- Import (preview + confirm) ----------
// Body: { contacts: [{ row?, name, phone, language? }, ...] }
const importRowSchema = z.object({
  row: z.any().optional(),
  name: z.any(),
  phone: z.any(),
  language: z.any().optional(),
});

const previewSchema = z.object({
  contacts: z
    .array(importRowSchema)
    .min(1, 'No contacts to import.')
    .max(1000, 'Import up to 1000 contacts at a time.'),
});

const importSchema = previewSchema.extend({
  consentConfirmed: z.literal(true, {
    error: 'Confirm that these contacts agreed to receive your WhatsApp messages.',
  }),
});

// Shared by preview and import, so the saved result always matches the preview
async function checkImportRows(businessId, rows) {
  const valid = [];
  const invalid = [];
  const seen = new Set();

  rows.forEach((r, i) => {
    const row = Number(r.row) || i + 2; // row 1 is the header
    const name = String(r.name ?? '').trim().slice(0, 100);
    const rawPhone = String(r.phone ?? '').trim();
    const phone = normalizePhone(rawPhone);
    const wanted = String(r.language ?? '').trim().toLowerCase();
    const language = LANGUAGES.find((l) => l.toLowerCase() === wanted) || null;
    const bad = (reason) => invalid.push({ row, name, phone: rawPhone, reason });

    if (!name) return bad('Name is missing.');
    if (!phone) return bad('Phone number is not valid.');
    if (seen.has(phone)) return bad('Duplicate in this file.');

    seen.add(phone);
    valid.push({ row, name, phone, language });
  });

  const existing = valid.length
    ? await prisma.contact.findMany({
        where: { businessId, phone: { in: valid.map((c) => c.phone) } },
        select: { phone: true },
      })
    : [];
  const existingPhones = new Set(existing.map((c) => c.phone));

  return {
    fresh: valid.filter((c) => !existingPhones.has(c.phone)),
    alreadyExisting: valid.filter((c) => existingPhones.has(c.phone)),
    invalid,
  };
}

// POST /api/v1/contacts/import/preview  (nothing is saved)
router.post('/import/preview', async (req, res) => {
  const { contacts } = previewSchema.parse(req.body);
  const { fresh, alreadyExisting, invalid } = await checkImportRows(req.businessId, contacts);

  res.json({
    success: true,
    summary: {
      total: contacts.length,
      willImport: fresh.length,
      alreadyExisted: alreadyExisting.length,
      invalid: invalid.length,
    },
    fresh,
    alreadyExisting,
    invalid,
  });
});

// POST /api/v1/contacts/import  (confirm: re-checks, then saves)
router.post('/import', async (req, res) => {
  const { contacts } = importSchema.parse(req.body);
  const { fresh, alreadyExisting, invalid } = await checkImportRows(req.businessId, contacts);

  const created = fresh.length
    ? await prisma.contact.createMany({
        data: fresh.map(({ name, phone, language }) => ({
          name,
          phone,
          language,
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
    alreadyExisted: alreadyExisting.length,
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