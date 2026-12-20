// No SDK on a static fallback. Fail closed for writes and retain static reading.
export const session = () => import('/_kitshn/sdk.js').then(x=>x.default);
export const $ = (sel,root=document) => root.querySelector(sel);
export const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const stamp = at => new Date(Number(at)).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
export function notice(e) {
  return ({401:'Sign in again to continue.',403:'Your account does not have access.',409:'This changed. Refresh to see the latest version.',
    413:'Please shorten the message.',429:'Too many submissions. Please try again in a few minutes.',
    503:'Kitshn has paused changes.'})[e?.status] || 'Could not confirm the change. Check the list or retry here.';
}

// Keep an opaque receipt in this tab so a lost response never needs a second create.
export function wireForm(form, kit, me, name, topic, fields, reload) {
  const store=`receipt.${name}.${topic}.${me.leafId}`;
  const rows=kit.collection(name);
  const button=$('[type=submit]',form);
  const hint=$('[role=status]',form);
  function clear(){sessionStorage.removeItem(store);}
  async function deliver(payload) {
    const current=await kit.me();
    if(!current.signedIn || !current.canUse || current.leafId!==me.leafId || current.principalId!==me.principalId) {
      throw {status:403};
    }
    const saved=sessionStorage.getItem(store);
    let action=saved && JSON.parse(saved);
    if(action){
      const result=await rows.addStatus(action.id);
      if(result.status==='committed'){clear();return 'recovered';}
      if(result.status!=='not-submitted' && result.status!=='not-committed' && result.status!=='unknown' && result.status!=='missing') {
        if(result.status==='expired') {clear();throw Error('expired');}
        throw Error('pending');
      }
      if(!payload)return 'pending';
    }
    if(!payload)return;
    if(!action){
      action=await rows.prepareAdd();
      sessionStorage.setItem(store,JSON.stringify(action));
    }
    try{
      const receipt=await rows.submit(payload,action);
      if(receipt.status!=='committed') throw Error('unconfirmed');
      clear();
      return 'sent';
    }catch(e) {
      if([400,401,403,413,429].includes(e.status))clear();
      throw e;
    }
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if(button.disabled)return;
    const payload=fields(new FormData(form));
    if(!payload){hint.textContent='Please fill in the required fields.';return;}
    button.disabled=true;
    hint.textContent='Saving…';
    try{
      const status=await deliver(payload);
      form.reset();
      reload(status==='sent' ? 'Saved.' : 'Your earlier submission was saved. No duplicate was sent.');
    }catch(e){hint.textContent=notice(e);}
    finally{button.disabled=false;}
  };
  if(sessionStorage.getItem(store)) {
    button.disabled=true;
    deliver(null).then(status=>{
      if(status==='recovered')reload('Your previous submission was saved.');
      else hint.textContent='The last submission was not saved. You can try again.';
    }).catch(e=>{hint.textContent=notice(e);}).finally(()=>button.disabled=false);
  }
}

export function removeButton(btn, rows, id, reload) {
  btn.onclick=async()=>{
    if(!btn.dataset.confirm) {btn.dataset.confirm='yes';btn.textContent='Confirm removal';return;}
    btn.disabled=true;
    try {
      const current=await rows.get(id);
      await rows.delete(id,{ifRevision:current.revision});
      reload('Removed.');
    } catch(e) {
      btn.textContent=notice(e);
      delete btn.dataset.confirm;
      btn.disabled=false;
    }
  };
}
