import { frequency } from './music.js?v=6';

export const quietInput = .00055;

export function inputLevel(samples) {
  let total=0,squares=0;
  for(const sample of samples){
    total+=sample;
    squares+=sample*sample;
  }
  const mean=total/samples.length;
  return Math.sqrt(Math.max(0,squares/samples.length-mean*mean));
}

export function makePitchDetector(inputRate, bufferSize, { lowestHz=55, analysisRate=13500 }={}) {
  const step = Math.max(1, Math.floor(inputRate/analysisRate));
  const sampleRate = inputRate/step;
  const observed = new Float32Array(Math.floor(bufferSize/step));
  const maxLag = Math.min(Math.ceil(sampleRate/lowestHz), Math.floor(observed.length/2)-2);
  const minLag = Math.max(2, Math.floor(sampleRate/1220));
  const width = Math.floor(observed.length*.49);
  const normalized = new Float32Array(maxLag+1);

  return samples => {
    let mass=0, squares=0;
    for(let i=0;i<observed.length;i++){
      let sample=0;
      for(let j=0;j<step;j++)sample+=samples[i*step+j];
      sample/=step;
      observed[i]=sample;
      mass+=sample;
      squares+=sample*sample;
    }
    const mean=mass/observed.length;
    if (squares/observed.length-mean*mean < quietInput*quietInput) return null;

    normalized[0]=1;
    let sum=0;
    for(let lag=1;lag<=maxLag;lag++){
      let difference=0;
      for(let i=0;i<width;i++){
        const delta=observed[i]-observed[i+lag];
        difference+=delta*delta;
      }
      sum+=difference;
      normalized[lag]=sum ? difference*lag/sum : 1;
    }
    let lag=minLag;
    while(lag<maxLag-1 && normalized[lag]>=.20)lag++;
    if(lag>=maxLag-1)return null;
    while(lag<maxLag-1 && normalized[lag+1]<normalized[lag])lag++;
    const left=normalized[lag-1],middle=normalized[lag],right=normalized[lag+1];
    const curvature=left+right-2*middle;
    const refinement=curvature>1e-8?(left-right)/(2*curvature):0;
    return sampleRate/(lag+refinement);
  };
}

// A strum must contain the notes of the displayed voicing in the same spectrum.
export function makeStrumDetector(pitches, binWidth) {
  const notes=[...new Set(pitches)].map(frequency);
  const firstBin=Math.max(2,Math.floor(frequency(34)/binWidth));
  const lastBin=Math.ceil(frequency(Math.max(72,...pitches)+3)/binWidth);
  const inTune=(heard,note)=>Math.abs(1200*Math.log2(heard/note))<=46;

  return (spectrum,noise)=>{
    const peaks=[];
    let loudest=-Infinity;
    for(let bin=firstBin;bin<=lastBin&&bin<spectrum.length-1;bin++){
      const left=spectrum[bin-1],center=spectrum[bin],right=spectrum[bin+1];
      if(center<-84||center<=left||center<right||noise&&center<noise[bin]+8)continue;
      const slope=(left-right)/2;
      const bend=left+right-2*center;
      const shift=Number.isFinite(bend)?slope/bend:0;
      const hz=(bin+shift)*binWidth;
      const level=center-slope*shift/2;
      peaks.push({hz,level});
      loudest=Math.max(loudest,level);
    }
    const floor=Math.max(-84,loudest-36);
    if(!notes.every(note=>peaks.some(peak=>peak.level>=floor&&inTune(peak.hz,note))))return false;

    // Strong unrelated fundamentals can come from a string that should be muted.
    // A harmonic of a target pitch is expected, even when it sounds a different note.
    return !peaks.some(({hz,level})=>level>loudest-10&&!notes.some(note=>{
      const harmonic=Math.max(1,Math.round(hz/note));
      return inTune(hz,note*harmonic);
    }));
  };
}

const micFailure = {
  NotAllowedError:'Check microphone access for this site and for Chrome in your phone settings.',
  SecurityError:'This page cannot access the microphone. Open it directly over HTTPS or localhost.',
  NotFoundError:'No microphone was found.',
  NotReadableError:'The microphone is busy or unavailable.'
};

export class PitchInput {
  constructor(onPitch, onStatus, onStrum) {
    this.onPitch=onPitch;
    this.onStatus=onStatus;
    this.onStrum=onStrum;
    this.state='off';
    this.request=0;
    this.timer=null;
    this.context=null;
    this.stream=null;
    this.activeDeviceId='';
    this.monitorGain=null;
    this.monitoring=false;
    this.chordPitches=null;
    this.detectStrum=null;
    this.minimumLevel=quietInput;
  }

  listenForChord(pitches) {
    this.chordPitches=pitches;
    this.detectStrum=null;
  }

