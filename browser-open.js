// LINE's embedded browser cannot reliably complete the signed-in workflow.
(() => {
 const embedded=/(?:\bLine\/|\bLIFF\b)/i.test(navigator.userAgent||'');
 window.xisongLineBrowser=embedded;
 if(!embedded)return;
 const parent=location.pathname.startsWith('/xisong-cycling-parent/');
 const url=location.origin+(parent?'/xisong-cycling-parent/#attendance-info':'/xisong-cycling-workstation/');
 const box=document.createElement('aside');box.id='lineBrowserNotice';box.setAttribute('role','note');
 box.style.cssText='padding:1rem;margin:1rem 0;border:2px solid #ad5a25;border-radius:10px;background:#fff4dd;color:#563115';
 const title=document.createElement('strong');title.textContent='請改用 Safari 或 Chrome 開啟';
 const message=document.createElement('p');message.textContent='目前是在 LINE 內開啟，登入與資料讀取可能無法完成。請從 LINE 選單選擇「以預設瀏覽器開啟」，或複製下方網址貼到 Safari／Chrome。';
 const input=document.createElement('input');input.type='text';input.readOnly=true;input.value=url;input.setAttribute('aria-label','請複製到外部瀏覽器的網址');input.style.cssText='display:block;width:100%;box-sizing:border-box;margin:.5rem 0;font:inherit';
 const copy=document.createElement('button');copy.type='button';copy.textContent='複製網址';
 const status=document.createElement('p');status.setAttribute('role','status');
 copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(url);status.textContent='已複製，請貼到 Safari 或 Chrome 的網址列。';}
  catch{input.focus();input.select();status.textContent='請長按上方網址複製，再貼到 Safari 或 Chrome。';}
 };
 box.append(title,message,input,copy,status);
 const host=document.getElementById(parent?'parentAttendance':'ledgerSource');
 if(host&&host.parentNode)host.parentNode.insertBefore(box,host);
 else document.body.prepend(box);
 const login=document.getElementById('roleLogin');
 if(login)login.disabled=true;
})();