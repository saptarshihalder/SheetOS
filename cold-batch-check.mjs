import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {reference} from './cold.mjs'
import {plan} from './cold-plan.mjs'
import {coldBatchFormula} from './cold-batch.mjs'

const [mode='check',file='outputs/rv/kernel.elf',arg='105',size='32']=process.argv.slice(2), kernel=fs.readFileSync(file), batches=Number(arg),batch=Number(size)
assert(Number.isSafeInteger(batch)&&batch>=1&&batch<=128 && Number.isSafeInteger(batches)&&batches>=1&&batches*batch<=4096)
if(mode==='plan'){
  const {requests}=plan(kernel,1)
  requests.push({addSheet:{properties:{sheetId:1010,title:'BATCH',gridProperties:{rowCount:batches+2,columnCount:6,frozenRowCount:1}}}})
  const write=(r,vs)=>({updateCells:{start:{sheetId:1010,rowIndex:r,columnIndex:0},rows:[{values:vs.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:v.startsWith('=')?{formulaValue:v}:{stringValue:v}}))}],fields:'userEnteredValue'}})
  requests.push(write(0,['Instructions','CPU state @ committed write log','Next PC','Privilege','UART bytes (hex)','Stop']),write(1,[0,"='BOOT'!B2"]),write(2,[`=A2+${batch}`,coldBatchFormula('B2',batch),'=INDEX(SPLIT(B3,";",FALSE,FALSE),1,1)','=INDEX(SPLIT(B3,";",FALSE,FALSE),1,2)','=INDEX(SPLIT(INDEX(SPLIT(INDEX(SPLIT(B3,"@",FALSE,FALSE),1,1),";",FALSE,FALSE),1,13),":",FALSE,FALSE),1,2)','=INDEX(SPLIT(B3,";",FALSE,FALSE),1,11)']))
  if(batches>1)requests.push({copyPaste:{source:{sheetId:1010,startRowIndex:2,endRowIndex:3,startColumnIndex:0,endColumnIndex:6},destination:{sheetId:1010,startRowIndex:3,endRowIndex:batches+2,startColumnIndex:0,endColumnIndex:6},pasteType:'PASTE_FORMULA',pasteOrientation:'NORMAL'}})
  console.log(JSON.stringify({requests}))
} else if(mode==='check'){
  const hashes=[],journal=new Map()
  const sha=s=>createHash('sha256').update(s).digest('hex')
  for(const [i,record] of reference(kernel,batches*batch).entries()){
    const [state,patches]=record.split('@')
    for(const p of patches.split(';'))if(p!=='-'){const key=p.replace(/,x[0-9A-F]+$/,'')+'/'+p.length;journal.delete(key);journal.set(key,p)}
    if((i+1)%batch===0)hashes.push(sha(state+'@'+([...journal.values()].join(';')||'-')))
  }
  console.log(JSON.stringify(hashes))
} else throw Error('unknown mode')
