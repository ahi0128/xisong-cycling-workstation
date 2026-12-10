// Equipment photos use the ledger's existing private Drive upload and edit permissions.
(() => {
 const marker='[器材照片]';
 const photoPattern=/\n?\[器材照片\](https:\/\/drive\.google\.com\/(?:file\/d\/[A-Za-z0-9_-]+\/view(?:\?[^\s]*)?|open\?id=[A-Za-z0-9_-]+))(?=\s|$)/g;
 function url(note=''){return [...String(note).matchAll(photoPattern)].at(-1)?.[1]||''}
 function text(note=''){return String(note).replace(photoPattern,'').trim()}
 function note(value,link){
  const result=[text(value),link?marker+link:''].filter(Boolean).join('\n');
  if(result.length>400)throw Error('備註與照片連結合計超過 400 字，請縮短備註後再上傳。');
  return result;
 }
 function clean(value){return Array.from(String(value).replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim()).slice(0,45).join('')||'未填'}
 function filename({date,type,code,title,quantity,id,mime}){
  const ext={'image/jpeg':'jpg','image/png':'png'}[mime];
  if(!ext||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isSafeInteger(quantity)||quantity<1)throw Error('請確認照片日期、格式及數量。');
  return [date,'器材',type==='asset'?'庫存':'借用',clean(code),clean(title),quantity+'件',id.slice(0,8)].join('_')+'.'+ext;
 }
 function recordMetadata(type,record,today){
  let date=today;
  if(type==='loan'){
   const out=String(record.out||'');
   if(/^\d{4}-\d{2}-\d{2}$/.test(out))date=out;
   else if(out&&Number.isFinite(Date.parse(out)))date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date(out));
   else throw Error('這筆借用缺少有效的借出日期，請先核對原始紀錄。');
  }
  const quantity=Number(type==='asset'?record.total:record.qty);
  if(!Number.isSafeInteger(quantity)||quantity<1)throw Error('這筆紀錄的數量無效，請先修正原始紀錄。');
  return {date,type,code:record.code,title:record.name||record.item,quantity};
 }
 const api={url,text,note,filename,recordMetadata};
 if(typeof module!=='undefined'&&module.exports){module.exports=api;return}
 window.equipmentPhotos=api;
 const dialog=document.createElement('dialog');
 dialog.id='equipmentPhotoDialog';
 dialog.setAttribute('aria-labelledby','equipmentPhotoHeading');
 dialog.style.cssText='width:min(96vw,38rem);max-height:90vh;color:#142547;border:1px solid #9aacc6;border-radius:12px';
 dialog.innerHTML=`<h3 id="equipmentPhotoHeading">器材照片</h3>
 <p id="equipmentPhotoItem"></p>
 <form id="equipmentPhotoForm">
 <p id="equipmentPhotoDetails"></p>
 <p>器材、日期與數量已自動帶入，不需重填。</p>
 <div class="receipt-fields"><label>拍照或選擇照片（JPG、PNG，最多 5 MB）<input name="photo" type="file" accept="image/jpeg,image/png" required></label></div>
 <p id="equipmentPhotoFilename" style="overflow-wrap:anywhere"></p>
 <p>沿用帳簿的雲端憑證資料夾與 Google 授權。上傳後會連結到此筆紀錄；更換照片時舊檔仍保留在雲端硬碟。</p>
 <p id="equipmentPhotoStatus" role="status"></p>
 <button class="primary" type="submit">上傳並儲存照片</button> <button id="equipmentPhotoCancel" type="button">取消</button>
 </form>`;
 document.body.append(dialog);
 const form=document.getElementById('equipmentPhotoForm');
 const status=document.getElementById('equipmentPhotoStatus');
 let selected,busy=false,pending;
 const action=type=>type==='asset'?'equipment.editAsset':'equipment.editLoan';
 const can=type=>Boolean(window.workstationRole?.can(action(type)));
 const setStatus=(message,error=false)=>{status.textContent=message;status.dataset.result=error?'error':''};
 function metadata(file){return {...recordMetadata(selected.type,selected.record,equipmentToday()),mime:file?.type,id:pending?.id||'自動編號'}}
 function preview(){
  if(!selected)return;
  const file=form.elements.photo.files[0];
  try{document.getElementById('equipmentPhotoFilename').textContent=file?'自動檔名：'+filename(metadata(file)):''}catch{document.getElementById('equipmentPhotoFilename').textContent=''}
 }
 function open(type,record){
  if(!can(type)||equipmentBusy)return;
  let data;
  try{data=recordMetadata(type,record,equipmentToday())}catch(error){feedback(error.message,'equipmentStatus','error');return}
  selected={type,record};pending=null;form.reset();
  document.getElementById('equipmentPhotoDetails').textContent=(type==='loan'?'借出日期：':'日期：')+data.date+' ｜ '+(type==='loan'?'借用數量：':'庫存數量：')+data.quantity+' 件';
  document.getElementById('equipmentPhotoItem').textContent=[record.code,record.name||record.item,type==='loan'?record.borrower:''].filter(Boolean).join(' ｜ ');
  setStatus('');preview();dialog.showModal();
 }
 document.getElementById('equipmentPhotoCancel').onclick=()=>{if(!busy)dialog.close()};
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 dialog.addEventListener('close',()=>{selected=null;pending=null;form.reset()});
 form.oninput=preview;
 api.controls=(container,type,record)=>{
  const link=url(record.note);
  if(link){const a=document.createElement('a');a.href=link;a.target='_blank';a.rel='noopener noreferrer';a.textContent='查看照片';container.append(a)}
  if(can(type))container.append(button(link?'更新照片':'上傳照片',()=>open(type,record)));
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy||!selected||!can(selected.type)||equipmentBusy)return;
  const file=form.elements.photo.files[0];
  if(!file||!['image/jpeg','image/png'].includes(file.type)||file.size===0||file.size>5*1024*1024){setStatus('請選擇 5 MB 以下的 JPG 或 PNG 照片。',true);return}
  const meta=metadata(file);
  const key=JSON.stringify([selected.type,selected.record.code,selected.record.id,meta.date,meta.quantity,file.name,file.size,file.lastModified]);
  if(!pending||pending.key!==key)pending={key,id:crypto.randomUUID()};
  meta.id=pending.id;
  busy=equipmentBusy=true;
  for(const c of form.elements)c.disabled=true;
  try{
   setStatus('正在確認 Google Drive 授權…');
   await authorizeSheets(true);
   const snapshot=await equipmentSnapshot();
   const current=selected.type==='asset'?snapshot.assets.find(r=>r.code===selected.record.code):snapshot.records.find(r=>r.id===selected.record.id);
   if(!current)throw Error('此筆器材或借用紀錄已不存在，請關閉並重新整理。');
   const latest=recordMetadata(selected.type,current,equipmentToday());
   if(['date','code','title','quantity'].some(key=>latest[key]!==meta[key]))throw Error('此筆紀錄已更新，請關閉後重新開啟照片，系統會帶入最新資料。');
   // Check the final note capacity before creating a Drive file.
   note(current.note,'https://drive.google.com/open?id='+'x'.repeat(80));
   setStatus('正在上傳照片…');
   const uploaded=await uploadDriveAttachment(file,pending.id,{folder:receiptFolder,property:'equipmentPhoto',name:filename(meta)});
   // Normalize to a stable Drive link accepted by the note parser.
   const parsed=new URL(uploaded);
   const fileId=parsed.searchParams.get('id')||parsed.pathname.match(/\/d\/([A-Za-z0-9_-]+)/)?.[1];
   if(parsed.hostname!=='drive.google.com'||!fileId||!/^[A-Za-z0-9_-]+$/.test(fileId))throw Error('照片已上傳，但無法確認雲端連結。');
   const photoLink='https://drive.google.com/open?id='+fileId;
   const fields=selected.type==='asset'?{
    code:current.code,name:current.name,category:current.category,quantity:Number(current.total),location:current.location||'',
    original:[current.name,current.category,Number(current.total),current.location||'',current.note||'']
   }:{id:current.id,borrower:current.borrower,due:current.due||'',quantity:current.qty,
    original:[current.borrower,current.due||'',current.qty,current.received,current.note||'']};
   const result=await window.workstationRole.request(action(selected.type),{...fields,note:note(current.note,photoLink)});
   if(result.saved!==1)throw Error('照片已上傳，尚無法確認紀錄連結，請重試儲存。');
   await refreshEquipment();
   dialog.close();feedback('照片已存入雲端，並連結至器材紀錄。','equipmentStatus','success');
  }catch(error){setStatus(error.message+' 若照片已上傳，直接重試會沿用同一檔案。',true)}
  finally{busy=equipmentBusy=false;for(const c of form.elements)c.disabled=false}
 };
 document.addEventListener('workstation-role-changed',()=>{if(selected&&!can(selected.type)&&!busy)dialog.close()});
})();
