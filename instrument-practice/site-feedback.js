const endpoint=new URL('./api/feedback',import.meta.url);
const panel=document.getElementById('site-feedback');
const form=document.getElementById('site-feedback-form');
const status=document.getElementById('site-feedback-status');
const submit=form.querySelector('button[type="submit"]');
const messageInput=form.elements.message,emailInput=form.elements.email;
let draft=null;

void fetch(new URL(endpoint.href+'/status')).then(response=>{
  if(response.status===204)panel.hidden=false;
}).catch(()=>{});

function showStatus(message,error=false){
  status.textContent=message;
  status.dataset.error=String(error);
}

form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  const message=messageInput.value.trim(),email=emailInput.value.trim();
  if(!message){showStatus('Enter your feedback before submitting.',true);return;}
  if(!draft||draft.message!==message||draft.email!==email)draft={id:crypto.randomUUID(),message,email};

  submit.disabled=true;
  messageInput.readOnly=emailInput.readOnly=true;
  showStatus('Submitting feedback…');
  try {
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});
    if(response.ok){
      draft=null;
      form.reset();
      showStatus('Thanks for sharing your feedback.');
      return;
    }
    if(response.status===429){showStatus('Too many submissions. Please try again in a few minutes.',true);return;}
    const result=await response.json().catch(()=>null);
    showStatus(response.status===400&&result?.error?result.error:'Feedback could not be submitted. Please try again.',true);
  } catch {
    showStatus('Feedback could not be submitted. Please try again.',true);
  } finally {
    submit.disabled=false;
    messageInput.readOnly=emailInput.readOnly=false;
  }
});
