import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

export const lit=x=>{x=BigInt.asUintN(64,BigInt(x));return `"${Number(x&0xffffffffn)}~${Number(x>>32n)}"`}
export const math=`
_b,4294967296,_m,65536,
_lo,LAMBDA(_v,VALUE(INDEX(SPLIT(_v,"~"),1,1))),_hi,LAMBDA(_v,VALUE(INDEX(SPLIT(_v,"~"),1,2))),
_mk,LAMBDA(_l,_h,TEXT(MOD(_l,_b),"0")&"~"&TEXT(MOD(_h,_b),"0")),
_eq,LAMBDA(_a,_z,AND(_lo(_a)=_lo(_z),_hi(_a)=_hi(_z))),
_lt,LAMBDA(_a,_z,OR(_hi(_a)<_hi(_z),AND(_hi(_a)=_hi(_z),_lo(_a)<_lo(_z)))),
_slt,LAMBDA(_a,_z,IF((_hi(_a)>=2147483648)<>(_hi(_z)>=2147483648),_hi(_a)>=2147483648,_lt(_a,_z))),
_add,LAMBDA(_a,_z,LET(_l,_lo(_a)+_lo(_z),_mk(_l,_hi(_a)+_hi(_z)+QUOTIENT(_l,_b)))),
_neg,LAMBDA(_a,_mk(-_lo(_a),-_hi(_a)-IF(_lo(_a)>0,1,0))),_sub,LAMBDA(_a,_z,_add(_a,_neg(_z))),
_and,LAMBDA(_a,_z,_mk(BITAND(_lo(_a),_lo(_z)),BITAND(_hi(_a),_hi(_z)))),
_or,LAMBDA(_a,_z,_mk(BITOR(_lo(_a),_lo(_z)),BITOR(_hi(_a),_hi(_z)))),
_xor,LAMBDA(_a,_z,_mk(BITXOR(_lo(_a),_lo(_z)),BITXOR(_hi(_a),_hi(_z)))),
_shl,LAMBDA(_a,_nn,LET(_n,MOD(_nn,64),IF(_n=0,_a,IF(_n<32,_mk(MOD(_lo(_a),2^(32-_n))*2^_n,MOD(_hi(_a),2^(32-_n))*2^_n+QUOTIENT(_lo(_a),2^(32-_n))),_mk(0,MOD(_lo(_a),2^(64-_n))*2^(_n-32)))))),
_shr,LAMBDA(_a,_nn,LET(_n,MOD(_nn,64),IF(_n=0,_a,IF(_n<32,_mk(QUOTIENT(_lo(_a),2^_n)+MOD(_hi(_a),2^_n)*2^(32-_n),QUOTIENT(_hi(_a),2^_n)),_mk(QUOTIENT(_hi(_a),2^(_n-32)),0))))),
_sar,LAMBDA(_a,_nn,LET(_n,MOD(_nn,64),_v,_shr(_a,_n),IF(OR(_n=0,_hi(_a)<2147483648),_v,IF(_n<32,_mk(_lo(_v),_hi(_v)+_b-2^(32-_n)),_mk(_lo(_v)+_b-2^(64-_n),_b-1))))),
_sx,LAMBDA(_v,_n,IF(_v>=2^(_n-1),_mk(_v+_b-2^_n,_b-1),_mk(_v,0))),
_digit,LAMBDA(_a,_n,MOD(QUOTIENT(IF(_n<2,_lo(_a),_hi(_a)),IF(MOD(_n,2)=0,1,_m)),_m)),
_prod,LAMBDA(_a,_z,LET(_a0,_digit(_a,0),_a1,_digit(_a,1),_a2,_digit(_a,2),_a3,_digit(_a,3),_z0,_digit(_z,0),_z1,_digit(_z,1),_z2,_digit(_z,2),_z3,_digit(_z,3),
_p0,_a0*_z0,_p1,_a0*_z1+_a1*_z0+QUOTIENT(_p0,_m),_p2,_a0*_z2+_a1*_z1+_a2*_z0+QUOTIENT(_p1,_m),_p3,_a0*_z3+_a1*_z2+_a2*_z1+_a3*_z0+QUOTIENT(_p2,_m),_p4,_a1*_z3+_a2*_z2+_a3*_z1+QUOTIENT(_p3,_m),_p5,_a2*_z3+_a3*_z2+QUOTIENT(_p4,_m),_p6,_a3*_z3+QUOTIENT(_p5,_m),
_mk(MOD(_p0,_m)+MOD(_p1,_m)*_m,MOD(_p2,_m)+MOD(_p3,_m)*_m)&";"&_mk(MOD(_p4,_m)+MOD(_p5,_m)*_m,MOD(_p6,_m)+QUOTIENT(_p6,_m)*_m))),
_mul,LAMBDA(_a,_z,INDEX(SPLIT(_prod(_a,_z),";"),1,1)),_mhu,LAMBDA(_a,_z,INDEX(SPLIT(_prod(_a,_z),";"),1,2)),
_mhsu,LAMBDA(_a,_z,IF(_hi(_a)>=2147483648,_sub(_mhu(_a,_z),_z),_mhu(_a,_z))),
_mhs,LAMBDA(_a,_z,LET(_v,_mhsu(_a,_z),IF(_hi(_z)>=2147483648,_sub(_v,_a),_v))),
_qr,LAMBDA(_a,_z,IF(_eq(_z,"0~0"),"4294967295~4294967295;"&_a,REDUCE("0~0;0~0",SEQUENCE(1,64,63,-1),LAMBDA(_s,_i,LET(_q,INDEX(SPLIT(_s,";"),1,1),_r,INDEX(SPLIT(_s,";"),1,2),_bit,MOD(IF(_i<32,QUOTIENT(_lo(_a),2^_i),QUOTIENT(_hi(_a),2^(_i-32))),2),_rr,_add(_shl(_r,1),_mk(_bit,0)),_take,OR(_hi(_r)>=2147483648,NOT(_lt(_rr,_z))),_add(_shl(_q,1),_mk(IF(_take,1,0),0))&";"&IF(_take,_sub(_rr,_z),_rr)))))),
_div,LAMBDA(_a,_z,INDEX(SPLIT(_qr(_a,_z),";"),1,1)),_rem,LAMBDA(_a,_z,INDEX(SPLIT(_qr(_a,_z),";"),1,2)),
_abs,LAMBDA(_a,IF(_hi(_a)>=2147483648,_neg(_a),_a)),
_sdiv,LAMBDA(_a,_z,IF(_eq(_z,"0~0"),"4294967295~4294967295",LET(_v,_div(_abs(_a),_abs(_z)),IF((_hi(_a)>=2147483648)<>(_hi(_z)>=2147483648),_neg(_v),_v)))),
_srem,LAMBDA(_a,_z,LET(_v,_rem(_abs(_a),_abs(_z)),IF(_hi(_a)>=2147483648,_neg(_v),_v)))`.replace(/\n/g,'')

