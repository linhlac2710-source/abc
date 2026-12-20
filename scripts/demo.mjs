import pg from 'pg';
import dotenv from 'dotenv';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'vite';
import {PDFDocument} from 'pdf-lib';

const smoke = process.argv.includes('--smoke');
const requestedPort = process.argv.find(arg=>arg.startsWith('--port='))?.slice('--port='.length);
const port = requestedPort || (process.argv.includes('--local') ? '3318' : '3317');
if(!/^\d+$/.test(port)||Number(port)<1||Number(port)>65535) throw Error('Invalid port');
const local = 'http://127.0.0.1:'+port;
const schema = 'sc_demo_'+randomBytes(12).toString('hex');
const secret = () => randomBytes(18).toString('base64url');
const teacher = secret(), student = secret(), admin = secret();
let agent, stage='build';
process.on('exit',()=>agent?.kill());
process.on('SIGINT',()=>process.exit());
process.on('SIGTERM',()=>process.exit());

async function call(base,route,token,body,status=200,method) {
  const headers={'ngrok-skip-browser-warning':'1',Origin:base};
  if(token) headers.Authorization='Bearer '+token;
  if(body instanceof Uint8Array) Object.assign(headers,{'Content-Type':'application/pdf','X-File-Name':'demo.pdf'});
  else if(body) { headers['Content-Type']='application/json'; body=JSON.stringify(body); }
  const r=await fetch(base+route,{method:method||(body?'POST':'GET'),headers,body,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(r.status!==status) throw Error('HTTP '+r.status+' '+route);
  if(status>=400||status===204) return;
  return route==='/'?r.text():r.json();
}
async function verify(base) {
  if(await call(base,'/') !== readFileSync('dist/'+schema+'/index.html','utf8')) throw Error('HTML');
  await call(base,'/api/auth/login',null,{username:'robert',password:'invalid'},401);
  await call(base,'/api/users','user-1',null,401);
  const login=async(username,password,role)=>(await call(base,'/api/auth/login',null,{username,password,role})).access_token;
  const t=await login('robert',teacher,'LECTURER'),s=await login('student',student,'STUDENT');
  const a=await login('admin',admin,'ADMIN');
  const adminUser=await call(base,'/api/auth/me',a);
  if(adminUser.role!=='ADMIN') throw Error('admin');
  await call(base,'/api/users/'+adminUser.id,a,null,409,'DELETE');
  await call(base,'/api/users',a);
  await call(base,'/api/users',t,null,403);
  await call(base,'/api/users/1',s,null,403,'DELETE');
  const health=await call(base,'/api/health',t);
  if(health.database!=='PostgreSQL'||health.ragPipeline!=='advanced-v1') throw Error('health');
  if((await call(base,'/api/auth/me',t)).role!=='LECTURER'||(await call(base,'/api/auth/me',s)).role!=='STUDENT') throw Error('roles');
  await call(base,'/api/classes',s,{},403);
  if(!(await call(base,'/api/classes',t)).length) throw Error('classes');
  console.log('OK HTML, PostgreSQL, advanced-v1, login, roles, classes');
  return {t,s,a};
}
async function exercise({t,s,a}) {
  const changedPassword = 'changed-'+secret();
  await call(local,'/api/auth/change-password',s,{current_password:'invalid',new_password:changedPassword},400);
  await call(local,'/api/auth/login',null,{username:'student',password:student,role:'STUDENT'},200);
  await call(local,'/api/auth/change-password',s,{current_password:student,new_password:changedPassword},200);
  await call(local,'/api/auth/login',null,{username:'student',password:changedPassword,role:'STUDENT'},200);
  await call(local,'/api/auth/login',null,{username:'student',password:student,role:'STUDENT'},401);
  console.log('OK password change and old-password rejection');
  const deletedUsername='delete-'+randomBytes(8).toString('hex');
  const deletedUser=await call(local,'/api/users',a,{
    username:deletedUsername,email:deletedUsername+'@example.test',full_name:'Deletion smoke test',role:'STUDENT',
  },201);
  await call(local,'/api/users/'+deletedUser.id,a,null,204,'DELETE');
  if((await call(local,'/api/users',a)).some(user=>user.id===deletedUser.id))
    throw Error('deleted user remained in user list');
  await call(local,'/api/auth/login',null,{username:deletedUsername,password:'12345678',role:'STUDENT'},401);
  const nextUsername='after-delete-'+randomBytes(8).toString('hex');
  const nextUser=await call(local,'/api/users',a,{
    username:nextUsername,email:nextUsername+'@example.test',full_name:'ID sequence smoke test',role:'STUDENT',
  },201);
  if(nextUser.id<=deletedUser.id) throw Error('deleted user ID was reused');
  await call(local,'/api/users/'+nextUser.id,a,null,204,'DELETE');
  console.log('OK persistent user deletion, authorization, and non-reused IDs');
  const post=(route,token,body,status=201)=>call(local,'/api/'+route,token,body,status);
  const qr=await post('classes/1/attendance/qr-sessions',t,{title:'Demo QR',start_time:new Date(Date.now()-10000),expires_at:new Date(Date.now()+600000)});
  await post('attendance/sessions/'+qr.id+'/qr-check-in',s,{qr_token:qr.qr_token},201);
  console.log('OK QR API');
  const asg=await post('classes/1/assignments',t,{title:'Demo'});
  await post('assignments/'+asg.id+'/submit',s,{content:'Demo answer'},201);
  console.log('OK assignment submission');
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText('Sample classroom lesson. Binary search and sorted arrays.');
  await post('lessons/1/documents',t,await pdf.save());
  console.log('OK lesson PDF');
}
async function main(){
  await build({build:{outDir:'dist/'+schema,emptyOutDir:false},logLevel:'error'});
  stage='PostgreSQL';
  const env=dotenv.parse(readFileSync('.env')); const url=new URL(env.DATABASE_URL);
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw Error('local only');
  const db=new pg.Client({connectionString:url.href});
  await db.connect();
  try {await db.query('CREATE SCHEMA '+schema)} finally {await db.end()}
  url.searchParams.set('options','-c search_path='+schema);
  const dir=mkdtempSync(path.join(tmpdir(),'sc-demo-'));
  writeFileSync('dist/'+schema+'/index.html','\n<!-- '+secret()+' -->\n',{flag:'a'});
  Object.assign(process.env,{NODE_ENV:'production',PORT:port,SC_DEMO_SCHEMA:schema,
    DATABASE_URL:url.href,AI_FILES_DIR:path.join(dir,'uploads'),SC_FREE_AI:'1',GEMINI_API_KEY:smoke?'':env.GEMINI_API_KEY || '',
    RAG_PIPELINE:'advanced-v1',RAG_RUNTIME_PROFILE:'local',SC_TEACHER:teacher,SC_STUDENT:student,SC_ADMIN:admin});
  stage='server';
  await import('../server.ts');
  await delay(350);
  stage='local API';
  const tokens=await verify(local);
  if(smoke){await exercise(tokens);process.exit(0)}
  const file=path.join(dir,'login.txt');
  writeFileSync(path.join(dir,'admin.txt'),'ADMIN admin '+admin+'\r\n',{flag:'wx',mode:0o600});
  console.log('Private admin file:',path.join(dir,'admin.txt'));
  writeFileSync(file,'LECTURER robert '+teacher+'\r\nSTUDENT student '+student+'\r\n',{flag:'wx',mode:0o600});
  console.log('Local demo:',local,'Private login file:',file);
  if(process.argv.includes('--verify-local')) { await (await import('./checkPublic.mjs')).checkPublic(local,tokens); process.exit(0); }
  if(process.argv.includes('--local')) return;
  stage='ngrok';
  const {LOCALAPPDATA,USERPROFILE,PATH,SystemRoot,TEMP,TMP,APPDATA}=process.env;
  const config=path.join(LOCALAPPDATA,'ngrok','ngrok.yml');
  if(process.argv.includes('--wait-token')){
    const invalid=()=>readFileSync(config,'utf8').includes('Get-Clipboard');
    if(invalid()) console.log('Waiting for ngrok configuration');
    while(invalid()) await delay(5000);
  }
  agent=spawn(path.join(LOCALAPPDATA,'SmartClassroomTools','ngrok.exe'),
    ['http',local,'--inspect=false','--log=stdout','--log-format=json'],
    {windowsHide:true,env:{LOCALAPPDATA,USERPROFILE,PATH,SystemRoot,TEMP,TMP,APPDATA},stdio:['ignore','pipe','pipe']});
  const endpoint=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('ngrok timeout')),45000);
    agent.on('error',reject);
    agent.on('exit',()=>{console.error('ngrok stopped');process.exit(1)});
    const parse=line=>{
      const code=line.match(/ERR_NGROK_\d+/)?.[0];
      if(code) console.error(code);
      try {
        const {url,msg}=JSON.parse(line);
        if(msg==='started tunnel' && url?.startsWith('https://') && /\.ngrok-free\.(app|dev)$/.test(new URL(url).hostname)){
          clearTimeout(timer);resolve(new URL(url).origin);
        }
      } catch {}
    };
    for(const input of [agent.stdout,agent.stderr])createInterface({input}).on('line',parse);
  });
  stage='HTTPS';
  await delay(1500);
  const publicTokens=await verify(endpoint);
  console.log('Verified HTTPS:',endpoint); if(process.argv.includes('--verify-ai')) await (await import('./checkPublic.mjs')).checkPublic(endpoint,publicTokens);
}
main().catch(e=>{console.error('Failed:',stage,e.cause?.code||e.code||(/^HTTP \d+ /.test(e.message)?e.message:e.name));process.exit(1)});






