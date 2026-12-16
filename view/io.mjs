export const W=320,H=200,SIZE=W*H*4,PART=2048,COUNT=125
export const keyMap={ArrowUp:1,KeyW:1,ArrowDown:2,KeyS:2,ArrowLeft:3,KeyA:3,ArrowRight:4,KeyD:4,ControlLeft:5,ControlRight:5,KeyF:5,Space:6,KeyE:6,Enter:7,Escape:8,KeyY:9,KeyN:10}
export function adler(b){let a=1,c=0;for(const x of b){a=(a+x)%65521;c=(c+a)%65521}return ((c*65536+a)>>>0).toString(16).padStart(8,'0')}
export function sheetId(s){const m=String(s).match(/\/spreadsheets\/d\/([\w-]+)/);const id=m?m[1]:String(s).trim();if(!/^[\w-]{20,100}$/.test(id))throw Error('Enter a spreadsheet URL or ID');return id}
export function decode(values){
  const [h,chunks,uart]=values
  if(!h||Number(h[0])!==1)throw Error('This spreadsheet does not expose SheetOS peripheral version 1')
  if(Number(h[3])!==W||Number(h[4])!==H||h[5]!=='RGBA8'||Number(h[6])!==COUNT||Number(h[7])!==SIZE)throw Error('Unsupported framebuffer layout')
  if(!h[1]||!Number.isSafeInteger(Number(h[2]))||Number(h[2])<0)throw Error('Invalid frame header')
  if(chunks.length!==COUNT)throw Error('Incomplete frame: waiting for all pixel chunks')
  const b=new Uint8ClampedArray(SIZE)
  for(let i=0;i<COUNT;i++){const s=chunks[i]?.[0];if(typeof s!=='string'||s.length!==PART*2||!/^[\da-f]+$/i.test(s))throw Error('Incomplete frame: waiting for committed pixels');for(let j=0;j<PART;j++)b[i*PART+j]=parseInt(s.slice(j*2,j*2+2),16)}
  if(adler(b)!==String(h[8]).toLowerCase())throw Error('Frame changed while reading; waiting for a consistent frame')
  return {boot:String(h[1]),id:Number(h[2]),pixels:b,inputAck:Number(h[9])||0,pulseAck:Number(h[10])||0,state:String(h[11]||''),cycles:String(h[12]||'0'),ticks:String(h[13]||'0'),uartAck:Number(h[14])||0,console:String(uart||'')}
}
export class Input{
  constructor(){this.boot='';this.seq=0;this.ack=0;this.events=[];this.down=new Set();this.uartSeq=0;this.uart=[];this.codes=new Set();this.control='PAUSE'}
  resetBoot(boot){this.boot=boot;this.seq=0;this.ack=0;this.events=[];this.down.clear();this.codes.clear();this.uart=[];this.uartSeq=0;this.reset()}
  push(type,key=0){if(this.events.length>=1024)throw Error('Input queue is full; wait for the guest to consume it');this.events.push([++this.seq,type,key])}
  key(code,down){const key=keyMap[code];if(!key)return false;if(down){if(this.codes.has(code))return true;this.codes.add(code);if(!this.down.has(key)){this.down.add(key);this.push('down',key)}}else{this.codes.delete(code);if(![...this.codes].some(c=>keyMap[c]===key)&&this.down.delete(key))this.push('up',key)}return true}
  reset(){this.codes.clear();this.down.clear();if(this.events.length>=1024)this.events=[];this.push('reset')}
  accept(f){if(f.boot!==this.boot)this.resetBoot(f.boot);if(f.inputAck<this.ack||f.inputAck>this.seq)throw Error('Invalid keyboard acknowledgement');this.ack=f.inputAck;this.events=this.events.filter(e=>e[0]>this.ack);this.uart=this.uart.filter(e=>e.seq>f.uartAck)}
  text(s){const b=new TextEncoder().encode(s);if(b.length>512)throw Error('Console input is limited to 512 bytes');if(this.uart.length>=32)throw Error('Console input queue is full');this.uart.push({seq:++this.uartSeq,hex:[...b].map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase()})}
  write(f){const events=this.events.slice(0,64),last=events.at(-1)?.[0]||this.ack,mask=[...this.down].reduce((v,k)=>v|(1<<(k-1)),0),u=this.uart[0];return {valueInputOption:'RAW',data:[{range:'IN!A1:J1',values:[[1,this.boot,f.pulseAck+1,f.id,last,mask,events.length,u?.seq||0,u?.hex||'',this.control]]},{range:'IN!A3:C66',values:Array.from({length:64},(_,i)=>events[i]||[0,'',0])}]}}
}
export class Link{
  constructor(id,token,{fetcher=fetch}={}){this.id=sheetId(id);this.token=token;this.fetcher=fetcher;this.busy=false;this.delay=1500;this.next=0;this.input=new Input();this.frame=null;this.lastId=null;this.lastBoot=null}
  async request(path,body){const r=await this.fetcher(`https://sheets.googleapis.com/v4/spreadsheets/${this.id}/${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${this.token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok){const e=Error(r.status===401?'Sign-in expired. Connect again.':r.status===403?'This account cannot edit the selected spreadsheet, or Sheets API access is disabled.':r.status===429?'Google is rate limiting requests. Reconnecting more slowly.':`Google Sheets returned ${r.status}`);e.status=r.status;throw e}return r.json()}
  async poll(now=Date.now()){
    if(this.busy||now<this.next)return null;this.busy=true
    try{
      const query=new URLSearchParams({valueRenderOption:'UNFORMATTED_VALUE'});for(const r of ['OUT!A1:O1','OUT!A2:A126','OUT!B2'])query.append('ranges',r)
      const res=await this.request(`values:batchGet?${query}`),v=res.valueRanges||[],f=decode([v[0]?.values?.[0],v[1]?.values||[],v[2]?.values?.[0]?.[0]])
      this.input.accept(f);this.frame=f
      await this.request('values:batchUpdate',this.input.write(f));if(this.input.control==='STEP')this.input.control='PAUSE'
      this.delay=1500;this.next=Date.now()+this.delay;const fresh=f.id!==this.lastId||f.boot!==this.lastBoot;this.lastId=f.id;this.lastBoot=f.boot;return {...f,fresh}
    }catch(e){if(this.input.down.size)this.input.reset();this.delay=Math.min(60000,Math.max(3000,this.delay*2));this.next=Date.now()+this.delay;throw e}finally{this.busy=false}
  }
}