export const formula=expr=>`=LET(${math},${expr})`
export function cases(){
  const u=x=>BigInt.asUintN(64,x),s=x=>BigInt.asIntN(64,x), out=[]
  let seed=0xdeadbeef12345678n
  const next=()=>{seed=u(seed^(seed<<13n));seed=u(seed^(seed>>7n));return seed=u(seed^(seed<<17n))}
  const add=(name,expr,want)=>out.push({name,formula:formula(expr),want:String(want)})
  for(let j=0;j<4;j++){
    const a=next(),b=next(),aa=lit(a),bb=lit(b)
    for(const [name,expr,v] of [['add',`_add(${aa},${bb})`,a+b],['sub',`_sub(${aa},${bb})`,a-b],['mul',`_mul(${aa},${bb})`,a*b],['mulhu',`_mhu(${aa},${bb})`,a*b>>64n],['mulh',`_mhs(${aa},${bb})`,s(a)*s(b)>>64n],['and',`_and(${aa},${bb})`,a&b],['xor',`_xor(${aa},${bb})`,a^b],['divu',`_div(${aa},${bb})`,a/b],['remu',`_rem(${aa},${bb})`,a%b],['div',`_sdiv(${aa},${bb})`,s(a)/s(b)],['rem',`_srem(${aa},${bb})`,s(a)%s(b)]])add(`${name} ${j}`,expr,lit(u(v)).slice(1,-1))
    for(const n of [0,1,31,32,33,63])for(const [name,v] of [['shl',u(a<<BigInt(n))],['shr',a>>BigInt(n)],['sar',u(s(a)>>BigInt(n))]])add(`${name} ${j}/${n}`,`_${name}(${aa},${n})`,lit(v).slice(1,-1))
  }
  add('divide by zero','_div("12~0","0~0")','4294967295~4294967295')
  add('signed overflow','_sdiv("0~2147483648","4294967295~4294967295")','0~2147483648')
  add('negate minimum','_neg("0~2147483648")','0~2147483648')
  return out
}

