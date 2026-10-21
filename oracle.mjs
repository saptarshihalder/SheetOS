import fs from 'node:fs/promises'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'

const hash=b=>createHash('sha256').update(b).digest('hex')
const cases=[{name:'ctest',marks:[/^ctest: PASS \d+ checks \(format, heap, stdio\)\r?$/m]},{name:'check',marks:[/^check: non-yielding child preempted\r?$/m,/^check: protection, large file, seek, truncate passed\r?$/m,/^check: inherited descriptors, blocking pipe, EOF passed\r?$/m,/^check: ordinary ELF exec passed\r?$/m,/^check: PASS\r?$/m]}]
export function command(kernel,disk){return ['-machine','virt','-bios','none','-kernel',kernel,'-m','128M','-smp','1','-nographic','-monitor','none','-no-reboot','-global','virtio-mmio.force-legacy=false','-drive',`file=${disk.replaceAll(',',',,')},if=none,format=raw,id=x0`,'-device','virtio-blk-device,drive=x0,bus=virtio-mmio-bus.0']}
export function guest(exe,args,{timeout=300000,spawnFn=spawn,output=()=>{},checks=cases}={}){
  return new Promise(resolve=>{
    const started=performance.now();let log='',cur=-1,mark=0,passed=[],result=null,child,guard,killTimer,finishTimer,closed=false
    const finish=(code=null,signal=null)=>{if(closed)return;closed=true;clearTimeout(guard);clearTimeout(killTimer);clearTimeout(finishTimer);resolve({...result,ok:result?.ok===true,reason:result?.reason||'QEMU exited before all tests completed',code,signal,ms:Math.round(performance.now()-started),passed,log})}
    const stop=(ok,reason)=>{if(result)return;result={ok,reason};clearTimeout(guard);try{child.kill('SIGTERM')}catch{}killTimer=setTimeout(()=>{try{child.kill('SIGKILL')}catch{}},1000);finishTimer=setTimeout(()=>finish(null,'termination-timeout'),2000)}
    const next=()=>{cur++;if(cur===checks.length){stop(true,'all guest tests passed');return}mark=log.length;const line=checks[cur].name+'\n';queueMicrotask(()=>{if(!result)child.stdin.write(line)})}
    const data=b=>{
      if(result)return;const text=String(b);log+=text;output(text)
      if(log.length>16*1024*1024){stop(false,'UART log exceeded 16 MiB');return}
      if(/(?:^|\n)(?:panic:|ctest: FAIL|check:[^\n]*failed)/i.test(log)){stop(false,'guest reported a failure');return}
      if(!/(?:^|\r?\n)\$ $/.test(log))return
      if(cur<0){next();return}
      const body=log.slice(mark),test=checks[cur]
      if(!test.marks.every(re=>re.test(body))){stop(false,`${test.name} returned without its required PASS evidence`);return}
      passed.push({name:test.name,ms:Math.round(performance.now()-started)});next()
    }
    try{child=spawnFn(exe,args,{windowsHide:true,stdio:['pipe','pipe','pipe']})}catch(e){result={ok:false,reason:`could not start QEMU: ${e.message}`};finish();return}
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');child.stdout.on('data',data);child.stderr.on('data',data)
    child.stdin.on('error',e=>{if(!result)stop(false,`QEMU input failed: ${e.message}`)})
    child.on('error',e=>{result={ok:false,reason:`could not start QEMU: ${e.message}`};finish()})
    child.on('close',(code,signal)=>finish(code,signal))
    guard=setTimeout(()=>stop(false,`QEMU timed out after ${timeout} ms`),timeout)
  })
}
async function version(exe){return new Promise((resolve,reject)=>{let text='',done=false;const p=spawn(exe,['--version'],{windowsHide:true,stdio:['ignore','pipe','pipe']}),timer=setTimeout(()=>{p.kill('SIGKILL');end(Error('QEMU version query timed out'))},10000),end=(err)=>{if(done)return;done=true;clearTimeout(timer);err?reject(err):resolve(text.trim())};p.stdout.on('data',b=>text+=b);p.stderr.on('data',b=>text+=b);p.on('error',end);p.on('close',c=>end(c?Error(`QEMU --version exited ${c}`):null))})}
export async function run({kernel='outputs/rv/kernel.elf',disk='outputs/rv/fs.img',out='outputs/rv',exe=process.env.SHEET_QEMU||'qemu-system-riscv64',timeout=300000,output=s=>process.stdout.write(s)}={}){
  if(!Number.isSafeInteger(timeout)||timeout<1)throw Error('timeout must be a positive integer in milliseconds')
  kernel=path.resolve(kernel);disk=path.resolve(disk);out=path.resolve(out);await fs.mkdir(out,{recursive:true})
  let temp,record={referenceOnly:true,oracle:'QEMU',started:new Date().toISOString(),ok:false,kernel,disk,executable:exe,timeout,passed:[],log:''}
  try{
    const [kb,db]=await Promise.all([fs.readFile(kernel),fs.readFile(disk)]);record.hashes={kernel:hash(kb),disk:hash(db)}
    record.version=await version(exe);temp=await fs.mkdtemp(path.join(out,'qemu-'));const copy=path.join(temp,'disk.img');await fs.writeFile(copy,db)
    assert.equal(hash(await fs.readFile(copy)),record.hashes.disk,'test disk copy mismatch')
    const args=command(kernel,copy);record.args=args;Object.assign(record,await guest(exe,args,{timeout,output}))
    const [ka,da]=await Promise.all([fs.readFile(kernel),fs.readFile(disk)]);record.originalsUnchanged=hash(ka)===record.hashes.kernel&&hash(da)===record.hashes.disk
    if(!record.originalsUnchanged){record.ok=false;record.reason='canonical kernel or disk changed during the oracle run; evidence is invalid'}
  }catch(e){record.ok=false;record.reason=e.message}
  finally{
    record.finished=new Date().toISOString()
    if(temp&&path.dirname(temp)===out&&path.basename(temp).startsWith('qemu-'))await fs.rm(temp,{recursive:true,force:true})
    await fs.writeFile(path.join(out,'qemu.json'),JSON.stringify(record,null,2))
  }
  return record
}
function mock(scenario){return(exe,args)=>{
  const p=new EventEmitter();p.stdout=new PassThrough();p.stderr=new PassThrough();p.stdin=new PassThrough();let dead=false
  p.kill=s=>{if(dead)return;dead=true;queueMicrotask(()=>p.emit('close',null,s));return true}
  p.stdin.on('data',b=>{const cmd=b.toString().trim();queueMicrotask(()=>{if(dead)return;if(scenario==='fail')p.stdout.write('ctest: FAIL formatting\n$ ');else if(scenario==='missing')p.stdout.write('exec ctest failed\n$ ');else p.stdout.write(cmd==='ctest'?'ctest: PASS 382 checks (format, heap, stdio)\n$ ':'check: non-yielding child preempted\nusertrap(): unexpected scause 0xf pid=5\ncheck: protection, large file, seek, truncate passed\ncheck: inherited descriptors, blocking pipe, EOF passed\ncheck: ordinary ELF exec passed\ncheck: PASS\n$ ')})})
  queueMicrotask(()=>{if(scenario==='exit'){p.emit('close',1,null);return}if(scenario==='error'){p.emit('error',Error('ENOENT'));return}if(scenario!=='timeout')p.stdout.write('xv6 kernel is booting\ninit: starting sh\n$ ')})
  return p
}}
export async function tests(){
  let n=0,eq=(a,b)=>{assert.deepEqual(a,b);n++}
  let r=await guest('qemu',[],{spawnFn:mock('pass'),timeout:1000});eq(r.ok,true);eq(r.passed.map(x=>x.name),['ctest','check']);eq(r.signal,'SIGTERM')
  for(const kind of ['fail','missing','exit','error','timeout']){r=await guest('qemu',[],{spawnFn:mock(kind),timeout:5});eq(r.ok,false);eq(r.passed.length,0)}
  const args=command('/kernel','/disk,a');eq(args[args.indexOf('-drive')+1],'file=/disk,,a,if=none,format=raw,id=x0');eq(args[args.indexOf('-smp')+1],'1')
  return n
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  if(process.argv[2]==='test')console.log(`ok ${await tests()} QEMU runner assertions (mock transport only)`)
  else{const [kernel,disk,ms]=process.argv.slice(2),r=await run({...(kernel?{kernel}:{}),...(disk?{disk}:{}),...(ms?{timeout:Number(ms)}:{})});console.log(`\nQEMU oracle: ${r.ok?'PASS':'FAIL'} / ${r.reason}`);process.exitCode=r.ok?0:1}
}
