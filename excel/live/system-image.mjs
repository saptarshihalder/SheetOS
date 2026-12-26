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
