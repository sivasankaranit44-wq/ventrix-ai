const express = require('express');
const { z } = require('zod');

const prisma = require('../../lib/prisma');
const whatsapp = require('../../lib/whatsapp');
const LANGUAGES = require('../../lib/languages');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');
const { findAudienceContacts, audienceSchema } = require('../audience/audience.routes');
const { sendNextBatch, BATCH_SIZE } = require('../../lib/campaign-sender');

const router = express.Router();

const MAX_CONTACTS = 1000;
function validTimeZone(tz) {
  try{
    new Intl.DateTimeFormat('en-US',{timeZone: tz})
    return true;
  } catch(e){
    return false;
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required.').max(100),
  templateName: z.string().trim().min(1, 'Choose a template.'),
  defaultLanguage: z.enum(LANGUAGES, { error: 'Choose a valid default language.' }),
  params: z.array(z.string().trim().max(200)).max(9).default([]),
  audience: audienceSchema.default({ type: 'ALL' }),
  scheduledAt: z.coerce.date().optional(),
    timeZone: z.string().trim().max(64).optional(),
});

function maxVariable(templates) {
  let max = 0;
  for (const t of templates) {
    for (const m of t.body.matchAll(/\{\{(\d+)\}\}/g)) {
      max = Math.max(max, Number(m[1]));
    }
  }
  return max;
}

// {{1}} is the contact's name. {{2}}, {{3}}... come from the campaign's params.
function renderBody(body, name, params) {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n) => {
    const i = Number(n);
    return i === 1 ? name : params[i - 2] ?? '';
  });
}

router.use(requireAuth);
router.use(requireActive);

// GET /api/v1/campaigns
router.get('/', async (req, res) => {
  const campaigns = await prisma.campaign.findMany({
    where: { businessId: req.businessId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  res.json({ success: true, campaigns });
});

// GET /api/v1/campaigns/:id
router.get('/:id', async (req, res) => {
  const campaign = await prisma.campaign.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (!campaign) throw new HttpError(404, 'Campaign not found.');

  const messages = await prisma.campaignMessage.findMany({
    where: { campaignId: campaign.id },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });

  res.json({ success: true, campaign, messages });
});

// POST /api/v1/campaigns   (builds the plan; nothing is sent yet)
router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  if(data.timeZone && !validTimeZone(data.timeZone)){
    throw new HttpError(400, 'Choose a valid time zone!')
  }
    if (data.scheduledAt) {
    if (!req.account.phoneVerified) {
      throw new HttpError(403, 'Verify your WhatsApp number from the dashboard before scheduling campaigns.');
    }
    const t = data.scheduledAt.getTime();
    if (Number.isNaN(t) || t < Date.now() + 60 * 1000) {
      throw new HttpError(400, 'Choose a time at least 1 minute from now.');
    }
    if (t > Date.now() + 90 * 24 * 60 * 60 * 1000) {
      throw new HttpError(400, 'You can schedule up to 90 days ahead.');
    }
  }

  const versions = await prisma.template.findMany({
    where: { businessId: req.businessId, name: data.templateName },
  });

  const byLanguage = new Map(versions.map((t) => [t.language, t]));
  const fallback = byLanguage.get(data.defaultLanguage);

  if (!fallback) {
    throw new HttpError(
      400,
      `Template "${data.templateName}" has no ${data.defaultLanguage} version.`
    );
  }

  const needed = Math.max(0, maxVariable(versions) - 1);
  if (data.params.length < needed) {
    throw new HttpError(
      400,
      `This template needs ${needed} extra value(s) for {{2}} onwards.`
    );
  }

   const { contacts, label } = await findAudienceContacts(req.businessId, data.audience);

  if (contacts.length === 0) throw new HttpError(400, 'No contacts in this audience.');

  if (contacts.length === 0) throw new HttpError(400, 'Add contacts first.');
  if (contacts.length > MAX_CONTACTS) {
    throw new HttpError(400, `Up to ${MAX_CONTACTS} contacts per campaign for now.`);
  }

  const rows = contacts.map((c) => {
    const base = { contactId: c.id, contactName: c.name, phone: c.phone };

    if (c.consentStatus !== 'OPTED_IN') {
      return { ...base, language: c.language, status: 'SKIPPED', reason: 'Opted out' };
    }

    const template = (c.language && byLanguage.get(c.language)) || fallback;
    const usedFallback = c.language && template.language !== c.language;

    return {
      ...base,
      templateId: template.id,
      language: template.language,
      status: 'PENDING',
      reason: usedFallback ? `No ${c.language} version, used ${template.language}` : null,
    };
  });

  const campaign = await prisma.campaign.create({
    data: {
      name: data.name,
      templateName: data.templateName,
      defaultLanguage: data.defaultLanguage,
      params: data.params,
      audienceLabel: label,
            status: data.scheduledAt ? 'SCHEDULED' : 'DRAFT',
      scheduledAt: data.scheduledAt ?? null,
      timeZone: data.scheduledAt ? data.timeZone ?? null: null,
      totalCount: rows.length,
      skippedCount: rows.filter((r) => r.status === 'SKIPPED').length,
      businessId: req.businessId,
      messages: { createMany: { data: rows } },
    },
  });

  res.status(201).json({ success: true, campaign });
});

// POST /api/v1/campaigns/:id/send  (sends the next batch of up to 100)
// POST /api/v1/campaigns/:id/send  (sends the next batch of up to 100)
router.post('/:id/send', async (req, res) => {
  if (!req.account.phoneVerified) {
    throw new HttpError(403, 'Verify your WhatsApp number from the dashboard before sending campaigns.');
  }

  const campaign = await prisma.campaign.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });
  if (!campaign) throw new HttpError(404, 'Campaign not found.');

  const r = await sendNextBatch(campaign);

  res.json({
    success: true,
    campaign: r.campaign,
    sentThisClick: r.sent,
    remaining: r.remaining,
    batchSize: BATCH_SIZE,
  });
});

