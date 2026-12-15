let stopped=false;
let activeTask=null;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function post(type,data={}){self.postMessage({type,...data});}
async function api(path,token,body){
  const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body||{})});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw new Error(data.error||"Request failed: "+response.status);
  return data;
}
function pageText(html){
  return String(html||"").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi," ")
    .replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&")
    .replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
    .replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n)))
    .replace(/\s+/g," ").trim().slice(0,6000);
}
function pageContacts(html){
  const source=String(html||"");
  const emails=[...new Set((source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)||[]).map(x=>x.toLowerCase()))].slice(0,8);
  const phones=[...new Set([...source.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)].map(m=>decodeURIComponent(m[1]).replace(/[^+\d]/g,"")).filter(x=>/^\+?\d{7,15}$/.test(x)))].slice(0,5);
  const socials=[...new Set([...source.matchAll(/href\s*=\s*["'](https?:\/\/[^"'\s]+)["']/gi)].map(m=>m[1]).filter(x=>/(linkedin\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|youtube\.com|tiktok\.com)/i.test(x)))].slice(0,8);
  return {emails,phones,socials};
}
async function readPage(url,campaignId,token){
  try{
    const direct=await fetch(url,{method:"GET",credentials:"omit",redirect:"follow"});
    if(direct.ok&&/text\/html/i.test(direct.headers.get("content-type")||"")){
      const html=(await direct.text()).slice(0,500000);
      return {text:pageText(html),contacts:pageContacts(html)};
    }
  }catch{}
  const proxied=await api("/api/global-leads/campaigns/"+encodeURIComponent(campaignId)+"/browser/proxy",token,{url});
  return {text:pageText(proxied.html),contacts:pageContacts(proxied.html)};
}
async function run({campaignId,token,workerId}){
  stopped=false;
  post("started",{workerId});
  while(!stopped){
    let claim;
    try{claim=await api("/api/global-leads/campaigns/"+encodeURIComponent(campaignId)+"/browser/claim",token,{workerId});}
    catch(error){post("error",{message:error.message});await sleep(3000);continue;}
    if(!claim.task){if(["completed","partial","cancelled","paused"].includes(claim.status)){post("finished",{status:claim.status});break;}await sleep(1400);continue;}
    activeTask=claim.task;
    const heartbeat=setInterval(()=>api("/api/global-leads/campaigns/"+encodeURIComponent(campaignId)+"/browser/heartbeat",token,{taskId:activeTask.taskId,workerId}).catch(()=>{}),12000);
    try{
      const searched=await api("/api/global-leads/campaigns/"+encodeURIComponent(campaignId)+"/browser/search",token,{query:activeTask.query,locale:activeTask.locale});
      const results=(searched.results||[]).slice(0,10),pageEvidence={},contacts={};
      for(const item of results){
        if(stopped)break;
        const url=String(item.link||"");
        if(!/^https?:\/\//i.test(url))continue;
        try{const page=await readPage(url,campaignId,token);pageEvidence[url]=page.text;contacts[url]=page.contacts;}
        catch(error){pageEvidence[url]="";contacts[url]={emails:[],phones:[],socials:[]};}
      }
      if(stopped)break;
      const completed=await api("/api/global-leads/campaigns/"+encodeURIComponent(campaignId)+"/browser/complete",token,{task:activeTask,workerId,results,pageEvidence,contacts});
      post("progress",{completedTasks:completed.completedTasks,totalTasks:completed.totalTasks,leadCount:completed.leadCount,status:completed.status});
    }catch(error){
      post("task-error",{message:error.message,taskId:activeTask.taskId,attempt:activeTask.attempt});
      if(Number(activeTask.attempt||0)>=2){
        try{
          const completed=await api("/api/global-leads/campaigns/"+encodeURIComponent(campaignId)+"/browser/complete",token,{task:activeTask,workerId,failed:true});
          post("progress",{completedTasks:completed.completedTasks,totalTasks:completed.totalTasks,leadCount:completed.leadCount,status:completed.status});
        }catch(completionError){post("error",{message:completionError.message});}
      }
      await sleep(1200);
    }finally{clearInterval(heartbeat);activeTask=null;}
  }
}
self.onmessage=event=>{
  const data=event.data||{};
  if(data.type==="start")run(data).catch(error=>post("error",{message:error.message}));
  if(data.type==="stop"){stopped=true;post("stopping");}
};
