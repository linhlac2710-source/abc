import {PDFDocument} from 'pdf-lib';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkPublic(base,{t,s}) {
  const sample='Binary search requires a sorted array. It compares the target to the middle element and eliminates half of the remaining elements on each step. Its time complexity is O(log n).';
  const pdf=await PDFDocument.create();
  const page=pdf.addPage();
  page.drawText(sample,{x:45,y:740,size:14,maxWidth:490,lineHeight:22});
  const bytes=await pdf.save();
  async function api(route,token,body,method=body?'POST':'GET'){
    const headers={Authorization:'Bearer '+token,Origin:base,'ngrok-skip-browser-warning':'1'};
    if(body===bytes) Object.assign(headers,{'Content-Type':'application/pdf','X-File-Name':'Binary-search.pdf'});
    else if(body){headers['Content-Type']='application/json';body=JSON.stringify(body)}
    const r=await fetch(base+'/api/'+route,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(75000)});
    console.log(route,r.status);
    if(!r.ok)throw Error('HTTP '+r.status);
    return r.json();
  }
  async function poll(route){
    for(let i=0;i<10;i++){
      await delay(3500);
      const job=await api(route,t);
      if(job?.status!=='processing'){
        console.log(route,job?.status,!!job?.result,job?.error?.match(/429|quota|403|404|503|400|timeout/i)?.[0]);
        return;
      }
    }
  }
  async function test(name,fn){
    try{await fn()}catch(e){console.log(name,'failed',e.name,e.cause?.code)}
  }
  await test('QR',async()=>{
    const qr=await api('classes/1/attendance/qr-sessions',t,{title:'Demo QR',start_time:new Date(Date.now()-5000),expires_at:new Date(Date.now()+300000)});
    await api('attendance/sessions/'+qr.id+'/qr-check-in',s,{qr_token:qr.qr_token});
  });
  await test('PDF',async()=>{
    const a=await api('classes/1/assignments',t,{title:'Binary search',description:'Explain binary search and its time complexity.'});
    await api('ai/assignments/'+a.id+'/answer-key',t,bytes,'PUT');
    const sub=await api('assignments/'+a.id+'/submit-pdf',s,bytes);
    await Promise.all([test('grading',async()=>{
      const route='ai/submissions/'+sub.id+'/analysis';
      await api(route,t,{});
      await poll(route);
    }),test('reference',async()=>{
      const j=await api('ai/assignments/'+a.id+'/reference-search',t,{source:'submission',submissionId:sub.id,excerpt:'How does a sorted list enable logarithmic search time?'});
      await poll('ai/reference-search/'+j.id);
    })]);
  });
  await test('RAG',async()=>{
    const doc=await api('lessons/1/documents',t,bytes);
    console.log('Advanced index',doc.advanced_embedding_status,doc.advanced_indexed_vector_count);
    const chat=await api('ai/chat',t,{scope_type:'lesson',lesson_id:1,question:'What is the time complexity of binary search and why?'});
    console.log('RAG',chat.pipeline,chat.verification_status,chat.sources?.length,/log/i.test(chat.answer));
  });
}
