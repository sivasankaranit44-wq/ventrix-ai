const express = require('express');
const { z } = require('zod');
const prisma = require('../../lib/prisma');
const config = require('../../config');
const whatsapp = require('../../lib/whatsapp');
const { requireAuth, requireActive } = require('../../middleware/auth');
const { HttpError } = require('../../middleware/errors');

const router = express.Router();
router.use(requireAuth, requireActive);

router.get('/messages', async (req, res) => {
  const messages = await prisma.message.findMany({
    where: { businessId: req.businessId },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  res.json({ success: true, messages: messages.reverse() });
});

router.get('/auto-reply', async (req, res) => {
  const b = await prisma.business.findUnique({ where: { id: req.businessId } });
  res.json({ success: true, enabled: b.autoReplyEnabled, text: b.autoReplyText || '' });
});

router.put('/auto-reply', async (req, res) => {
  const data = z.object({
    enabled: z.boolean(),
    text: z.string().trim().min(1).max(1000),
  }).parse(req.body);

  await prisma.business.update({
    where: { id: req.businessId },
    data: { autoReplyEnabled: data.enabled, autoReplyText: data.text },
  });
  res.json({ success: true });
});

router.get('/contacts', async (req, res) => {
  const contacts = await prisma.contact.findMany({
    where: { businessId: req.businessId },
    select: { name: true, phone: true },
  });
  res.json({ success: true, contacts });
});

router.post('/send', async (req, res) => {
  const { phone, text } = z.object({
    phone: z.string().min(8).max(20),
    text: z.string().trim().min(1).max(1000),
  }).parse(req.body);
  const businessId = req.businessId;

  // free text is allowed only within 24 hours of the customer's last message
  const recent = await prisma.message.findFirst({
    where: { businessId, phone, direction: 'IN', createdAt: { gt: new Date(Date.now() - 86400000) } },
  });
  if (!recent) throw new HttpError(409, '24 hour reply window is closed. Use a template campaign.');

  const sent = await whatsapp.sendText({ to: phone, text });
  await prisma.message.create({
    data: { businessId, phone, text, direction: 'OUT', providerMessageId: sent.messageId },
  });
  res.json({ success: true });
});

// Testing only: pretends a customer sent a message
router.post('/simulate', async (req, res) => {
  if (config.whatsapp.provider !== 'mock') throw new HttpError(404, 'Not available.');

  const { phone, text } = z.object({
    phone: z.string().trim().min(8).max(20),
    text: z.string().trim().min(1).max(1000),
  }).parse(req.body);
  const businessId = req.businessId;

  await prisma.message.create({ data: { businessId, phone, text, direction: 'IN' } });

  if (text.toUpperCase() === 'STOP') {
    await prisma.contact.updateMany({
      where: { businessId, phone },
      data: { consentStatus: 'OPTED_OUT', optedOutAt: new Date() },
    });
    return res.json({ success: true, autoReplied: false });
  }

  // mock only, so no hourly limit here (the demo can repeat messages)
  const business = await prisma.business.findUnique({ where: { id: businessId } });
  if (!business.autoReplyEnabled || !business.autoReplyText) {
    return res.json({ success: true, autoReplied: false });
  }

  const sent = await whatsapp.sendText({ to: phone, text: business.autoReplyText });
  await prisma.message.create({
    data: {
      businessId, phone, direction: 'OUT', isAuto: true,
      text: business.autoReplyText, providerMessageId: sent.messageId,
    },
  });
  res.json({ success: true, autoReplied: true });
});

// Testing only: removes demo chats
router.post('/demo/clear', async (req, res) => {
  if (config.whatsapp.provider !== 'mock') throw new HttpError(404, 'Not available.');
  const { phones } = z.object({ phones: z.array(z.string().max(20)).max(10) }).parse(req.body);
  const r = await prisma.message.deleteMany({
    where: { businessId: req.businessId, phone: { in: phones } },
  });
  res.json({ success: true, deleted: r.count });
});

module.exports = router;