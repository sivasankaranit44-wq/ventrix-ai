function normalizePhone(value){
    if(typeof value !== 'string') return null;

    let digits = value.replace(/\D/g, '');

    if(digits.length === 11 && digits.startsWith('0')){
        digits = digits.slice(1);
    }

    if(digits.length === 10) digits = '91' + digits;

    if(digits.length <11 || digits.length> 15) return null;
    return '+' + digits;
}
module.exports = {normalizePhone}