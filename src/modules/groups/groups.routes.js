const express = require('express')
const {z, success} = require('zod')
const prisma = require('../../lib/prisma')
const {requireAuth,requireActive} = require('../../middleware/auth')
const{HttpError} = require('../../middleware/errors')
const { whatsapp } = require('../../config')
const { business } = require('../../lib/prisma')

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

module.exports = router;