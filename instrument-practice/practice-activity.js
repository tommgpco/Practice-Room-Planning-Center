export function trackPractice(context,adminLink,progressLink) {
  const api=new URL('./api/practice/',import.meta.url);
  const idleLimit=60_000;
  let disconnected=false,lastInteraction=-Infinity,sampledAt=performance.now();
  const isAttentive=()=>document.visibilityState==='visible'&&document.hasFocus();
  let attentive=isAttentive();

  const account=fetch(new URL('account',api),{headers:{Accept:'application/json'}})
    .then(response=>response.ok?response.json():null)
    .then(identity=>{
      adminLink.hidden=disconnected||identity?.isAdmin!==true;
      progressLink.hidden=disconnected||!identity?.accountKey;
      return identity;
    }).catch(()=>null);

  function disconnect() {
    disconnected=true;
    adminLink.hidden=true;
    progressLink.hidden=true;
  }

  function touch() {
    const now=performance.now();
    if(now-lastInteraction>idleLimit)sampledAt=now;
    lastInteraction=now;
  }

  function record(kind,details={}) {
    if(disconnected||!globalThis.crypto?.randomUUID)return;
    const post={method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
      body:JSON.stringify({eventId:crypto.randomUUID(),kind,...context(),...details})};
    void account.then(async identity=>{
      if(!identity?.accountKey||disconnected)return;
      for(let attempt=0;attempt<2;attempt++){
        try {
          const response=await fetch(new URL('events',api),post);
          if(response.status===401)disconnect();
          if(response.status<500)return;
        } catch {
          // An interrupted write can be retried with the same event ID.
        }
      }
    });
  }

  function flush() {
    const now=performance.now();
    const seconds=Math.min(30,Math.floor((Math.min(now,lastInteraction+idleLimit)-sampledAt)/1000));
    sampledAt=now;
    if(attentive&&seconds>0)record('activity',{activeSeconds:seconds});
  }

  function attentionChanged() {
    const now=isAttentive();
    if(attentive===now)return;
    flush();
    attentive=now;
    if(!attentive)lastInteraction=-Infinity;
  }

  for(const event of ['pointerdown','keydown','click'])document.addEventListener(event,touch);
  document.addEventListener('visibilitychange',attentionChanged);
  window.addEventListener('focus',attentionChanged);
  window.addEventListener('blur',attentionChanged);
  window.addEventListener('pagehide',flush);
  progressLink.addEventListener('click',flush);
  window.setInterval(flush,15_000);

  return {record,touch,flush,disconnect};
}
