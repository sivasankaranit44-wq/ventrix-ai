const express = require("express");
const { z } = require("zod");
const prisma = require("../../lib/prisma");
const { HttpError } = require("../../middleware/errors");
const { requireAuth } = require("../../middleware/auth");

const router = express.Router();
router.use(requireAuth);

const LEAD_STATUSES = ["FRESH_LEAD", "CUSTOMER", "HOT_LEAD", "INTERESTED", "FOLLOW_UP"];
const LEAD_LABELS = {
  FRESH_LEAD: "Fresh leads",
  CUSTOMER: "Customers",
  HOT_LEAD: "Hot leads",
  INTERESTED: "Interested",
  FOLLOW_UP: "Follow up",
};

const sourceSchema = z.object({
  type: z.enum(["ALL", "LEAD_STATUS", "GROUP"]),
  leadStatus: z.enum(LEAD_STATUSES).optional(),
  groupId: z.union([z.string(), z.number()]).optional(),
});

// Old shape { type, leadStatus, groupId } still works.
// New shape: sources[] (many groups / statuses) + addContactIds[] + removeContactIds[]
const audienceSchema = z.object({
  type: z.enum(["ALL", "LEAD_STATUS", "GROUP"]).optional(),
  leadStatus: z.enum(LEAD_STATUSES).optional(),
  groupId: z.union([z.string(), z.number()]).optional(),
  sources: z.array(sourceSchema).max(20).optional(),
  addContactIds: z.array(z.string()).max(1000).optional(),
  removeContactIds: z.array(z.string()).max(1000).optional(),
});

function normalizeSources(a) {
  if (a.sources && a.sources.length) return a.sources;
  if (a.type) return [{ type: a.type, leadStatus: a.leadStatus, groupId: a.groupId }];
  return [];
}

// Campaign um preview um idhaye use pannum
async function findAudienceContacts(businessId, a) {
  const sources = normalizeSources(a);
  const addIds = [...new Set(a.addContactIds ?? [])];
  const removeIds = [...new Set(a.removeContactIds ?? [])];

  if (!sources.length && !addIds.length) throw new HttpError(400, "Choose an audience.");

  let all = false;
  const statuses = new Set();
  const groupIds = new Set();
  const labels = [];

  for (const s of sources) {
    if (s.type === "ALL") {
      all = true;
      labels.push("All contacts");
    } else if (s.type === "LEAD_STATUS") {
      if (!s.leadStatus) throw new HttpError(400, "Choose a lead status.");
      statuses.add(s.leadStatus);
      labels.push(LEAD_LABELS[s.leadStatus] || s.leadStatus);
    } else if (s.type === "GROUP") {
      if (s.groupId === undefined || s.groupId === "") throw new HttpError(400, "Choose a group.");
      groupIds.add(String(s.groupId));
    }
  }

  const contactIds = new Set(addIds);

  if (groupIds.size) {
    const ids = [...groupIds];
    const groups = await prisma.group.findMany({
      where: { id: { in: ids }, businessId },
      select: { id: true, name: true },
    });
    if (groups.length !== ids.length) throw new HttpError(404, "Group not found.");
    groups.forEach((g) => labels.push(g.name));

    const members = await prisma.groupMember.findMany({
      where: { groupId: { in: ids } },
      select: { contactId: true },
    });
    members.forEach((m) => contactIds.add(m.contactId));
  }

  if (!sources.length) labels.push("Custom audience");
  else if (addIds.length) labels.push(`+${addIds.length} added`);

  const or = [];
  if (statuses.size) or.push({ leadStatus: { in: [...statuses] } });
  if (contactIds.size) or.push({ id: { in: [...contactIds] } });

  // businessId is always in the where, so another business's contact ids can never match
  const where = { businessId };
  const label = labels.join(", ").slice(0, 180);

  if (!all) {
    if (!or.length) return { contacts: [], label };
    where.OR = or;
  }
  if (removeIds.length) where.NOT = { id: { in: removeIds } };

  // One query = each contact once, so overlap across groups is deduped automatically
  const contacts = await prisma.contact.findMany({
    where,
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, phone: true, language: true, leadStatus: true, consentStatus: true },
  });

  return { contacts, label };
}

async function resolveAudience(businessId, a) {
  const { contacts, label } = await findAudienceContacts(businessId, a);
  const sendable = contacts.filter((c) => c.consentStatus === "OPTED_IN");
  return { contacts, sendable, optedOut: contacts.length - sendable.length, total: contacts.length, label };
}

// POST /api/v1/audience/preview  (nothing is sent or saved)
router.post("/preview", async (req, res) => {
  const a = audienceSchema.parse(req.body);
  const r = await resolveAudience(req.businessId, a);

  res.json({
    success: true,
    label: r.label,
    total: r.total,
    willReceive: r.sendable.length,
    skippedOptOut: r.optedOut,
    contacts: r.contacts.slice(0, 1000).map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      language: c.language,
      leadStatus: c.leadStatus,
      optedOut: c.consentStatus !== "OPTED_IN",
    })),
    sample: r.sendable.slice(0, 5).map(({ name, phone, language }) => ({ name, phone, language })),
  });
});

// GET /api/v1/audience/contacts?q=  (search box for "Add contact")
router.get("/contacts", async (req, res) => {
  const q = String(req.query.q ?? "").trim().slice(0, 50);
  const where = { businessId: req.businessId };
  if (q) where.OR = [{ name: { contains: q } }, { phone: { contains: q } }];

  const contacts = await prisma.contact.findMany({
    where,
    orderBy: { name: "asc" },
    take: 30,
    select: { id: true, name: true, phone: true, leadStatus: true, consentStatus: true },
  });

  res.json({ success: true, contacts });
});

module.exports = router;
module.exports.resolveAudience = resolveAudience;
module.exports.findAudienceContacts = findAudienceContacts;
module.exports.audienceSchema = audienceSchema;