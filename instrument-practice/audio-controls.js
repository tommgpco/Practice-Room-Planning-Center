export function setUpAudioControls(input, canMonitorInstrument, say) {
  const select=document.getElementById('audio-input');
  const hint=document.getElementById('audio-input-hint');
  const controls=document.getElementById('monitor-controls');
  const monitor=document.getElementById('monitor-input');
  const volume=document.getElementById('monitor-volume');
  const media=navigator.mediaDevices;
  let refreshId=0;

  function sync(){
    controls.hidden=!canMonitorInstrument()||!select.value;
    if(controls.hidden&&input.monitoring)input.setMonitoring(false);
    monitor.disabled=input.state!=='live'||input.activeDeviceId!==select.value;
    monitor.setAttribute('aria-pressed',String(input.monitoring));
    monitor.textContent=input.monitoring?'Stop speaker monitor':'Monitor to speakers';
    volume.disabled=!input.monitoring;
  }

  async function refresh(){
    if(!media?.enumerateDevices)return;
    const id=++refreshId;
    try {
      const devices=await media.enumerateDevices();
      if(id!==refreshId)return;
      const inputs=devices.filter(device=>device.kind==='audioinput'&&device.label&&device.deviceId&&
        !['default','communications'].includes(device.deviceId));
      const selected=select.value;
      select.replaceChildren(new Option('System default',''),...inputs.map(device=>new Option(device.label,device.deviceId)));
      const available=inputs.some(device=>device.deviceId===selected);
      select.value=available?selected:'';
      if(selected&&!available&&input.activeDeviceId===selected)
        input.stop('error','The selected input disconnected. Choose an input and start listening again.');
      hint.hidden=inputs.length>0;
      sync();
    } catch {
      // The browser may only make the system default available until mic access is granted.
    }
  }

  select.addEventListener('change',()=>{
    if(input.state!=='off')input.stop();
    say('Start listening to use the selected audio input.');
    sync();
  });
  monitor.addEventListener('click',()=>{
    input.setMonitoring(!input.monitoring,volume.valueAsNumber/100);
    sync();
  });
  volume.addEventListener('input',()=>input.setMonitoring(input.monitoring,volume.valueAsNumber/100));
  media?.addEventListener?.('devicechange',refresh);
  void refresh();
  return {deviceId:()=>select.value,sync,refresh};
}
