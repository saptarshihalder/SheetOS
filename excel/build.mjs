import {readFileSync, mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {media} from './dma.mjs'
import {compile} from './compiler.mjs'
import {loop,burst} from './burst.mjs'

const model = compile(readFileSync('outputs/rv/kernel.elf'))
const disk = media(readFileSync('outputs/rv/fs.img'))
const out = process.argv[2] || 'outputs/excel'
mkdirSync(out,{recursive:true})
execFileSync(process.env.PYTHON || 'python3',['excel/workbook.py',out],{
  input:JSON.stringify({...model,loop,burst,disk}), stdio:['pipe','inherit','inherit']
})
