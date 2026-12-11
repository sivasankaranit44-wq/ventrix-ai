const prisma = require('./prisma');
const whatsapp = require('./whatsapp');
const { HttpError } = require('../middleware/errors');

const BATCH_SIZE = 100;

// {{1}} is the contact's name. {{2}}, {{3}}... come from the campaign's params.
function renderBody(body, name, params) {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n) => {
    const i = Number(n);
    return i === 1 ? name : params[i - 2] ?? '';
  });
}

// Sends the next batch of up to 100 messages for one campaign.
async function sendNextBatch(campaign) {
  const businessId = campaign.businessId;

  // Only one caller can claim the campaign, so a double click cannot send twice.
  const claimed = await prisma.campaign.updateMany({
    where: { id: campaign.id, businessId, status: { in: ['DRAFT', 'PARTIAL'] } },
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
        where: { businessId, id: { in: pending.map((m) => m.templateId).filter(Boolean) } },
      })
    ).map((t) => [t.id, t])
  );

  // Contacts can opt out or be deleted after the campaign is created, so check again now.
  const allowed = new Set(
    (
      await prisma.contact.findMany({
        where: { businessId, id: { in: pending.map((m) => m.contactId) }, consentStatus: 'OPTED_IN' },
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
      if (!allowed.has(m.contactId)) {
        await prisma.campaignMessage.update({
          where: { id: m.id },
          data: { status: 'SKIPPED', reason: 'Opted out or deleted before sending' },
        });
        continue;
      }

      try {
        const template = templates.get(m.templateId);
        if (!template) throw new Error('Template was deleted.');

        const text = renderBody(template.body, m.contactName, params);

        const { messageId } = await whatsapp.sendTemplate({
          to: m.phone,
          templateName: template.name,
          language: template.language,
          text,
        });

        await prisma.campaignMessage.update({
          where: { id: m.id },
          data: { status: 'SENT', providerMessageId: messageId, sentAt: new Date() },
        });
        sent += 1;

        // NEW: show it in the inbox. A failure here must not mark the message FAILED.
        await prisma.message
          .create({
            data: { businessId, phone: m.phone, direction: 'OUT', text, providerMessageId: messageId },
          })
          .catch((e) => console.error('Inbox save failed:', e.message));
      } catch (err) {
        await prisma.campaignMessage.update({
          where: { id: m.id },
          data: { status: 'FAILED', reason: String(err.message).slice(0, 250) },
        });
      }
    }
  } finally {
    // Always release the campaign, even if something crashed mid-batch.
    const count = (status) => prisma.campaignMessage.count({ where: { campaignId: campaign.id, status } });
    const [sentCount, failedCount, skippedCount, pendingCount] = await Promise.all([
      count('SENT'), count('FAILED'), count('SKIPPED'), count('PENDING'),
    ]);
    remaining = pendingCount;

    updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: {
        status: pendingCount > 0 ? 'PARTIAL' : 'COMPLETED',
        sentCount, failedCount, skippedCount,
      },
    });
  }

  return { campaign: updated, sent, remaining };
}

module.exports = { sendNextBatch, BATCH_SIZE };