const config = require('../config');
const prisma = require('./prisma');

async function hasActivePlan(businessId) {
  const plan = await prisma.subscription.findFirst({
    where: {
      businessId,
      status: 'ACTIVE',
      OR: [
        { currentPeriodEnd: null },
        { currentPeriodEnd: { gt: new Date() } },
      ],
    },
  });

  return Boolean(plan);
}

async function accountStatus(user) {
  const paid =
    config.dev.skipPayment || (await hasActivePlan(user.businessId));

  const phoneVerified =
    config.dev.skipPhoneVerify || Boolean(user.phoneVerifiedAt);

  const nextStep = paid ? 'dashboard' : 'payment';

  return { paid, phoneVerified, nextStep };
}

module.exports = { accountStatus };