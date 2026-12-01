'use strict';
// Reads the Android string resources so source-reading tests can check the text behind R.string ids.
const fs=require('node:fs'),path=require('node:path');
const RES=path.join(__dirname,'../app/src/main/res');
function unescape(v){if(v.startsWith('"')&&v.endsWith('"'))v=v.slice(1,-1);return v.replace(/\\(['"@?])/g,'$1').replace(/\\n/g,'\n').replace(/&lt;/g,'<').replace(/&amp;/g,'&');}
function read(folder){const out={},xml=fs.readFileSync(path.join(RES,folder,'strings.xml'),'utf8');for(const m of xml.matchAll(/<string name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g))out[m[1]]=unescape(m[2]);return out;}
function folders(){return fs.readdirSync(RES).filter(d=>/^values(-|$)/.test(d)&&fs.existsSync(path.join(RES,d,'strings.xml'))).sort();}
module.exports={RES,read,folders,zh:()=>read('values-zh'),en:()=>read('values')};
