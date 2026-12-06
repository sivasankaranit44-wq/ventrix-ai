const express = require('express')
const {z, success} = require('zod')
const prisma = require('../../lib/prisma')
const {requireAuth,requireActive} = require('../../middleware/auth')
const{HttpError} = require('../../middleware/errors')
const { whatsapp } = require('../../config')
const { business } = require('../../lib/prisma')
const {normalizePhone} = require('../../lib/phone')

const router = express.Router()

const nameField = z.string().trim().min(1, 'Group Name is required').max(100)

// invite link is saved only reference (App can't read or message in the group)
const linkField = z.string().trim().max(191).refine((v)=> v ===''||v.startsWith('https://chat.whatsapp.com/'), 'Enter a valid WhatsApp group invite link')

const idList = z.array(z.string()).max(1000)
const createSchema = z.object({
    name:nameField,
    whatsappLink: linkField.optional(),
    contactIds: idList.optional(),
})

const updateSchema=z.object({
    name:nameField.optional(),
    whatsappLink: linkField.optional(),
    addContactIds: idList.optional(),
    removeContactIds: idList.optional()
})

router.use(requireAuth)
router.use(requireActive)

// having ids only that belongs to the business
async function ownedContactIds(businessId,ids =[]){
    const unique = [...new Set(ids)]
    if(unique.length === 0) return[]

    const rows =await prisma.contact.findMany({
        where:{businessId, id:{in:unique}},
        select:{id:true}
    })

    return rows.map((r)=>r.id)
}

function isDuplicateName(err){
    return err && err.code === 'P2002'
}

// Get /api/v1/groups
router.get('/',async(req,res)=>{
    const groups = await prisma.group.findMany({
        where: {businessId: req.businessId},
        orderBy:{updatedAt: 'desc'},
        include:{_count:{select:{members:true}}},
    })

    res.json({
        success:true,
        groups:groups.map((g)=>({
            id: g.id,
            name:g.name,
            whatsappLink: g.whatsappLink,
            memberCount: g._count.members,
            createdAt:g.createdAt,
            updatedAt:g.updatedAt,
        }))
    })
})

// get /api/v1/groups/:id (group+its contacts)
router.get('/:id', async(req,res)=>{
    const group = await prisma.group.findFirst({
        where:{id:req.params.id, businessId:req.businessId},
        include:{
            members:{
                orderBy:{addedAt:'desc'},
                include:{
                    contact:{
                        select:{
                            id:true,
                            name: true,
                            phone: true,
                            language: true,
                            leadStatus:true,
                            consentStatus:true
                        }
                    }
                }
            }
        }
    })

    if(!group) throw new HttpError(404,'Group Not found!')

    res.json({
        success:true,
        group:{
            id:group.id,
            name:group.name,
            whatsappLink:group.members.Length,
            memberCount:group.createdAt,
            createdAt: group.createdAt,
            updatedAt: group.updatedAt,
            members: group.members.map((m)=>m.contact),
        }
    })
})
// POST /api/v1/groups
// Body: {name,whatsAppLink?, contactIds?:[]}
router.post('/',async(req,res)=>{
    const data = createSchema.parse(req.body)
    const ids = await ownedContactIds(req.businessId,data.contactIds)

    try{
        const group = await prisma.group.create({
            data:{
                name: data.name,
                whatsappLink: data.whatsappLink || null,
                businessId: req.businessId,
                members: {create:ids.map((contactId)=>({contactId}))}
            }
        })

        res.status(201).json({
            success:true,
            group:{id:group.id, name:group.name, memberCount:ids.length}
        })
    } catch(err){
        if(isDuplicateName(err)){
            throw new HttpError(409, 'A Group with this name already Exists')
        }
        throw err
    }
})
// PUT /api/v1/groups:id

