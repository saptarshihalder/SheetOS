// Authoring only. No part of this tool is used by the running workbook.
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {image} from './image.mjs'
import {systemImage} from './system-image.mjs'
import {pos} from './layout.mjs'
import {excel} from '../core.mjs'

const [out='outputs/excel',guest]=process.argv.slice(2)
const model=image(guest||await systemImage())
model.pos=pos
model.encode=excel('IF(LEN(Control!B13)=0,"",REDUCE("",SEQUENCE(LEN(Control!B13)),LAMBDA(_a,_i,_a&DEC2HEX(CODE(MID(Control!B13,_i,1)),2))))&"0A"')
model.custom=!!guest
fs.mkdirSync(out,{recursive:true})
execFileSync(process.env.PYTHON||'python3',['excel/live/workbook.py',out+'/SheetOS-Live.xlsx'],{
  input:JSON.stringify(model),stdio:['pipe','inherit','inherit']
})
