const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const photos=require('../equipment-photos.js');
const LINK='https://drive.google.com/open?id=abc_123';
test('equipment filename includes date, item and quantity with safe characters',()=>{
 assert.equal(photos.filename({date:'2026-12-10',type:'loan',code:'WHL-001',title:'碟輪 / 黑色',quantity:2,id:'12345678-aaaa',mime:'image/jpeg'}),'2026-12-10_器材_借用_WHL-001_碟輪 黑色_2件_12345678.jpg');
 assert.throws(()=>photos.filename({date:'2026-12-10',quantity:0,mime:'image/jpeg'}));
 assert.throws(()=>photos.filename({date:'2026-12-10',quantity:1,mime:'text/html'}));
});
test('editing text preserves the latest photo and rejects non-Drive links',()=>{
 const current=photos.note('原有備註',LINK);
 assert.equal(photos.text(current),'原有備註');
 assert.equal(photos.url(current),LINK);
 assert.equal(photos.note('新備註',photos.url(current)),'新備註\n[器材照片]'+LINK);
 assert.equal(photos.note(current,LINK).match(/\[器材照片\]/g).length,1);
 assert.equal(photos.url('[器材照片]https://evil.example/a'),'');
 assert.throws(()=>photos.note('x'.repeat(400),LINK));
});
function uploadContext(fetch){
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const start=html.indexOf('function receiptFilename('),end=html.indexOf('async function writeCloudEntry',start);
 const ctx=vm.createContext({fetch,URLSearchParams,Blob,sheetsToken:'test',receiptFolder:'private-folder'});
 vm.runInContext(html.slice(start,end),ctx);
 return ctx;
}
test('shared uploader keeps ledger naming and equipment retry identity separate',async()=>{
 const calls=[];
 const ctx=uploadContext(async(url,options)=>{
  calls.push({url,options});
  return {ok:true,json:async()=>url.includes('/upload/')?{id:'abc_123'}:{files:[]}};
 });
 const file={type:'image/png'};
 await ctx.uploadReceipt(file,'uuid123456',{date:'2026-12-10',title:'器材維修',kind:'expense',amount:50000});
 const ledgerBody=await calls[1].options.body.text();
 assert.match(ledgerBody,/2026-12-10_支出_器材維修_500元_uuid1234.png/);
 assert.match(ledgerBody,/"ledgerEntry":"uuid123456"/);
 await ctx.uploadDriveAttachment(file,'photo-id',{folder:'private-folder',property:'equipmentPhoto',name:'equipment.png'});
 const equipmentBody=await calls[3].options.body.text();
 assert.match(equipmentBody,/"equipmentPhoto":"photo-id"/);
 assert.doesNotMatch(equipmentBody,/permissions|anyone/);
});
test('retry reuses already uploaded file instead of posting a duplicate',async()=>{
 let calls=0;
 const ctx=uploadContext(async()=>{calls++;return {ok:true,json:async()=>({files:[{id:'existing'}]})}});
 assert.equal(await ctx.uploadDriveAttachment({},'photo-id',{folder:'private-folder',property:'equipmentPhoto',name:'photo.jpg'}),'https://drive.google.com/open?id=existing');
 assert.equal(calls,1);
});

test('loan photo metadata uses recorded item, full quantity and Taiwan loan date',()=>{
 const record={code:'WHL-001',item:'碟輪',out:'2026-12-09T23:30:00.000Z',qty:2};
 assert.deepEqual(photos.recordMetadata('loan',record,'2026-12-12'),{type:'loan',code:'WHL-001',title:'碟輪',date:'2026-12-10',quantity:2});
 assert.equal(photos.recordMetadata('loan',{...record,out:'2026-12-08'},'2026-12-12').date,'2026-12-08');
 assert.throws(()=>photos.recordMetadata('loan',{...record,out:''},'2026-12-12'));
 assert.equal(photos.recordMetadata('asset',{code:'WHL-001',name:'碟輪',total:'4'},'2026-12-12').quantity,4);
});
