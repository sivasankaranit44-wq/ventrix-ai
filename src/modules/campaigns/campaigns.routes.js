const express = require('express');
const { z } = require('zod');

const prisma = require('../../lib/prisma');
const whatsapp = require('../../lib/whatsapp');
const LANGUAGES = require('../../lib/languages');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');
const { findAudienceContacts, audienceSchema } = require('../audience/audience.routes');
const router = express.Router();

const MAX_CONTACTS = 1000;
const BATCH_SIZE = 100; // 100 messages can be sent in a single click 

const createSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required.').max(100),
  templateName: z.string().trim().min(1, 'Choose a template.'),
  defaultLanguage: z.enum(LANGUAGES, { error: 'Choose a valid default language.' }),
  params: z.array(z.string().trim().max(200)).max(9).default([]),
  audience: audienceSchema.default({ type: 'ALL' }),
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
      totalCount: rows.length,
      skippedCount: rows.filter((r) => r.status === 'SKIPPED').length,
      businessId: req.businessId,
      messages: { createMany: { data: rows } },
    },
  });

  res.status(201).json({ success: true, campaign });
});

// POST /api/v1/campaigns/:id/send  (sends the next batch of up to 100)
router.post('/:id/send', async (req, res) => {
    if (!req.account.phoneVerified) {
    throw new HttpError(403, 'Verify your WhatsApp number from the dashboard before sending campaigns.');
  }
  
  const campaign = await prisma.campaign.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (!campaign) throw new HttpError(404, 'Campaign not found.');

  // Only one request can claim the campaign, so a double click cannot send twice.
  const claimed = await prisma.campaign.updateMany({
    where: {
      id: campaign.id,
      businessId: req.businessId,
      status: { in: ['DRAFT', 'PARTIAL'] },
    },
    data: { status: 'SENDING' },
  });

  if (claimed.count === 0) {
    throw new HttpError(409, 'This campaign is already sending or fully sent.');
  }

  const pending = await prisma.campaignMessage.findMany({
    where: { campaignId: campaign.id, status: 'PENDING' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: BATCH_SIZE,
  });

  const templates = new Map(
    (
      await prisma.template.findMany({
        where: {
          businessId: req.businessId,
          id: { in: pending.map((m) => m.templateId).filter(Boolean) },
        },
      })
    ).map((t) => [t.id, t])
  );

  // People can opt out between clicks, so check again now.
  const optedOut = new Set(
    (
      await prisma.contact.findMany({
        where: {
          businessId: req.businessId,
          id: { in: pending.map((m) => m.contactId) },
          consentStatus: 'OPTED_OUT',
        },
        select: { id: true },
      })
    ).map((c) => c.id)
  );

  const params = Array.isArray(campaign.params) ? campaign.params : [];
  let sent = 0;
  let remaining = 0;
  let updated;

  try {
    for (const m of pending) {
      if (optedOut.has(m.contactId)) {
        await prisma.campaignMessage.update({
          where: { id: m.id },
          data: { status: 'SKIPPED', reason: 'Opted out before sending' },
        });
        continue;
      }

      try {
        const template = templates.get(m.templateId);
        if (!template) throw new Error('Template was deleted.');

        const { messageId } = await whatsapp.sendTemplate({
          to: m.phone,
          templateName: template.name,
          language: template.language,
          text: renderBody(template.body, m.contactName, params),
        });

        await prisma.campaignMessage.update({
          where: { id: m.id },
          data: { status: 'SENT', providerMessageId: messageId, sentAt: new Date() },
        });
        sent += 1;
      } catch (err) {
        await prisma.campaignMessage.update({
          where: { id: m.id },
          data: { status: 'FAILED', reason: String(err.message).slice(0, 250) },
        });
      }
    }
  } finally {
    // Always release the campaign, even if something crashed mid-batch.
    const count = (status) =>
      prisma.campaignMessage.count({ where: { campaignId: campaign.id, status } });

    const [sentCount, failedCount, skippedCount, pendingCount] = await Promise.all([
      count('SENT'),
      count('FAILED'),
      count('SKIPPED'),
      count('PENDING'),
    ]);

    remaining = pendingCount;

    updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: {
        status: pendingCount > 0 ? 'PARTIAL' : 'COMPLETED',
        sentCount,
        failedCount,
        skippedCount,
      },
    });
  }

  res.json({
    success: true,
    campaign: updated,
    sentThisClick: sent,
    remaining,
    batchSize: BATCH_SIZE,
  });
});

module.exports = router;