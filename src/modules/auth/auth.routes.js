const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { rateLimit } = require('express-rate-limit');

const config = require('../../config');
const prisma = require('../../lib/prisma');
const { hashToken } = require('../../lib/tokens');
const { createSession, clearSessionCookie } = require('../../lib/session');
const { requireAuth } = require('../../middleware/auth');
const { accountStatus } = require('../../lib/account');
const { HttpError } = require('../../middleware/errors');

const router = express.Router();

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_WAIT_MS = 60 * 1000;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => !config.isProd,
  message: { error: 'Too many attempts. Please wait 15 minutes and try again.' },
});

// ---------- Validation ----------

function normalizePhone(value) {
  let digits = value.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = '91' + digits;
  return digits.length < 11 || digits.length > 15 ? null : '+' + digits;
}

const phone = z.string().transform(normalizePhone)
  .refine((v) => v !== null, 'Enter a valid WhatsApp number, e.g. +91 98765 43210.');

const signupSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(100),
  businessName: z.string().trim().min(2, 'Enter your business name.').max(150),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  phone,
});
const sendSchema = z.object({ phone });
const verifySchema = z.object({
  phone,
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the six-digit code.'),
});

// ---------- Helpers ----------

// Real WhatsApp delivery is not configured yet.
function assertDelivery() {
  if (config.isProd || process.env.PHONE_OTP_DEV_LOG !== 'true') {
    throw new HttpError(503, 'OTP delivery is not configured yet.');
  }
}

function hashLoginOtp(userId, number, code) {
  const secret = process.env.PHONE_OTP_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('PHONE_OTP_SECRET must contain at least 32 characters.');
  }
  return crypto.createHmac('sha256', secret)
    .update(`login:${userId}:${number}:${code}`)
    .digest('hex');
}

async function sendLoginCode(user) {
  const old = await prisma.phoneVerification.findUnique({ where: { userId: user.id } });
  if (old && Date.now() - old.updatedAt.getTime() < RESEND_WAIT_MS) {
    throw new HttpError(429, 'Please wait 60 seconds before requesting another code.');
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  const record = {
    phone: user.phone,
    codeHash: hashLoginOtp(user.id, user.phone, code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
    attempts: 0,
  };
  await prisma.phoneVerification.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...record },
    update: record,
  });

  console.log(`[DEV ONLY] OTP for ${user.phone}: ${code}`);
}

// Creates a new account, or fixes the details of an unfinished OTP signup.
async function saveSignup(existing, data) {
  const owner = await prisma.user.findUnique({ where: { email: data.email } });
  if (owner && owner.id !== existing?.id) {
    throw new HttpError(409, 'This email is already registered.');
  }

  const details = { fullName: data.fullName, email: data.email };

  if (!existing) {
    const business = await prisma.business.create({
      data: {
        name: data.businessName,
        users: { create: { ...details, phone: data.phone, role: 'OWNER' } },
      },
      include: { users: true },
    });
    return business.users[0];
  }

  // Older password accounts are left unchanged.
  if (existing.passwordHash) return existing;

  return prisma.user.update({
    where: { id: existing.id },
    data: { ...details, business: { update: { name: data.businessName } } },
  });
}

async function profileWithAccount(user, business) {
  const account = await accountStatus(user);
  return {
    user: {
      id: user.id, fullName: user.fullName, email: user.email, phone: user.phone,
      role: user.role, avatarUrl: user.avatarUrl, createdAt: user.createdAt,
    },
    business: { id: business.id, name: business.name, timezone: business.timezone },
    account,
    plan: { active: account.paid },
  };
}

// ---------- Routes ----------

// Creates the account and sends the OTP. No session until the OTP is verified.
router.post('/signup', authLimiter, async (req, res) => {
  const data = signupSchema.parse(req.body);
  assertDelivery();

  const existing = await prisma.user.findUnique({ where: { phone: data.phone } });
  if (existing?.phoneVerifiedAt) {
    throw new HttpError(409, 'This mobile number is already registered. Please log in.');
  }

  const user = await saveSignup(existing, data);
  await sendLoginCode(user);
  res.status(201).json({ message: 'Code sent.', phone: user.phone });
});

router.post('/login/send-code', authLimiter, async (req, res) => {
  const data = sendSchema.parse(req.body);
  assertDelivery();

  const user = await prisma.user.findUnique({ where: { phone: data.phone } });
  if (!user) throw new HttpError(404, 'No account with this number. Please sign up.');

  await sendLoginCode(user);
  res.json({ message: 'Code sent.' });
});

// Used by both signup and login.
router.post('/login/verify', authLimiter, async (req, res) => {
  const data = verifySchema.parse(req.body);
  const bad = new HttpError(400, 'Incorrect or expired code.');

  const user = await prisma.user.findUnique({
    where: { phone: data.phone },
    include: { business: true },
  });
  if (!user) throw bad;

  // Count the attempt first, so parallel guesses cannot pass the limit.
  const counted = await prisma.phoneVerification.updateMany({
    where: { userId: user.id, attempts: { lt: MAX_ATTEMPTS }, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  if (counted.count === 0) throw bad;

  // Deleting the matching code makes it single use.
  const used = await prisma.phoneVerification.deleteMany({
    where: { userId: user.id, codeHash: hashLoginOtp(user.id, user.phone, data.otp) },
  });
  if (used.count === 0) throw bad;

  if (!user.phoneVerifiedAt) {
    // First proof of ownership: end any older sessions.
    await prisma.session.deleteMany({ where: { userId: user.id } });
    user.phoneVerifiedAt = new Date();
    await prisma.user.update({
      where: { id: user.id },
      data: { phoneVerifiedAt: user.phoneVerifiedAt },
    });
  }

  await createSession(user, req, res);
  res.json(await profileWithAccount(user, user.business));
});

router.post('/logout', async (req, res) => {
  const token = req.cookies?.[config.session.cookieName];
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json(await profileWithAccount(req.user, req.business));
});

module.exports = router;