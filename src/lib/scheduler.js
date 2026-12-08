const prisma = require('./prisma');
const { sendNextBatch } = require('./campaign-sender');

const TICK_MS = 60 * 1000;
let running = false;

async function runCampaign(id) {
  // Claim it, so two ticks (or two servers) never send the same campaign
  const claimed = await prisma.campaign.updateMany({
    where: { id, status: 'SCHEDULED' },
    data: { status: 'PARTIAL' },
  });
  if (claimed.count === 0) return;

  try {
    let campaign = await prisma.campaign.findUnique({ where: { id } });
    while (campaign) {
      const r = await sendNextBatch(campaign);
      console.log('Batch done:', id, 'sent', r.sent, 'remaining', r.remaining);
      if (r.remaining === 0) break;
      campaign = r.campaign;
    }
    console.log('Scheduled campaign finished:', id);
  } catch (err) {
    console.error('Scheduled campaign failed:', id, err.message);
  }
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const due = await prisma.campaign.findMany({
      where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      orderBy: { scheduledAt: 'asc' },
      take: 5,
      select: { id: true },
    });
    console.log(new Date().toLocaleTimeString(), '- scheduler tick, due:', due.length);
    for (const c of due) await runCampaign(c.id);
  } catch (err) {
    console.error('Scheduler tick failed:', err.message);
  } finally {
    running = false;
  }
}

function startScheduler() {
  tick(); // catches up on anything that came due while the server was off
  return setInterval(tick, TICK_MS);
}

module.exports = { startScheduler };