// POST /api/v1/campaigns/:id/cancel  (only scheduled campaigns)
router.post('/:id/cancel', async (req, res) => {
  const r = await prisma.campaign.updateMany({
    where: { id: req.params.id, businessId: req.businessId, status: 'SCHEDULED' },
    data: { status: 'CANCELLED' },
  });
  if (r.count === 0) throw new HttpError(409, 'Only scheduled campaigns can be cancelled.');
  res.json({ success: true });
});

const editSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required.').max(100).optional(),
  scheduledAt: z.coerce.date().optional(),
  timeZone: z.string().trim().max(64).optional(),
});

// PATCH /api/v1/campaigns/:id  (only scheduled campaigns: name, date/time, time zone)
router.patch('/:id', async (req, res) => {
  const data = editSchema.parse(req.body);

  if (data.timeZone && !validTimeZone(data.timeZone)) {
    throw new HttpError(400, 'Choose a valid time zone.');
  }
  if (data.scheduledAt) {
    const t = data.scheduledAt.getTime();
    if (Number.isNaN(t) || t < Date.now() + 60 * 1000) {
      throw new HttpError(400, 'Choose a time at least 1 minute from now.');
    }
    if (t > Date.now() + 90 * 24 * 60 * 60 * 1000) {
      throw new HttpError(400, 'You can schedule up to 90 days ahead.');
    }
  }

  // status: 'SCHEDULED' in the where means a campaign that already started can never be changed
  const r = await prisma.campaign.updateMany({
    where: { id: req.params.id, businessId: req.businessId, status: 'SCHEDULED' },
    data,
  });
  if (r.count === 0) throw new HttpError(409, 'Only scheduled campaigns can be edited.');

  const campaign = await prisma.campaign.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });
  res.json({ success: true, campaign });
});

module.exports = router;