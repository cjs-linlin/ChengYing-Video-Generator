'use strict';
// Diagnostic only: one owned headless executable, no existing app/window.
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto'),{spawn}=require('node:child_process'),net=require('node:net');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const executable=path.resolve(process.argv[2]),root=path.join(__dirname,'.cache','stage7',randomUUID()),profile=path.join(root,'profile');await fs.mkdir(path.join(profile,'temp'),{recursive:true});
 const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
 const log=path.join(root,'electron.log'),env={...process.env,TEMP:path.join(profile,'temp'),TMP:path.join(profile,'temp'),TMPDIR:path.join(profile,'temp'),ELECTRON_ENABLE_LOGGING:'1',ELECTRON_LOG_FILE:log};delete env.ELECTRON_RUN_AS_NODE;
 const args=[`--studio-profile-root=${profile}`,'--studio-headless',`--remote-debugging-port=${port}`,'--enable-logging=file',`--log-file=${log}`];
 const child=spawn(executable,args,{env,cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exit;child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const ended=new Promise(resolve=>child.once('exit',(code,signal)=>{exit={pid:child.pid,code,signal};resolve(exit);}));
 const report={root,executable,args,pid:child.pid};
 try{const deadline=Date.now()+20000;while(Date.now()<deadline&&!exit){try{report.version=await fetch(`http://127.0.0.1:${port}/json/version`).then(r=>r.json());report.targets=await fetch(`http://127.0.0.1:${port}/json/list`).then(r=>r.json());break;}catch{}await sleep(200);}report.alive=!exit;}
 finally{if(!exit){child.kill();report.forced=true;}report.exit=await ended;report.stdout=stdout;report.stderr=stderr;report.nativeLog=await fs.readFile(log,'utf8').catch(()=>null);await fs.writeFile(path.join(root,'ui-stage7-package-launch-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));process.exitCode=report.version?0:1;}
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
