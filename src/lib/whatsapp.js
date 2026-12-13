const crypto = require('crypto')
const config = require('../config')

// One place that talks whatsapp, its for mock now later the Meta
// Cloud API call goes in the else part and nothing else to change
async function sendTemplate({to, templateName, language, text}){
    if(config.whatsapp.provider === 'mock'){
        // numbers ending with "00" fail on purpose so failures can be tested
        if(to.endsWith('00')){
            throw new Error('Mock: This Number is not available in WhatsApp')
        }
        console.log(`[MOCK WHATSAPP] ${to} (${language}) ${templateName}: ${text}`)
        return{messageId: 'mock_' + crypto.randomUUID() }
    }
    throw new Error('Real WhatsApp Provider is not connected yet')
}
async function sendText({ to, text }) {
  if (config.whatsapp.provider === 'mock') {
    console.log(`[MOCK WHATSAPP] ${to} reply: ${text}`);
    return { messageId: 'mock_' + crypto.randomUUID() };
  }
  throw new Error('Real WhatsApp Provider is not connected yet');
}

module.exports = { sendTemplate, sendText };