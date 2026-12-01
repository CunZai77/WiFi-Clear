// Shared by tests that run page scripts in a vm sandbox: the interface language for tests is 简体中文 unless
// WIFI_LANG says otherwise, and sandboxes get the same WifiI18n the browser loads before every other script.
process.env.WIFI_LANG=process.env.WIFI_LANG||'zh-CN';
const I18N=require('../app/src/main/assets/i18n.js');
module.exports={I18N,with:sandbox=>Object.assign(sandbox,{WifiI18n:I18N,I18N,T:I18N.t})};
