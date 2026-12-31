import {keyTrace} from './tools/keys.mjs'
import {elf} from './elf.mjs'
import {plugin,profile} from './tools/profile.mjs'
import {packetBytes,unpackFrame} from './frame.mjs'
import fs from 'node:fs/promises'
import net from 'node:net'
import http from 'node:http'
import {spawn} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {gzipSync} from 'node:zlib'
import {setTimeout as delay} from 'node:timers/promises'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {command} from './oracle.mjs'
import {adler,SIZE} from './view/io.mjs'

const path='outputs/rv/',kernel=path+'kernel.elf',disk=path+'fs.img'
const sha=b=>createHash('sha256').update(b).digest('hex')
const exe=process.env.SHEET_QEMU||(process.platform==='win32'?'../tools/qemu/qemu-system-riscv64.exe':'qemu-system-riscv64')
const u32=(b,o)=>b.readUInt32LE(o),words=(...a)=>{let b=Buffer.alloc(a.length*4);a.forEach((v,i)=>b.writeUInt32LE(v,4*i));return b}
const kb=await fs.readFile(kernel),db=await fs.readFile(disk)
const manifest=JSON.parse(await fs.readFile(path+'build.json','utf8'))
assert.equal(sha(kb),manifest.hashes['kernel.elf']);assert.equal(sha(db),manifest.hashes['fs.img'])
assert(manifest.programs.includes('doom'))
const image=elf(kb),io=image.symbol('sheet_io').start
const count=process.argv[2]==='count'
assert(io>=0x80000000 && io+816+SIZE*2<=0x88000000)
const start=performance.now(),ms=()=>Math.round(performance.now()-start),serve=process.argv.includes('serve')
let uart='',p,uartSocket,wire,server,dead=false
const listeners=[]
async function listen(){
  const s=net.createServer();listeners.push(s);s.listen(0,'127.0.0.1');await once(s,'listening')
  const socket=once(s,'connection').then(([c])=>{s.close();c.setNoDelay(true);c.on('error',()=>{});return c})
  return {address:'tcp:127.0.0.1:'+s.address().port,socket}
}
function cleanup(){
  for(const s of listeners)if(s.listening)s.close()
  if(server){server.closeAllConnections();server.close()}
  // Keep qtest connected through shutdown. Dropping it first can race
  // QEMU's cleanup of its connection timer.
  if(p?.pid&&!dead){
    if(!p.killed)p.kill()
    return
  }
  uartSocket?.destroy();wire?.destroy()
}
process.once('SIGINT',cleanup);process.once('SIGTERM',cleanup)
const until=async(f,why,t=60000)=>{const stop=ms()+t;while(!await f()){if(dead||ms()>stop||uart.includes('panic:'))throw Error('Guest stopped or timed out waiting for '+why);await delay(10)}}
async function boot(){
  const a=await listen(),b=await listen()
  const extra=count?await plugin(image):[]
  p=spawn(exe,[...command(kernel,disk),...extra,'-snapshot','-serial',a.address,'-qtest',b.address,'-qtest-log',process.platform==='win32'?'NUL':'/dev/null'],{stdio:['ignore','inherit','inherit'],windowsHide:true})
  const closed=new Promise((_,no)=>{p.once('error',no);p.once('exit',()=>{dead=true;no(Error('QEMU exited'));cleanup()})})
  const guard=AbortSignal.timeout(15000)
  ;[uartSocket,wire]=await Promise.race([Promise.all([a.socket,b.socket]),closed,once(guard,'abort').then(()=>{throw Error('QEMU connection timeout')})])
  uartSocket.on('data',b=>{uart=(uart+b).slice(-65536);process.stdout.write(b)})
  const lines=createInterface({input:wire})[Symbol.asyncIterator]()
  async function ask(line){
    wire.write(line+'\n')
    const {value}=await lines.next()
    if(!value?.startsWith('OK'))throw Error('QEMU mailbox: '+value?.slice(0,80))
    return value
  }
  async function read(at,n){
    const s=await ask('read 0x'+(io+at).toString(16)+' '+n),b=Buffer.from(s.slice(5),'hex')
    assert.equal(b.length,n);return b
  }
  const write=(at,b)=>ask('write 0x'+(io+at).toString(16)+' '+b.length+' 0x'+b.toString('hex'))
  await until(()=>uart.endsWith('$ '),'shell')
  const shellMs=ms(),header=await read(0,16)
  assert.deepEqual(header,words(0x53484f53,1,320,200))
  let sent=0,last=0
  async function keys(events){
    if(!events.length)return
    assert(events.length<=64)
    const data=[]
    for(const [kind,key] of events){
      assert(Number.isInteger(key)&&key>=0&&key<=10&&[0,1,2].includes(kind))
      data.push(++sent,kind,key)
    }
    await write(44,words(0));await write(48,words(...data));await write(32,words(sent));await write(44,words(events.length))
  }
  async function frame(){
    const h=await read(16,32),id=u32(h,0),ack=u32(h,4),front=u32(h,8),sum=u32(h,12),input=u32(h,20)
    if(id===ack)return {id,input}
    assert(id===last+1&&front<=1&&ack===last)
    const version=u32(await read(4,4),0)
    const buf=unpackFrame(version,await read(816+SIZE*front,packetBytes(version)),sum)
    assert.equal(u32(await read(16,4),0),id)
    return {id,buf,input,version}
  }
  const ack=async id=>{await write(20,words(id));last=id}
  return {frame,keys,ack,shellMs,get sent(){return sent}}
}

