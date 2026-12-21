const nonce=/^#pair=([a-f0-9]{64})$/.exec(location.hash)?.[1]
if(nonce)history.replaceState(null,'',location.pathname)
function node(tag,text,parent){
 const item=document.createElement(tag)
 item.textContent=text
 parent.append(item)
 return item
}
function panel(title){
 const box=node('dialog','',document.body)
 box.style.cssText='font:15px/1.5 system-ui;color:#133d63;border:1px solid #b7d5f1;border-radius:20px;background:#f4f9ff;width:min(740px,92vw);max-height:85vh;padding:24px;overflow:auto;box-shadow:0 20px 90px #102b4940'
 const close=node('button','Закрыть',box)
 close.style.float='right';close.onclick=()=>box.close()
 box.onclose=()=>box.remove()
 node('h2',title,box)
 box.showModal()
 return box
}
function action(parent,title,handler){
 const b=node('button',title,parent)
 b.style.cssText='background:#145eaa;color:white;border:none;border-radius:9px;padding:10px 16px;margin:6px;cursor:pointer'
 b.onclick=async()=>{
  b.disabled=true
  try{await handler(b)}catch(e){node('p',e.message,parent)}
  finally{b.disabled=false}
 }
 return b
}
export function attach(api,logged){
 if(!nonce||window.top!==window)return
 const deadline=Date.now()+175000
 function ready(){
  if(Date.now()>deadline)return
  if(!logged()){setTimeout(ready,800);return}
  const box=panel('Подключить этот Windows?')
  node('p','Подтвердите, только если вы сами открыли Connect на этом компьютере. Устройство сможет получать задания на чтение и передавать отчёты в CONTROL. Отозвать доступ можно в Windows Bridge.',box)
  action(box,'Подключить этот компьютер',async b=>{
   if(Date.now()>deadline)throw Error('Время вышло. Начните подключение заново.')
   const res=await fetch('http://127.0.0.1:18768/connect',{method:'POST',headers:{'Content-Type':'text/plain'},body:nonce,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000)}).catch(()=>null)
   if(!res?.ok)throw Error('Нет ответа Connect. Разрешите доступ к локальной сети в браузере и повторите.')
   const digest=await res.text()
   if(!/^[a-f0-9]{64}$/.test(digest)||!box.open)throw Error('Подключение прервано')
   const {device}=await api('/pair/connect',{digest})
   b.remove()
   node('p',device.label+' зарегистрирован. Вернитесь в Connect и выберите окно RDP.',box)
  })
 }
 ready()
}
function table(box,rows){
 const t=node('table','',box)
 t.style.cssText='border-collapse:collapse;background:white;font-size:13px'
 for(const row of rows){
  const tr=node('tr','',t)
  for(const v of row)node('td',v,tr).style.cssText='white-space:pre-wrap;border:1px solid #cadbef;padding:4px 8px'
 }
 action(box,'Скачать CSV для Excel',()=>{
  const csv=rows.map(r=>r.map(x=>'"'+(/^[\s]*[=+@-]/.test(x)?"'":'')+x.replaceAll('"','""')+'"').join(';')).join('\r\n')
  const a=node('a','',box)
  a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}))
  a.download='CONTROL-1C.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 })
}
export async function manage(api){
 const box=panel('OculiX Connect')
 const area=node('div','Проверяю устройства…',box)
 async function watch(id){
  area.replaceChildren()
  const text=node('p','Проверяю задание…',area)
  const cancel=action(area,'Отменить чтение',async b=>{await api('/jobs/cancel',{id});b.remove()})
  while(box.open&&text.isConnected){
   const {job}=await api('/jobs/result?id='+encodeURIComponent(id))
   text.textContent=({running:'Connect читает отчёт',queued:'В очереди',failed:'Проверка не пройдена',completed:'Проверки сервера пройдены. Сверьте строки с 1С.',expired:'Время вышло',cancelled:'Отменено'})[job.status]||job.status
   if(!['running','queued'].includes(job.status)){
    cancel.remove()
    if(job.result?.table?.rows)table(area,job.result.table.rows)
    if(job.result?.diagnostic&&job.result.diagnostic!=='none')node('p',job.result.table?.reason||job.result.diagnostic,area)
    action(area,'Вернуться к устройствам',refresh);return
   }
   await new Promise(resolve=>setTimeout(resolve,2500))
  }
 }
 async function refresh(){
  const {devices,jobs=[]}=await api('/list')
  area.replaceChildren()
  const list=devices.filter(d=>!d.revoked_at&&(d.reader_version===40||/^OculiX-/.test(d.label)))
  if(!list.length)node('p','На Windows запустите Connect и нажмите «Подключить CONTROL».',area)
  for(const d of list){
   const live=d.reader_version===40&&Date.now()-Date.parse(d.last_seen)<120000
   node('h3',d.label+(live?' · на связи':' · ждём подключения'),area)
   if(live)action(area,'Прочитать отчёт 1С',async()=>{
    const {job}=await api('/jobs/create',{id:d.id,command:'read-open-report',engine:'oculix-4'})
    await watch(job.id)
   })
   for(const job of jobs.filter(j=>j.device_id===d.id).slice(0,5)){
    action(area,new Date(job.created_at).toLocaleString('ru')+' · '+job.status,()=>watch(job.id))
   }
  }
  action(area,'Обновить',refresh)
 }
 try{await refresh()}catch(e){area.textContent=e.message}
}