  setMonitoring(enabled, level=0) {
    this.monitoring=Boolean(enabled&&this.state==='live'&&this.monitorGain);
    if(!this.monitorGain)return;
    const gain=this.monitorGain.gain,now=this.context.currentTime;
    gain.cancelScheduledValues(now);
    if(this.monitoring)gain.setTargetAtTime(Math.min(.75,Math.max(0,level)),now,.02);
    else gain.setValueAtTime(0,now);
  }

  report(state,message='') {
    this.state=state;
    this.onStatus(state,message);
  }

  resume() {
    const context=this.context;
    void context?.resume().catch(()=>{
      if(context===this.context)this.report('paused','Tap Resume microphone to try again.');
    });
  }

  async start({bass=false,deviceId=''}={}) {
    if(this.state==='asking'||this.state==='live')return;
    if(!navigator.mediaDevices?.getUserMedia){
      this.report('error','Microphone access needs HTTPS or localhost.');
      return;
    }
    const policy=document.permissionsPolicy??document.featurePolicy;
    if(policy?.allowsFeature?.('microphone')===false){
      this.report('error','Open Practice Room directly in your browser to use the microphone.');
      return;
    }
    const request=++this.request;
    this.report('asking','Allow microphone access to start.');
    try {
      // Start the audio context within the button gesture on mobile browsers.
      const context = new AudioContext();
      this.context=context;
      void context.resume().catch(()=>{});
      const stream=await openMicrophone(deviceId);
      if(request!==this.request){
        for(const track of stream.getTracks())track.stop();
        return;
      }
      this.stream=stream;
      this.activeDeviceId=deviceId;
      const source=context.createMediaStreamSource(stream);
      const lowCut=context.createBiquadFilter();
      lowCut.type='highpass';
      lowCut.frequency.value=bass?20:48;
      const highCut=context.createBiquadFilter();
      highCut.type='lowpass';
      highCut.frequency.value=bass?1200:1800;
      const analyser=context.createAnalyser();
      analyser.fftSize=bass?Math.min(32768,2**Math.ceil(Math.log2(context.sampleRate*.15))):4096;
      const chordAnalyser=context.createAnalyser();
      chordAnalyser.fftSize=Math.min(32768,2**Math.round(Math.log2(context.sampleRate*.18)));
      chordAnalyser.smoothingTimeConstant=0;
      const silent=context.createGain();
      silent.gain.value=0;
      // Keep the analysis on a live audio path without playing the mic back.
      source.connect(lowCut).connect(highCut).connect(analyser).connect(chordAnalyser).connect(silent).connect(context.destination);
      if(deviceId){
        this.monitorGain=context.createGain();
        this.monitorGain.gain.value=0;
        lowCut.connect(this.monitorGain).connect(context.destination);
      }
      const samples=new Float32Array(analyser.fftSize);
      const recentSamples=samples.subarray(samples.length-1024);
      const spectrum=new Float32Array(chordAnalyser.frequencyBinCount);
      const roomSpectrum=new Float32Array(chordAnalyser.frequencyBinCount);
      roomSpectrum.fill(-Infinity);
      const detect=makePitchDetector(context.sampleRate,samples.length,bass?{lowestHz:24,analysisRate:8000}:undefined);
      const roomSamples=[];
      let roomLevel=null,quietFrames=0;
      this.timer=window.setInterval(()=>{
        if(context.state!=='running')return;
        analyser.getFloatTimeDomainData(samples);
        const level=inputLevel(samples);
        if(roomLevel===null){
          roomSamples.push(level);
          if(roomSamples.length===7){
            // Favor the quieter frames so a brief sound during setup has little effect.
            roomLevel=roomSamples.sort((a,b)=>a-b)[2];
            this.minimumLevel=Math.max(quietInput,roomLevel*2.2);
            if(level<this.minimumLevel)chordAnalyser.getFloatFrequencyData(roomSpectrum);
            this.report('live');
          }
          return;
        }
        const audible=level>=this.minimumLevel;
        if(!audible){
          roomLevel+=(level-roomLevel)*(level<roomLevel?.18:.025);
          this.minimumLevel=Math.max(quietInput,roomLevel*2.2);
          if(++quietFrames===7){
            chordAnalyser.getFloatFrequencyData(roomSpectrum);
            quietFrames=0;
          }
        } else quietFrames=0;
        if(this.chordPitches){
          this.detectStrum??=makeStrumDetector(this.chordPitches,context.sampleRate/chordAnalyser.fftSize);
          const recent=inputLevel(recentSamples);
          const hasFreshSound=audible&&recent>=this.minimumLevel;
          if(hasFreshSound)chordAnalyser.getFloatFrequencyData(spectrum);
          this.onStrum(hasFreshSound&&this.detectStrum(spectrum,roomSpectrum),recent);
        } else this.onPitch(audible?detect(samples):null,audible?level:0);
      },44);
      stream.getAudioTracks()[0]?.addEventListener('ended',()=>{
        if(request!==this.request)return;
        this.stop('error','The audio input disconnected. Choose an input and start listening again.');
      },{once:true});
      const reportContext=()=>{
        if(request!==this.request)return;
        if(context.state==='running'){
          if(roomLevel===null)this.report('asking','Measuring the room’s background sound…');
          else this.report('live');
        }
        else {
          this.setMonitoring(false);
          this.report('paused','Tap Resume microphone to start listening.');
        }
      };
      context.addEventListener('statechange',reportContext);
      reportContext();
    } catch(error) {
      const missing=deviceId&&['OverconstrainedError','NotFoundError'].includes(error.name);
      if(request===this.request)this.stop('error',missing?'The selected input is unavailable. Choose an input and try again.':
        micFailure[error.name]??'Could not start the microphone. Try again.');
    }
  }