async function play(vm){
  const token=randomBytes(24).toString('hex')
  const html=(await fs.readFile('view/index.html','utf8')).split('<main>')[0]+
  `<main><header><h1>SheetOS</h1><span>RISC-V · xv6 / QEMU reference</span></header>
  <div class="screen"><canvas id="screen" width="320" height="200" tabindex="0" aria-label="Guest display"></canvas></div>
  <div class="bar"><button id="start">Play DOOM</button><button id="size">2×</button><button id="focus">Focus game</button><span id="stats" role="status">Connecting…</span></div>
  <p>W / S move · A / D turn · F fire · E use · Enter select · Esc menu · Y / N confirm or cancel. Arrow keys also work.</p>
  <pre id="console"></pre><form><input placeholder="Try help or ls /bin" maxlength="95" aria-label="Shell command"><button>Send</button></form>
  <p>Live QEMU guest. Changes to this test disk last until you stop the server. Google Sheets execution is a separate test.</p></main>
  <script type="module">
  import {keyMap,adler} from './io.mjs'
  const $=s=>document.querySelector(s),cv=$('canvas'),ctx=cv.getContext('2d'),held=new Set(),q=[[2,0]]
  let last=0,line='',scale=2
  const release=()=>{held.clear();q.push([2,0])}
  cv.onkeydown=e=>{const key=keyMap[e.code];if(key){e.preventDefault();if(![...held].some(c=>keyMap[c]===key))q.push([1,key]);held.add(e.code)}}
  cv.onkeyup=e=>{const key=keyMap[e.code];if(key){e.preventDefault();if(held.delete(e.code)&&![...held].some(c=>keyMap[c]===key))q.push([0,key])}}
  cv.onblur=release;window.onblur=release
  $('#start').onclick=()=>{line='doom -warp 1 1 -nosound';cv.focus()}
  $('#focus').onclick=()=>cv.focus()
  $('#size').onclick=()=>{scale=scale%3+1;cv.style.width=scale*320+'px';cv.style.height='auto';$('#size').textContent=scale+'×';cv.focus()}
  $('form').onsubmit=e=>{e.preventDefault();line=$('input').value;$('input').value=''}
  async function tick(){
    try{
      const r=await fetch('./io',{method:'POST',headers:{'X-SheetOS':'${token}','Content-Type':'application/json'},body:JSON.stringify({last,line,events:q.splice(0,64)})})
      line=''
      if(!r.ok)throw Error('Connection lost. Reload to reconnect.')
      const bytes=new Uint8Array(await r.arrayBuffer()),cut=bytes.indexOf(10),h=JSON.parse(new TextDecoder().decode(bytes.slice(0,cut))),pixels=bytes.subarray(cut+1)
      if(pixels.length){
        if(pixels.length!==256000||adler(pixels)!==h.sum)throw Error('Frame checksum mismatch')
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels),320,200),0,0)
        last=h.id
      }
      if($('#console').textContent!==h.uart){$('#console').textContent=h.uart;$('#console').scrollTop=$('#console').scrollHeight}
      $('#stats').textContent='QEMU · frame '+last+' · input '+h.input
      $('#start').disabled=!h.prompt
      setTimeout(tick,h.prompt?120:12)
    }catch(e){$('#stats').textContent=e.message}
  }
  tick()
  </script>`
  let busy=false,current,waiting=[],lastContact=0,reset=false
  async function poll({last,line,events}){
    if(typeof line!=='string'||Buffer.byteLength(line)>95||/[\r\n\0]/.test(line)||!Array.isArray(events)||events.length>64)throw Error('invalid input')
    for(const e of events)if(!Array.isArray(e)||![0,1,2].includes(e[0])||!Number.isInteger(e[1])||e[1]<0||e[1]>10)throw Error('bad key')
    lastContact=ms();reset=false
    if(line&&uart.endsWith('$ '))uartSocket.write(line+'\n')
    if(current&&current.id===last){await vm.ack(last);current=null}
    const f=current||await vm.frame()
    if(f.buf)current=f
    if(waiting.length+events.length>512)waiting=[[2,0]]
    else waiting.push(...events)
    if(f.input===vm.sent&&waiting.length)await vm.keys(waiting.splice(0,64))
    const h={id:f.id,input:f.input,uart:uart.slice(-4096),prompt:uart.endsWith('$ '),sum:f.buf&&adler(f.buf)}
    return Buffer.concat([Buffer.from(JSON.stringify(h)+'\n'),f.buf||Buffer.alloc(0)])
  }
  server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
    if(req.method==='GET'&&req.url==='/io.mjs'){res.setHeader('Content-Type','text/javascript');return res.end(await fs.readFile('view/io.mjs'))}
    if(req.method!=='POST'||req.url!=='/io'||req.headers['x-sheetos']!==token)return res.writeHead(403).end()
    if(busy)return res.writeHead(409).end()
    busy=true
    try{
      let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('too large')}
      const data=await poll(JSON.parse(body))
      res.setHeader('Content-Type','application/octet-stream')
      if(data.length>8192&&req.headers['accept-encoding']?.includes('gzip')){res.setHeader('Content-Encoding','gzip');res.end(gzipSync(data,{level:1}))}
      else res.end(data)
    }catch(e){console.error(e.message);res.writeHead(400).end()}finally{busy=false}
  })
  const timer=setInterval(async()=>{
    if(busy||reset||!lastContact||ms()-lastContact<2000||dead)return
    busy=true
    try{waiting=[[2,0]];const f=current||await vm.frame();if(f.input===vm.sent){await vm.keys(waiting.splice(0));reset=true}}
    catch(e){console.error(e.message)}finally{busy=false}
  },500)
  server.listen(8080,'127.0.0.1');await once(server,'listening')
  console.log('QEMU reference monitor on http://127.0.0.1:8080/ · Ctrl+C to stop')
  try{await once(server,'close')}finally{clearInterval(timer)}
}
async function test(vm){
  const cmd='doom -warp 1 1 -nosound -trace',frames=[],inputs=[]
  const record={referenceOnly:true,oracle:'QEMU',shellMs:vm.shellMs,command:cmd,frames,inputs,hashes:manifest.hashes}
  async function shell(line,pattern){
    const n=uart.length
    uartSocket.write(line+'\n')
    await until(()=>uart.length>n&&uart.endsWith('$ '),line)
    const out=uart.slice(n)
    assert(!out.includes(' failed'),out)
    if(pattern)assert.match(out,pattern)
  }
  await shell('cd /tmp')
  await shell('help',/SheetOS \/ xv6 on RISC-V/)
  await shell('ps',/running\s+\d+\s+\d+\s+ps/)
  await shell('echo one > note')
  await shell('echo two >> note')
  await shell('cat note | grep one',/\none\r?\n/)
  await shell('cat note | grep two',/\ntwo\r?\n/)
  await shell('cd /')
  record.gameStartMs=ms()
  uartSocket.write(cmd+'\n')
  let before,after,down=0,release=0,lastAck=0
  await until(async()=>{
    if(/panic:|unexpected scause|framebuffer write failed|exec doom failed/.test(uart))throw Error('game failed')
    const f=await vm.frame()
    if(!f.buf)return false
    const level=[...uart.matchAll(/^level (\d+) (\d+) (\d+) (-?\d+) (-?\d+) (\d+) (\d+)\r?$/gm)].at(-1)?.slice(1).map(Number)
    const msNow=ms()
    frames.push({id:f.id,version:f.version,ms:msNow,sha256:sha(f.buf),adler:adler(f.buf),input:f.input,level})
    if(!record.firstFrameMs)record.firstFrameMs=msNow
    if(!before&&level&&level[2]>3&&f.id>=12){
      assert.equal(level[0],1);assert.equal(level[1],1)
      before=level
      assert.deepEqual((await vm.frame()).buf,f.buf)
      const events=[[1,1],[1,4],[1,5]]
      await vm.keys(events);inputs.push({id:f.id,events});down=f.id
    }
    if(before&&level&&!release&&f.input===3&&f.id>down+3&&(before[3]!==level[3]||before[4]!==level[4])&&before[5]!==level[5]&&before[6]>level[6]){
      after=level
      const events=[[2,0]]
      await vm.keys(events);inputs.push({id:f.id,events});release=f.id
    }
    lastAck=f.input
    await vm.ack(f.id)
    if(release&&lastAck===4&&f.id>release+2){
      assert(new Set(f.buf).size>16)
      assert(new Set(frames.slice(down-1).map(f=>f.sha256)).size>2)
      await fs.writeFile(path+'qemu.rgba',f.buf)
      return true
    }
    if(f.id>=160)throw Error('input did not change guest state')
    return false
  },'render and input',120000)
  assert(uart.includes('adding /share/doom/doom1.wad'))
  Object.assign(record,{before,after,lastAck,ok:true,uart})
  await fs.writeFile(path+'game.json',JSON.stringify(record,null,2))
  console.log('QEMU game PASS',frames.length,'frames',before,after)
}
try{
  const vm=await boot()
  if(serve)await play(vm)
  else if(process.argv[2]==='keys')await keyTrace(vm,line=>uartSocket.write(line),until,manifest.hashes,()=>uart)
  else if(count)await profile(vm,line=>uartSocket.write(line),until,manifest.hashes)
  else await test(vm)
}finally{cleanup()}