export function benchRows(){return cases().map(x=>[x.name,x.want,x.formula])}
async function nativePackage(file){
  const {default:Zip}=await import('jszip'),z=await Zip.loadAsync(await fs.readFile(file))
  for(const n of Object.keys(z.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n))){const xml=await z.file(n).async('string');z.file(n,xml.replace(/<f\b[^>]*>[\s\S]*?<\/f>/g,f=>f.replace(/_xlfn\.|_xlws\./g,'')))}
  await fs.writeFile(file,await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}))
}
export async function buildBench(file){
  const {Workbook,SpreadsheetFile}=await import('@oai/artifact-tool')
  const w=Workbook.create(),s=Object.fromEntries(['BENCH','IN','OUT','PAGE','MATH','ISA'].map(n=>[n,w.worksheets.add(n)]))
  for(const x of Object.values(s)){x.showGridLines=false;x.getRange('A1:J30').format.font={name:'Arial',size:11};x.getRange('A1:J30').format.columnWidth=15}
  s.BENCH.getRange('A1').values=[['SheetOS code23 / live formula benchmark']]
  s.BENCH.getRange('A3:B12').values=[['test','live value'],['pulse',0],['committed additions',0],['64-bit accumulator',''],['math failures',0],['page bytes',0],['frame ID',0],['status','BENCH'],['instructions/sec','unmeasured'],['first frame latency','unmeasured']]
  s.BENCH.getRange('A15').values=[['This workbook tests hardware primitives. It does not boot xv6 or run DOOM.']]
  s.BENCH.getRange('A17').values=[['Change IN!C1 to request a transaction. Repeating the same pulse must retain state.']]
  s.IN.getRange('A1:J1').values=[[1,'bench-23',0,0,0,0,0,0,'','PAUSE']]
  s.IN.getRange('A3:C66').values=Array.from({length:64},()=>[0,'',0])
  s.IN.getRange('A70:J70').values=[['version','boot','pulse','frame ack','event seq','held','event count','UART seq','UART hex','RUN/PAUSE/STEP']]
  s.IN.getRange('A1:J1').format.fill='#fff2cc'
  const cpu=`=LET(${math},_old,B2,_pulse,N('IN'!C1),_ini,"0|0|0~0",_s,IF(OR(_old="",_old=0),_ini,_old),_p,VALUE(INDEX(SPLIT(_s,"|"),1,1)),_n,VALUE(INDEX(SPLIT(_s,"|"),1,2)),_a,INDEX(SPLIT(_s,"|"),1,3),IF(OR(_pulse=_p,'IN'!J1="PAUSE"),_s,_pulse&"|"&(_n+256)&"|"&REDUCE(_a,SEQUENCE(1,256),LAMBDA(_v,_j,_add(_v,"4294967295~1")))))`
  s.BENCH.getRange('B2').formulas=[[cpu]]
  s.BENCH.getRange('B4').formulas=[['=IN!C1']]
  s.BENCH.getRange('B5').formulas=[['=VALUE(INDEX(SPLIT(B2,"|"),1,2))']]
  s.BENCH.getRange('B6').formulas=[['=INDEX(SPLIT(B2,"|"),1,3)']]
  const cs=cases(),last=cs.length+1
  s.MATH.getRange(`A1:D${last}`).values=[['operation','expected','actual','equal'],...cs.map(x=>[x.name,x.want,'',''])]
  s.MATH.getRange(`C2:C${last}`).formulas=cs.map(x=>[x.formula])
  s.MATH.getRange('D2').formulas=[['=B2=C2']];s.MATH.getRange(`D2:D${last}`).fillDown()
  const ic=(await import('./ins.mjs')).cases(),ilast=ic.length+1
  s.ISA.getRange(`A1:D${ilast}`).values=[['instruction','expected','actual','equal'],...ic.map(x=>[x.name,x.expected,'',''])]
  s.ISA.getRange(`C2:C${ilast}`).formulas=ic.map(x=>[x.formula])
  s.ISA.getRange('D2').formulas=[['=B2=C2']];s.ISA.getRange(`D2:D${ilast}`).fillDown()
  s.BENCH.getRange('B7').formulas=[[`=ROWS(MATH!D2:D${last})-COUNTIF(MATH!D2:D${last},TRUE)`]]
  s.PAGE.getRange('A1:C1').values=[['page','committed [pulse|hex]','ack']]
  s.PAGE.getRange('A2').values=[[0]]
  s.PAGE.getRange('B2').formulas=[['=LET(_p,N(IN!C1),_s,IF(OR(B2="",B2=0),"0|x"&REPT("00",4096),B2),_last,VALUE(INDEX(SPLIT(_s,"|"),1,1)),_v,INDEX(SPLIT(_s,"|"),1,2),_at,2*MOD(_p,4096)+2,IF(OR(_p=_last,IN!J1="PAUSE"),_s,_p&"|"&REPLACE(_v,_at,2,DEC2HEX(MOD(_p,256),2))))']]
  s.PAGE.getRange('C2').formulas=[['=VALUE(INDEX(SPLIT(B2,"|"),1,1))']]
  s.BENCH.getRange('B8').formulas=[['=(LEN(PAGE!B2)-LEN(TEXT(PAGE!C2,"0"))-2)/2']]
  s.OUT.getRange('P1').formulas=[['=LET(_o,P1,_f,IF(OR(_o="",_o=0),0,_o),IF(AND(IN!J1<>"PAUSE",IN!D1>=_f,IN!C1>_f),IN!C1,_f))']]
  s.OUT.getRange('A1:O1').values=[[1,'bench-23',0,320,200,'RGBA8',125,256000,'',0,0,'BENCH',0,0,0]]
  s.OUT.getRange('C1').formulas=[['=P1']];s.OUT.getRange('J1').formulas=[['=IN!E1']];s.OUT.getRange('K1').formulas=[['=VALUE(INDEX(SPLIT(BENCH!B2,"|"),1,1))']];s.OUT.getRange('M1').formulas=[['=BENCH!B5']]
  s.OUT.getRange('B2').values=[['Pixel transfer benchmark. No game is running.']]
  const bytes=`_v,MAKEARRAY(1,2048,LAMBDA(_r,_c,LET(_n,(ROW()-2)*2048+_c-1,_px,QUOTIENT(_n,4),SWITCH(MOD(_n,4),0,MOD(_px+P$1,256),1,MOD(QUOTIENT(_px,320)+P$1,256),2,MOD(QUOTIENT(_px,256),256),255))))`
  s.OUT.getRange('A2').formulas=[[`=LET(${bytes},TEXTJOIN("",FALSE,MAP(_v,LAMBDA(_x,DEC2HEX(_x,2)))))`]];s.OUT.getRange('A2:A126').fillDown()
  s.OUT.getRange('C2').formulas=[[`=LET(${bytes},SUM(_v))`]];s.OUT.getRange('C2:C126').fillDown()
  s.OUT.getRange('D2').formulas=[[`=LET(${bytes},SUM(MAKEARRAY(1,2048,LAMBDA(_r,_c,(256000-(ROW()-2)*2048-_c+1)*INDEX(_v,1,_c)))))`]];s.OUT.getRange('D2:D126').fillDown()
  s.OUT.getRange('I1').formulas=[['=LOWER(DEC2HEX(MOD(256000+SUM(D2:D126),65521)*65536+MOD(1+SUM(C2:C126),65521),8))']]
  s.BENCH.getRange('B9').formulas=[['=OUT!C1']]
  for(const x of Object.values(s)){x.getRange('A1:J1').format.font.bold=true;x.getRange('A1:J1').format.fill='#eeeeee'}
  s.BENCH.getRange('A1').format.font={name:'Arial',size:16,bold:true};s.BENCH.getRange('A1').format.fill='#ffffff';s.BENCH.getRange('A3:A12').format.columnWidth=28;s.BENCH.getRange('B3:B12').format.columnWidth=26
  w.recalculate()
  await fs.mkdir(path.dirname(file),{recursive:true})
  const image=await w.render({sheetName:'BENCH',range:'A1:H19',scale:1,format:'png'})
  await fs.writeFile(file+'.png',new Uint8Array(await image.arrayBuffer()))
  await (await SpreadsheetFile.exportXlsx(w)).save(file)
  await nativePackage(file)
  await fs.writeFile(file+'.formulas.json',JSON.stringify({cpu,cases:cs,rows:last},null,2))
  return {file,mathCases:cs.length,cpuChars:cpu.length}
}
export function tests(){let n=0;for(const c of cases()){assert(c.formula.length<50000);assert(!c.formula.includes('BigInt'));n++}assert.equal(lit(-1n),'"4294967295~4294967295"');assert(cases().length>100);return n+2}
export async function buildMachine(file){
  const [{Workbook,SpreadsheetFile},cpu,mem]=await Promise.all([import('@oai/artifact-tool'),import('./cpu.mjs'),import('./mem.mjs')])
  const w=Workbook.create(),s=w.worksheets.add('CPU'),input=w.worksheets.add('IN'),bytes=Buffer.alloc(8192)
  const program=[0x00000097,0x02a00113,0x1020b023,0x1000b183,0x00218233,0x10500073]
  program.forEach((v,i)=>bytes.writeUInt32LE(v,i*4))
  const opts={ramPages:2,diskPages:2,ram:mem.pages(bytes)}
  mem.install(w,opts)
  const memory=mem.memory({ram:"'RAM'!$C$2:$C$3",disk:"'DISK'!$C$2:$C$3",...opts}),transaction=mem.transaction({ramAck:"'RAM'!$D$2:$D$3",diskAck:"'DISK'!$D$2:$D$3",...opts}),control=cpu.controller({memory,transaction}),v=cpu.views()
  input.getRange('A1:J1').values=[[1,'cpu-24',0,0,0,0,0,0,'','PAUSE']]
  input.getRange('A4:B7').values=[['clock','Increase C1 by one to retire one instruction'],['mode','J1: RUN or PAUSE'],['program','AUIPC / ADDI / SD / LD / ADD / WFI'],['scope','CPU integration test, 8 KiB RAM; not an xv6 boot']]
  input.getRange('A1:J1').format.fill='#fff2cc'
  s.getRange('A1:H1').values=[['SheetOS code24','formula CPU + transactional memory','bus request','epoch','phase','committed state','requested pulse','committed pulse']]
  s.getRange('B2').formulas=[[control]]
  s.getRange('C2:H2').formulas=[[v.request,v.epoch,v.phase,v.state,v.pulse,v.committedPulse]]
  s.getRange('A4:B11').values=[['field','value'],['PC',''],['mode',''],['cycles',''],['instructions retired',''],['virtual time',''],['stop',''],['trap','']]
  for(const [row,field] of [[5,1],[6,2],[7,3],[8,4],[9,5],[10,11],[11,12]])s.getRange(`B${row}`).formulas=[[`=INDEX(SPLIT(F2,";",FALSE,FALSE),1,${field})`]]
  s.getRange('D4:E36').values=[['register','packed lo~hi'],...Array.from({length:32},(_,i)=>['x'+i,''])]
  s.getRange('E5:E36').formulas=Array.from({length:32},(_,i)=>[`=INDEX(SPLIT(INDEX(SPLIT($F$2,";",FALSE,FALSE),1,9),","),1,${i+1})`])
  s.getRange('A14:B18').values=[['after six pulses','expected'],['retired',6],['x2 / x3','42~0'],['x4','84~0'],['RAM bytes 256..263','2A00000000000000']]
  s.getRange('A21').values=[['Actual guest instructions execute in formulas. No guest CPU runs in the browser.']]
  s.getRange('A23').values=[['This small integration fixture does not run the kernel, DOOM, MMIO or paging.']]
  for(const sh of w.worksheets.items){sh.showGridLines=false;sh.getRange('A1:H1').format.fill='#172333';sh.getRange('A1:H1').format.font={color:'#ffffff',bold:true};sh.getRange('A1:H36').format.columnWidth=22}
  s.getRange('A1:B1').format.columnWidth=34;s.getRange('B2:H2').format.rowHeight=20;s.getRange('B2:H2').format.font={size:8};s.getRange('A4:B4').format.font.bold=true
  await fs.mkdir(path.dirname(file),{recursive:true});await(await SpreadsheetFile.exportXlsx(w)).save(file);await nativePackage(file)
  await fs.writeFile(file+'.formulas.json',JSON.stringify({control,views:v,memory,transaction,program,ramSeed:opts.ram.get(0),limits:{ramPages:2,diskPages:2}},null,2))
  return {file,program,ramBytes:8192,kernel:false}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){if(process.argv[2]==='test')console.log(`ok ${tests()} generator checks (not live formula execution)`);else if(process.argv[2]==='emit')console.log(JSON.stringify({math}));else if(process.argv[2]==='bench'||process.argv[2]==='machine')(process.argv[2]==='bench'?buildBench(process.argv[3]||'outputs/code23/Bench.xlsx'):buildMachine(process.argv[3]||'outputs/code24/Machine.xlsx')).then(console.log).catch(e=>{console.error(e);process.exitCode=1})}
