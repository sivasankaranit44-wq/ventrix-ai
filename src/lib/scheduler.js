const prisma = require('./prisma')
const {sendNextBatch} = require('./campaign-sender')

const TICK_MS = 60 * 1000;
let running = false

async function runCampaign(id){
    const claimed = await prisma.campaign.updateMany({
        where: {id, status: 'SCHEDULED'},
        data: {status: 'PARTIAL'},
    });
    if(claimed.count === 0)return;

    try{
        let campaign = await prisma.campaign.findUnique({where:{id}});
        while(campaign){
            const r = await sendNextBatch(campaign);
            if(r.remaining === 0) break;
            campaign = r.campaign;
        }
        console.log("Scheduled campaign are finished:", id);
    } catch(err){
        console.log('Scheduled campaign falied:', id, err.message)
    }
}
async function tick(){
    if(running) return;
    running= true;
    try{
        const due = await prisma.campaign.findMany({
            where:{status: 'SCHEDULED', scheduledAt:{lte: new Date()}},
            orderBy:{scheduledAt: 'asc'},
            take:5,
            select: {id:true},
        });
        for (const c of due) await runCampaign(c.id);
    } catch(err){
        console.log("Scheduler tick failed:", err.message)
    } finally {
        running=false;
    }
    function startScheduler(){
        tick();
        return setInterval(tick,TICK_MS);
    }
}
module.exports = {startScheduler}