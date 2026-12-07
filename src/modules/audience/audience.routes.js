const express = require("express");
const { z } = require("zod");
const prisma = require("../../lib/prisma");
const { HttpError } = require("../../middleware/errors");
const { requireAuth } = require("../../middleware/auth");

const router = express.Router();
router.use(requireAuth);

const LEAD_STATUSES = ["FRESH_LEAD", "CUSTOMER", "HOT_LEAD", "INTERESTED", "FOLLOW_UP"];

const audienceSchema = z.object({
  type: z.enum(["ALL", "LEAD_STATUS", "GROUP"]),
  leadStatus: z.enum(LEAD_STATUSES).optional(),
  groupId: z.union([z.string(), z.number()]).optional(),
});

// Campaign um preview um idhaye use pannum
async function findAudienceContacts(businessId, a) {
  const where = { businessId };
  let label = "All contacts";

  if (a.type === "LEAD_STATUS") {
    if (!a.leadStatus) throw new HttpError(400, "Choose a lead status.");
    where.leadStatus = a.leadStatus;
    label = a.leadStatus;
  }

  if (a.type === "GROUP") {
    if (a.groupId === undefined) throw new HttpError(400, "Choose a group.");
    const gid = typeof a.groupId === "string" && /^\d+$/.test(a.groupId) ? Number(a.groupId) : a.groupId;

    const group = await prisma.group.findFirst({ where: { id: gid, businessId } });
    if (!group) throw new HttpError(404, "Group not found.");
    label = group.name;

    const members = await prisma.groupMember.findMany({
      where: { groupId: gid },
      select: { contactId: true },
    });
    where.id = { in: members.map((m) => m.contactId) };
  }

  const contacts = await prisma.contact.findMany({
    where,
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, phone: true, language: true, consentStatus: true },
  });

  return { contacts, label };
}

async function resolveAudience(businessId, a) {
  const { contacts } = await findAudienceContacts(businessId, a);
  const sendable = contacts.filter((c) => c.consentStatus === "OPTED_IN");
  return { sendable, optedOut: contacts.length - sendable.length, total: contacts.length };
}

// POST /api/v1/audience/preview  (nothing is sent or saved)
router.post("/preview", async (req, res) => {
  const a = audienceSchema.parse(req.body);
  const { sendable, optedOut, total } = await resolveAudience(req.businessId, a);

  res.json({
    success: true,
    total,
    willReceive: sendable.length,
    skippedOptOut: optedOut,
    sample: sendable.slice(0, 5).map(({ name, phone, language }) => ({ name, phone, language })),
  });
});

module.exports = router;
module.exports.resolveAudience = resolveAudience;
module.exports.findAudienceContacts = findAudienceContacts;
module.exports.audienceSchema = audienceSchema;