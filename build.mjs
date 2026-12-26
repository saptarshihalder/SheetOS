import fs from 'node:fs/promises'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=path.dirname(fileURLToPath(import.meta.url)),src=path.join(root,'sys/xv6'),out=path.join(root,'outputs/rv'),pins=JSON.parse(await fs.readFile(path.join(root,'pins.json'),'utf8'))
const zig=process.env.SHEET_CC||path.resolve(root,process.platform==='win32'?'../tools/zig-x86_64-windows-0.14.1/zig.exe':'outputs/zig-x86_64-linux-0.14.1/zig')
const flags=['cc','-target','riscv64-freestanding-none','-mcpu=baseline_rv64+m+a+zicsr+zifencei-c-f-d','-mabi=lp64','-mcmodel=medany','-mno-relax','-ffreestanding','-fno-common','-fno-builtin','-fno-stack-protector','-fno-pic','-fno-pie','-nostdlib','-O2','-g','-I.','-Wno-incompatible-pointer-types-discards-qualifiers','-Wno-unknown-attributes']
const cache=path.join(root,'outputs/zig-cache')
async function run(args){return new Promise((resolve,reject)=>{const p=spawn(zig,args,{cwd:src,windowsHide:true,env:{...process.env,ZIG_GLOBAL_CACHE_DIR:path.join(cache,'global'),ZIG_LOCAL_CACHE_DIR:path.join(cache,'local')}});let err='';p.stdout.on('data',b=>process.stdout.write(b));p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('close',c=>c?reject(Error(`${args.join(' ')}\n${err}`)):resolve(err))})}
async function cc(file){const obj=file.replace(/\.[cS]$/,'.o');await run([...flags,'-c',file,'-o',obj]);return obj}
async function link(script,entry,file,objects,rt=false){await run(['build-exe','-target','riscv64-freestanding-none','-mcpu=baseline_rv64+m+a+zicsr+zifencei-c-f-d',rt?'-fcompiler-rt':'-fno-compiler-rt',`-fentry=${entry}`,'-T',script,`-femit-bin=${file}`,'-flld',...objects])}
async function pool(items,fn,workers=2){let i=0;await Promise.all(Array.from({length:workers},async()=>{while(i<items.length){const x=items[i++];await fn(x)}}))}
export class Disk{
  constructor(){this.b=Buffer.alloc(pins.machine.disk);this.bs=1024;this.nlog=49;this.ninode=512;this.inodes=2+this.nlog;this.bitmap=this.inodes+Math.floor(this.ninode/16)+1;this.start=this.bitmap+Math.floor((this.b.length/1024)/8192)+1;this.free=this.start;this.next=1;this.nodes=new Map();this.paths=new Map();this.dir('/',0);this.sb()}
  sb(){const vals=[0x10203040,this.b.length/1024,this.b.length/1024-this.start,this.ninode,this.nlog,2,this.inodes,this.bitmap];vals.forEach((v,i)=>this.b.writeUInt32LE(v,1024+i*4))}
  alloc(){assert(this.free<this.b.length/1024,'disk full');return this.free++}
  node(type){const n={ino:this.next++,type,major:0,minor:0,nlink:1,size:0,ptr:Array(13).fill(0)};assert(n.ino<this.ninode);this.nodes.set(n.ino,n);return n}
  block(n,bn){assert(bn<11+256+256*256,'file too large');if(bn<11)return n.ptr[bn]||(n.ptr[bn]=this.alloc());bn-=11;if(bn<256){if(!n.ptr[11])n.ptr[11]=this.alloc();const at=n.ptr[11]*1024+bn*4;let x=this.b.readUInt32LE(at);if(!x)this.b.writeUInt32LE(x=this.alloc(),at);return x}bn-=256;if(!n.ptr[12])n.ptr[12]=this.alloc();const at=n.ptr[12]*1024+Math.floor(bn/256)*4;let inner=this.b.readUInt32LE(at);if(!inner)this.b.writeUInt32LE(inner=this.alloc(),at);const ix=inner*1024+(bn%256)*4;let x=this.b.readUInt32LE(ix);if(!x)this.b.writeUInt32LE(x=this.alloc(),ix);return x}
  append(n,data){for(let i=0;i<data.length;){const at=n.size,block=this.block(n,Math.floor(at/1024)),len=Math.min(1024-at%1024,data.length-i);data.copy(this.b,block*1024+at%1024,i,i+len);n.size+=len;i+=len}}
  entry(n,child,name){assert(Buffer.byteLength(name)<=14,'xv6 filename >14 bytes');const b=Buffer.alloc(16);b.writeUInt16LE(child);b.write(name,2,14);this.append(n,b)}
  dir(name,parent){const n=this.node(1);this.paths.set(name,n);this.entry(n,n.ino,'.');this.entry(n,parent||n.ino,'..');if(parent){const p=this.nodes.get(parent);this.entry(p,n.ino,path.posix.basename(name));p.nlink++}return n}
  add(name,data){assert(!this.paths.has(name));const parent=this.paths.get(path.posix.dirname(name));assert(parent?.type===1,'missing parent');const n=this.node(2);this.paths.set(name,n);this.entry(parent,n.ino,path.posix.basename(name));this.append(n,Buffer.from(data));return n}
  finish(){for(const n of this.nodes.values()){const at=(this.inodes+Math.floor(n.ino/16))*1024+(n.ino%16)*64;this.b.writeUInt16LE(n.type,at);this.b.writeUInt16LE(n.major,at+2);this.b.writeUInt16LE(n.minor,at+4);this.b.writeUInt16LE(n.nlink,at+6);this.b.writeUInt32LE(n.size,at+8);n.ptr.forEach((v,i)=>this.b.writeUInt32LE(v,at+12+i*4))}for(let i=0;i<this.free;i++)this.b[this.bitmap*1024+(i>>>3)]|=1<<(i&7);return this.b}
  read(n){const b=Buffer.alloc(n.size);for(let i=0;i<n.size;i+=1024)this.b.copy(b,i,this.block(n,Math.floor(i/1024))*1024,this.block(n,Math.floor(i/1024))*1024+Math.min(1024,n.size-i));return b}
}
// Use the same disk layout when packaging a kernel and a subset of its
// programs for the workbook. The host build keeps its original fs.img.
export async function guestDisk(programs){
  const disk=new Disk()
  for(const name of ['bin','dev','tmp','home'])disk.dir('/'+name,1)
  disk.dir('/home/user',disk.paths.get('/home').ino)
  disk.dir('/share',1)
  disk.dir('/share/doom',disk.paths.get('/share').ino)
  for(const n of programs){
    const data=await fs.readFile(path.join(out,n))
    disk.add('/'+n,data)
    disk.add('/bin/'+n,data)
  }
  if(programs.includes('doom'))
    disk.add('/share/doom/doom1.wad',await fs.readFile(path.join(root,'doom1.wad')))
  disk.add('/README','SheetOS xv6 / RISC-V. Kernel and user programs must execute in Sheets formulas.\n')
  return disk
}
export async function build(){
  await fs.mkdir(out,{recursive:true});await fs.mkdir(cache,{recursive:true})
  const version=(await new Promise((ok,no)=>{let p=spawn(zig,['version'],{windowsHide:true}),s='';p.stdout.on('data',b=>s+=b);p.on('error',no);p.on('close',c=>c?no(Error('compiler failed')):ok(s.trim()))}));assert.equal(version,pins.compiler.version,'compiler version mismatch')
  const syscall=await fs.readFile(path.join(src,'kernel/syscall.h'),'utf8'),names=[...syscall.matchAll(/#define SYS_(\w+)\s+(\d+)/g)].map(x=>x[1]);const stub='#include "kernel/syscall.h"\n'+names.map(x=>`.global ${x==='sbrk'?'sys_sbrk':x}\n${x==='sbrk'?'sys_sbrk':x}:\n li a7,SYS_${x}\n ecall\n ret\n`).join('');await fs.writeFile(path.join(out,'usys.S'),stub)
  const make=await fs.readFile(path.join(src,'Makefile'),'utf8'),block=make.match(/OBJS = ([\s\S]*?)# riscv64/)[1],kernel=[...block.matchAll(/\$K\/(\w+)\.o/g)].map(x=>x[1]),kfiles=[]
  if(!kernel.includes('sheet'))kernel.push('sheet');for(const n of kernel){let ext;try{await fs.access(path.join(src,`kernel/${n}.c`));ext='c'}catch{ext='S'}kfiles.push(`kernel/${n}.${ext}`)}
  console.log(`compile ${kfiles.length} kernel files / ${version}`);await pool(kfiles,cc)
  const relOut=path.relative(src,out).replaceAll('\\','/');await link('kernel/kernel.ld','_entry',`${relOut}/kernel.elf`,kernel.map(n=>`kernel/${n}.o`))
  const libs=['ulib','printf','umalloc'];await pool(libs.map(n=>`user/${n}.c`),cc);await run([...flags,'-c',`${relOut}/usys.S`,'-o',`${relOut}/usys.o`])
  const programs=['init','sh','echo','cat','ls','mkdir','rm','ln','kill','grep','wc','forktest','usertests','stressfs','grind','zombie','sync','check','help','ps'];
  await pool(programs,async n=>{await cc(`user/${n}.c`);await link('user/user.ld','main',`${relOut}/${n}`,[`user/${n}.o`,...libs.map(l=>`user/${l}.o`),`${relOut}/usys.o`])})
  await run([...flags,'-c','../c.c','-o',`${relOut}/c.o`]);await run([...flags,'-c','../ctest.c','-o',`${relOut}/ctest.o`]);await link('user/user.ld','main',`${relOut}/ctest`,[`${relOut}/c.o`,`${relOut}/ctest.o`],true);programs.push('ctest')
  try {await fs.access(path.join(out,'doom'));programs.push('doom')} catch(e){if(e.code!=='ENOENT')throw e}
  const disk=await guestDisk(programs)
  await fs.writeFile(path.join(out,'fs.img'),disk.finish())
  const hashes={};for(const n of ['kernel.elf','fs.img',...programs]){const b=await fs.readFile(path.join(out,n));hashes[n]=createHash('sha256').update(b).digest('hex');if(n!=='fs.img'){assert.equal(b.readUInt16LE(16),2,'expected executable ELF');assert.equal(b.readUInt32LE(48)&7,0,'unsupported compressed or float ABI');assert(b.readUInt16LE(56)>0,'missing load headers');if(n!=='kernel.elf')for(let i=0,p=Number(b.readBigUInt64LE(32));i<b.readUInt16LE(56);i++,p+=b.readUInt16LE(54))if(b.readUInt32LE(p)===1)assert.equal(b.readBigUInt64LE(p+16)%4096n,0n,'xv6 needs page-aligned ELF segments')}}await fs.writeFile(path.join(out,'build.json'),JSON.stringify({compiler:version,pins,hashes,programs,usedBlocks:disk.free},null,2));console.log(`built kernel + ${programs.length} programs + ${disk.b.length} byte disk`)
}
export async function doom(){
  await fs.mkdir(out,{recursive:true});const inc=path.join(out,'inc'),relOut=path.relative(src,out).replaceAll('\\','/');await fs.mkdir(path.join(inc,'sys'),{recursive:true});await fs.copyFile(path.join(root,'sys/c.h'),path.join(inc,'c.h'))
  for(const h of ['assert.h','ctype.h','errno.h','fcntl.h','inttypes.h','stdio.h','stdlib.h','string.h','strings.h','unistd.h','sys/stat.h','sys/types.h','sys/time.h','math.h'])await fs.writeFile(path.join(inc,h),'#include "c.h"\n')
  const make=await fs.readFile(path.join(root,'sys/doom/Makefile'),'utf8'),names=make.match(/SRC_DOOM = ([^\r\n]+)/)[1].trim().split(/\s+/).map(x=>x.replace(/\.o$/,'')).filter(x=>x!=='doomgeneric_xlib'),files=[...names.map(n=>`../doom/${n}.c`),'../c.c','../port.c']
  const objects=files.map((_,i)=>`${relOut}/doom${i}.o`),extra=[`-I${relOut}/inc`,'-I..','-I../doom','-DSHEET_INDEXED','-DCMAP256','-DDOOMGENERIC_RESX=320','-DDOOMGENERIC_RESY=200','-DNORMALUNIX','-DLINUX','-D_DEFAULT_SOURCE']
  console.log(`compile ${files.length} DOOM files`);await pool(files.map((f,i)=>[f,i]),async([f,i])=>run([...flags,...extra,'-c',f,'-o',objects[i]]))
  await link('user/user.ld','main',`${relOut}/doom`,objects,true);console.log('built real RISC-V DOOM executable')
}
export function tests(){const d=new Disk(),b=Buffer.alloc(400000);for(let i=0;i<b.length;i++)b[i]=i*7&255;const n=d.add('/large',b);assert(n.ptr[12]);assert.deepEqual(d.read(n),b);const image=d.finish();for(let i=0;i<d.free;i++)assert(image[d.bitmap*1024+(i>>>3)]&(1<<(i&7)));assert.equal(image.readUInt32LE(1024),0x10203040);assert.equal(image.readUInt32LE(1028),65536);return 4}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){if(process.argv[2]==='test')console.log(`ok ${tests()} disk-image assertions`);else if(process.argv[2]==='build')await build();else if(process.argv[2]==='doom')await doom()}
