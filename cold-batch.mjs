import {coldStepFormula} from './cold.mjs'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

// Bundle instructions in one native formula. Raw RAM/disk stores never leave
// Sheets: each reducer iteration sees the earlier iteration's ordered writes.
export function coldBatchFormula(prev='B2',count=4){
  assert(/^[A-Z]{1,3}[1-9][0-9]*$/.test(prev))
  assert(Number.isInteger(count)&&count>=1&&count<=128)
  const one=coldStepFormula(3).slice(5,-1),cut=one.indexOf('_mb,LAMBDA(')
  assert(cut>0 && one.endsWith('_step(INDEX(SPLIT(B2,"@",FALSE,FALSE),1,1))'))
  const pure=one.slice(0,cut),step=one.slice(cut,one.lastIndexOf('_step(INDEX(SPLIT(B2,')).replaceAll('D2','_journal').replace('OR(_ov="",_ov="-")','OR(_ov="",_ov="-",ISERROR(FIND(";"&_k&","&TEXT(QUOTIENT(_at,4096),"0")&",",";"&_ov)))')
  const expr='_res,_step(_state),_parts,SPLIT(_res,"@",FALSE,FALSE),_next,INDEX(_parts,1,1),_w,INDEX(_parts,1,2),_next&"@"&IF(_w="-",_journal,REDUCE(_journal,SPLIT(_w,";",FALSE,FALSE),LAMBDA(_oldlog,_rec,IF(_oldlog="-",_rec,LET(_items,SPLIT(_oldlog,";",FALSE,FALSE),_key,REGEXREPLACE(_rec,",x[0-9A-F]+$",""),TEXTJOIN(";",TRUE,IFNA(FILTER(_items,MAP(_items,LAMBDA(_item,OR(LEN(_item)<>LEN(_rec),REGEXREPLACE(_item,",x[0-9A-F]+$","")<>_key)))),""),_rec))))))'
  const user=`=LET(${pure}_guest,LAMBDA(_env,_i,LET(_last,SPLIT(_env,"@",FALSE,FALSE),_state,INDEX(_last,1,1),_journal,INDEX(_last,1,2),${step}${expr})),REDUCE(${prev},SEQUENCE(1,${count}),_guest))`
  assert(user.length<50000)
  return user
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])console.log(coldBatchFormula(process.argv[2]||'B2',Number(process.argv[3]||4)))
