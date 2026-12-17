import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {coldRegisterState,loadColdElf,traceRow} from './cold.mjs'

export function plan(kernel,steps=58){
  if(!Number.isSafeInteger(steps)||steps<1||steps>4096)throw Error('bounded trace must have 1..4096 steps')
  const image=loadColdElf(kernel), boot=1008, elf=1009, rows=steps+2
  const grid=(sheetId,sr,er,sc,ec)=>({sheetId,startRowIndex:sr,endRowIndex:er,startColumnIndex:sc,endColumnIndex:ec})
  const put=(sheetId,rowIndex,columnIndex,vs)=>({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:[{values:vs.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:v.startsWith('=')?{formulaValue:v}:{stringValue:v}}))}],fields:'userEnteredValue'}})
  const add=(title,sheetId,rowCount,columnCount)=>({addSheet:{properties:{title,sheetId,gridProperties:{rowCount,columnCount,frozenRowCount:1}}}})
  const reg=coldRegisterState(image.entry)
  const requests=[add('BOOT',boot,rows,7),add('ELF',elf,32769,1),put(elf,0,0,['PT_LOAD seeds: physical RAM starting at 0x80000000; missing pages read as zeros']),put(boot,0,0,['Instruction','CPU state @ write set','Writes this step','Committed writes','Next PC (lo~hi)','Privilege','Bounded cold-start trace; no disk attached']),put(boot,1,0,[0,reg+'@-','-','-',reg.split(';')[0],3]),...Array.from(image.pages,([p,b])=>put(elf,p+1,0,[b])),put(boot,2,0,traceRow(3))]
  if(steps>1)requests.push({copyPaste:{source:grid(boot,2,3,0,6),destination:grid(boot,3,rows,0,6),pasteType:'PASTE_FORMULA',pasteOrientation:'NORMAL'}})
  return {requests}
}
if(process.argv[1]&&process.argv[1]===fileURLToPath(import.meta.url))console.log(JSON.stringify(plan(fs.readFileSync(process.argv[2]||'outputs/rv/kernel.elf'),Number(process.argv[3]||58))))
