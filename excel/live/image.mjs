import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {elf} from '../../elf.mjs'
import {hex} from '../core.mjs'
import {ram,disk,end,cells,seed,fields,pos} from './layout.mjs'
import {findFill} from './fill.mjs'
import {formulas} from './cpu.mjs'

export const sha = b=>createHash('sha256').update(b).digest('hex')
export const field=(s,k)=>parseInt(s.slice(pos[k]-1,pos[k]-1+fields[k]),16)
export const tag=i=>'#'+hex((ram>>>12)+i,5)

export function image(dir='outputs/rv'){
  const kernel=fs.readFileSync(dir+'/kernel.elf'), fsimg=fs.readFileSync(dir+'/fs.img')
  const e=elf(kernel), {entry,loads,symbol}=e, io=symbol('sheet_io').start
  assert.equal(fsimg.length,end-disk)
  const data=Buffer.alloc(end-ram)
  for(const {start,data:bytes,size} of loads){
    assert(start>=ram && start+size<=disk)
    bytes.copy(data,start-ram)
  }
  fsimg.copy(data,disk-ram)
  const blank=Buffer.alloc(4096), banks=Array(cells)
  for(let i=0;i<cells;i++){
    const page=data.subarray(i*4096,(i+1)*4096)
    banks[i]='00000000'+(page.equals(blank)?'':page.swap64().toString('hex').toUpperCase())
  }
  return {banks,io,initial:seed(entry),names:formulas(io,findFill(e),symbol('end').start),kernel:sha(kernel),disk:sha(fsimg)}
}