  stop(state='off',message='') {
    ++this.request;
    window.clearInterval(this.timer);
    this.timer=null;
    this.setMonitoring(false);
    this.monitorGain?.disconnect();
    this.activeDeviceId='';
    this.monitorGain=null;
    for(const track of this.stream?.getTracks()??[])track.stop();
    this.stream=null;
    if(this.context&&this.context.state!=='closed')this.context.close().catch(()=>{});
    this.context=null;
    this.minimumLevel=quietInput;
    this.report(state,message);
  }
}

async function openMicrophone(deviceId) {
  const device=deviceId?{deviceId:{exact:deviceId}}:null;
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio:{...device,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
      video:false
    });
  } catch (error) {
    if(error.name!=='OverconstrainedError')throw error;
    return navigator.mediaDevices.getUserMedia({audio:device??true,video:false});
  }
}

let previewContext;

export async function hearNotes(pitches, instrument) {
  previewContext??=new AudioContext();
  const ctx=previewContext;
  if(ctx.state==='suspended')await ctx.resume();
  for(const [index,midi] of pitches.entries()){
    const start=ctx.currentTime+.022+(instrument==='guitar'?index*.063:0);
    const hz=frequency(midi);
    if(instrument==='piano')strike(ctx,hz,start,pitches.length);
    else if(instrument==='trumpet')brassTone(ctx,hz,start);
    else pluck(ctx,hz,start,pitches.length,instrument!=='guitar');
  }
}

function brassTone(ctx,hz,start) {
  for(const [harmonic,level] of [[1,.20],[2,.087],[3,.048],[4,.024],[5,.014]]){
    const oscillator=ctx.createOscillator(),envelope=ctx.createGain();
    oscillator.frequency.value=hz*harmonic;
    envelope.gain.setValueAtTime(0,start);
    envelope.gain.linearRampToValueAtTime(level,start+.055);
    envelope.gain.setValueAtTime(level,start+.68);
    envelope.gain.linearRampToValueAtTime(0,start+.83);
    oscillator.connect(envelope).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start+.84);
  }
}

function pluck(ctx,hz,start,count,bass) {
  const duration=bass?1.38:1.10;
  const sampleCount=Math.floor(ctx.sampleRate*duration);
  const period=Math.max(3,Math.round(ctx.sampleRate/hz-.5));
  const wave=ctx.createBuffer(1,sampleCount,ctx.sampleRate);
  const output=wave.getChannelData(0),ring=new Float32Array(period);
  for(let i=0;i<period;i++){
    const noise=Math.random()*2-1;
    const phase=2*Math.PI*i/period;
    ring[i]=bass ? .56*Math.sin(phase)+.21*Math.sin(2*phase)+.11*noise : noise;
  }
  let k=0;
  for(let i=0;i<output.length;i++){
    output[i]=ring[k];
    const next=(k+1)%period;
    ring[k]=.4984*(ring[k]+ring[next]);
    k=next;
  }
  const voice=ctx.createBufferSource(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
  voice.buffer=wave;
  filter.type='lowpass';
  filter.frequency.value=bass?1150:3400;
  gain.gain.setValueAtTime(bass ? .001 : .38/Math.sqrt(count),start);
  if(bass)gain.gain.exponentialRampToValueAtTime(.38,start+.012);
  gain.gain.exponentialRampToValueAtTime(.001,start+duration-.02);
  voice.connect(filter).connect(gain).connect(ctx.destination);
  voice.start(start);
}

function strike(ctx,hz,start,count) {
  for(const [partial,level,decay] of [[1,.23,1.08],[2,.082,.80],[3,.033,.49],[4,.025,.28],[7,.015,.13]]){
    const oscillator=ctx.createOscillator(),envelope=ctx.createGain();
    oscillator.frequency.value=hz*partial*Math.sqrt(1+partial*partial*.00022);
    envelope.gain.setValueAtTime(.0001,start);
    envelope.gain.exponentialRampToValueAtTime(level/Math.sqrt(count),start+.009);
    envelope.gain.exponentialRampToValueAtTime(.0001,start+decay);
    oscillator.connect(envelope).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start+decay+.02);
  }
}