router.put('/:id', async (req, res) => {
  const data = updateSchema.parse(req.body);

  const group = await prisma.group.findFirst({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (!group) throw new HttpError(404, 'Group not found.');

  const addIds = await ownedContactIds(req.businessId, data.addContactIds);
  const removeIds = data.removeContactIds || [];

  const update = { updatedAt: new Date() };
  if (data.name !== undefined) update.name = data.name;
  if (data.whatsappLink !== undefined) update.whatsappLink = data.whatsappLink || null;

  try {
    await prisma.$transaction([
      prisma.group.update({ where: { id: group.id }, data: update }),
      prisma.groupMember.deleteMany({
        where: { groupId: group.id, contactId: { in: removeIds } },
      }),
      prisma.groupMember.createMany({
        data: addIds.map((contactId) => ({ groupId: group.id, contactId })),
        skipDuplicates: true,
      }),
    ]);
  } catch (err) {
    if (isDuplicateName(err)) {
      throw new HttpError(409, 'A group with this name already exists.');
    }
    throw err;
  }

  const memberCount = await prisma.groupMember.count({
    where: { groupId: group.id },
  });

  res.json({ success: true, memberCount });
});

// DELETE /api/v1/groups/:id  (only the group; contacts stay safe)
router.delete('/:id', async (req, res) => {
  const result = await prisma.group.deleteMany({
    where: { id: req.params.id, businessId: req.businessId },
  });

  if (result.count === 0) throw new HttpError(404, 'Group not found.');

  res.json({ success: true });
});

// ---------- Import Group List ----------
// One row per member: group name + phone (+ name, needed only for numbers not in Contacts yet)
const groupRowSchema = z.object({
  row: z.any().optional(),
  group: z.any(),
  phone: z.any(),
  name: z.any().optional(),
});

const groupImportSchema = z.object({
  rows: z.array(groupRowSchema).min(1, 'No rows to import.').max(2000, 'Import up to 2000 rows at a time.'),
});

const groupConfirmSchema = groupImportSchema.extend({
  consentConfirmed: z.literal(true, {
    error: 'Confirm that these contacts agreed to receive your WhatsApp messages.',
  }),
});

async function analyseGroupRows(businessId, rows) {
  const invalid = [];
  const clean = [];
  const seen = new Set();

  rows.forEach((r, i) => {
    const row = Number(r.row) || i + 2;
    const group = String(r.group ?? '').trim().slice(0, 100);
    const rawPhone = String(r.phone ?? '').trim();
    const phone = normalizePhone(rawPhone);
    const name = String(r.name ?? '').trim().slice(0, 100);
    const bad = (reason) => invalid.push({ row, group, phone: rawPhone, reason });

    if (!group) return bad('Group name is missing.');
    if (!phone) return bad('Phone number is not valid.');

    const key = group.toLowerCase() + '|' + phone;
    if (seen.has(key)) return bad('Duplicate in this file.');
    seen.add(key);

    clean.push({ row, group, phone, name });
  });

  const phones = [...new Set(clean.map((c) => c.phone))];
  const [contacts, existingGroups] = await Promise.all([
    phones.length
      ? prisma.contact.findMany({
          where: { businessId, phone: { in: phones } },
          select: { id: true, phone: true },
        })
      : [],
    prisma.group.findMany({ where: { businessId }, select: { id: true, name: true } }),
  ]);

  const contactIdByPhone = new Map(contacts.map((c) => [c.phone, c.id]));
  const groupByLower = new Map(existingGroups.map((g) => [g.name.toLowerCase(), g]));

  // first non-empty name given for each phone anywhere in the file
  const nameByPhone = new Map();
  clean.forEach((c) => {
    if (c.name && !nameByPhone.has(c.phone)) nameByPhone.set(c.phone, c.name);
  });

  const byGroup = new Map();
  const newContacts = new Map();

  clean.forEach((c) => {
    if (!contactIdByPhone.has(c.phone)) {
      const name = nameByPhone.get(c.phone);
      if (!name) {
        invalid.push({
          row: c.row,
          group: c.group,
          phone: c.phone,
          reason: 'Not in your contacts and no name given.',
        });
        return;
      }
      newContacts.set(c.phone, name);
    }

    const key = c.group.toLowerCase();
    if (!byGroup.has(key)) {
      const existing = groupByLower.get(key);
      byGroup.set(key, {
        id: existing ? existing.id : null,
        name: existing ? existing.name : c.group,
        exists: Boolean(existing),
        phones: new Set(),
      });
    }
    byGroup.get(key).phones.add(c.phone);
  });

  invalid.sort((a, b) => a.row - b.row);
  return { invalid, byGroup, newContacts };
}

// POST /api/v1/groups/import/preview  (nothing is saved)
router.post('/import/preview', async (req, res) => {
  const { rows } = groupImportSchema.parse(req.body);
  const a = await analyseGroupRows(req.businessId, rows);

  const groups = [...a.byGroup.values()].map((g) => ({
    name: g.name,
    exists: g.exists,
    members: g.phones.size,
    newContacts: [...g.phones].filter((p) => a.newContacts.has(p)).length,
  }));

  res.json({
    success: true,
    totals: {
      rows: rows.length,
      groups: groups.length,
      members: groups.reduce((n, g) => n + g.members, 0),
      newContacts: a.newContacts.size,
      invalid: a.invalid.length,
    },
    groups,
    invalid: a.invalid,
  });
});

// POST /api/v1/groups/import  (confirm: re-checks, then saves everything together)
router.post('/import', async (req, res) => {
  const { rows } = groupConfirmSchema.parse(req.body);
  const a = await analyseGroupRows(req.businessId, rows);

  if (a.byGroup.size === 0) throw new HttpError(400, 'There is nothing valid to import.');

  const result = await prisma.$transaction(
    async (tx) => {
      let contactsCreated = 0;
      if (a.newContacts.size) {
        const created = await tx.contact.createMany({
          data: [...a.newContacts].map(([phone, name]) => ({
            name,
            phone,
            businessId: req.businessId,
            consentSource: 'GROUP_IMPORT',
            consentAt: new Date(),
          })),
          skipDuplicates: true,
        });
        contactsCreated = created.count;
      }

      const allPhones = [...new Set([...a.byGroup.values()].flatMap((g) => [...g.phones]))];
      const found = await tx.contact.findMany({
        where: { businessId: req.businessId, phone: { in: allPhones } },
        select: { id: true, phone: true },
      });
      const idByPhone = new Map(found.map((c) => [c.phone, c.id]));

      let groupsCreated = 0;
      let groupsUpdated = 0;
      let membersAdded = 0;

      for (const g of a.byGroup.values()) {
        let groupId = g.id;
        if (!groupId) {
          const created = await tx.group.create({
            data: { name: g.name, businessId: req.businessId },
          });
          groupId = created.id;
          groupsCreated++;
        } else {
          groupsUpdated++;
        }

        const data = [...g.phones]
          .map((p) => ({ groupId, contactId: idByPhone.get(p) }))
          .filter((m) => m.contactId);

        const added = await tx.groupMember.createMany({ data, skipDuplicates: true });
        membersAdded += added.count;
        await tx.group.update({ where: { id: groupId }, data: { updatedAt: new Date() } });
      }

      return { groupsCreated, groupsUpdated, membersAdded, contactsCreated };
    },
    { timeout: 30000 }
  );

  res.json({ success: true, ...result, invalid: a.invalid });
});
module.exports = router;