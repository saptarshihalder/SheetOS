import fs from 'node:fs'
import {guestDisk} from '../../build.mjs'

export async function systemImage(){
  const {programs}=JSON.parse(fs.readFileSync('outputs/rv/build.json'))
  const disk=await guestDisk(programs.filter(p=>p!=='doom'))
  const dir='outputs/live/system'
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(dir+'/fs.img',disk.finish())
  fs.copyFileSync('outputs/rv/kernel.elf',dir+'/kernel.elf')
  return dir
}

// Local-only, silent image. Keep directory entries, lengths and block
// numbers stable so every non-audio read has the original address.
export async function privateImage(){
  const {programs}=JSON.parse(fs.readFileSync('outputs/rv/build.json'))
  if(!programs.includes('doom'))throw Error('Build the full guest first (node build.mjs doom && node build.mjs build)')
  const disk=await guestDisk(programs)
  const node=disk.paths.get('/share/doom/doom1.wad')
  const wad=disk.read(node)
  const count=wad.readUInt32LE(4), table=wad.readUInt32LE(8)
  if(wad.toString('ascii',0,4)!=='IWAD'||table+16*count>wad.length)
    throw Error('Invalid IWAD directory')
  let tracks=0
  for(let i=0;i<count;i++){
    const p=table+16*i, at=wad.readUInt32LE(p), n=wad.readUInt32LE(p+4)
    if(wad.toString('ascii',p+8,p+10)!=='D_')continue
    if(at+n>wad.length||at<12||at+n>table)throw Error('Invalid music entry')
    for(let j=at;j<at+n;){
      const block=disk.block(node,Math.floor(j/disk.bs)), offset=j%disk.bs
      const bytes=Math.min(at+n-j,disk.bs-offset)
      const start=block*disk.bs+offset
      disk.b.fill(0,start,start+bytes)
      j+=bytes
    }
    tracks++
  }
  const clean=disk.read(node)
  if(!tracks||clean.includes('MUS\x1a')||clean.includes('MThd'))throw Error('Unexpected score data')
  const dir='outputs/private/guest'
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(dir+'/fs.img',disk.finish())
  fs.copyFileSync('outputs/rv/kernel.elf',dir+'/kernel.elf')
  console.log('Private disk, removed',tracks,'music entries')
  return dir
}
