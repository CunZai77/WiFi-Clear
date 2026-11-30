const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname),source=path.join(root,'app/src/main/assets'),target=path.join(root,'app/src/main/compatAssets');
const babel=require('@babel/core'),preset=require('@babel/preset-env');
fs.mkdirSync(target,{recursive:true});
let count=0;
function copyTree(from,to){
 fs.mkdirSync(to,{recursive:true});
 for(const entry of fs.readdirSync(from,{withFileTypes:true})){
  const input=path.join(from,entry.name),output=path.join(to,entry.name);
  if(entry.isDirectory()){copyTree(input,output);continue;}
  if(entry.name.endsWith('.js')){
   const result=babel.transformSync(fs.readFileSync(input,'utf8'),{filename:entry.name,babelrc:false,configFile:false,sourceType:'script',compact:true,comments:false,sourceMaps:false,presets:[[preset,{targets:{chrome:'58'},modules:false,bugfixes:true}]]});
   fs.writeFileSync(output,result.code+'\n');count++;
  }else fs.copyFileSync(input,output);
 }
}
copyTree(source,target);
console.log('COMPAT_ASSETS_OK '+count+' scripts; target=Chrome 58; output='+target);
