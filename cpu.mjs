import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {math,lit} from './f.mjs'
import {decode} from './ins.mjs'
import {RV} from './rv.mjs'
import {memory as mem,transaction as tx} from './mem.mjs'

export const csr=[0x300,0x302,0x303,0x304,0x305,0x306,0x30a,0x340,0x341,0x342,0x343,0x344,0x105,0x106,0x10a,0x140,0x141,0x142,0x143,0x180,0x14d,0x3a0,0x3a2,...Array.from({length:16},(_,i)=>0x3b0+i)]
export const fields=['pc','mode','cycles','instret','time','wfi','reservation','reservation_size','registers','csrs','stop','trap']
export const limits={isa:'RV64IM/A + CSR bare-address first slice',missing:['Sv39 translation and A/D updates','PMP beyond entry-zero unlocked TOR','UART, PLIC and virtio devices','timer MMIO (Sstc CSR timer works)'],instructionPerPulse:1,ramBase:0x80000000,ramBytes:128<<20}
const pair=x=>lit(x).slice(1,-1),q=x=>'"'+String(x).replaceAll('"','""')+'"'
export function state(m=new RV(),stop='-'){
  return [pair(m.pc),m.mode,pair(m.cycles),pair(m.instret),pair(m.time),+m.wfi,m.res?pair(m.res.a):'-',m.res?.n||0,m.x.map(pair).join(','),csr.map(n=>pair(m.csr.get(n)||0n)).join(','),stop,m.last?.trap?`${m.last.trap.irq?'i':''}${m.last.trap.cause}`:'-'].join(';')
}
export const initial=()=>state()

export const step=`
_part,LAMBDA(_s,_n,INDEX(SPLIT(_s,";",FALSE,FALSE),1,_n)),
_ids,{${csr.join(',')}},
_raw,LAMBDA(_cs,_n,IFERROR(INDEX(SPLIT(_cs,","),1,MATCH(_n,_ids,0)),"FAULT")),
_set,LAMBDA(_cs,_n,_v,TEXTJOIN(",",FALSE,MAP(SEQUENCE(1,${csr.length}),LAMBDA(_j,IF(INDEX(_ids,1,_j)=_n,_v,INDEX(SPLIT(_cs,","),1,_j)))))),
_bit,LAMBDA(_v,_n,MOD(_lo(_shr(_v,_n)),2)=1),
_hex,LAMBDA(_v,_n,TEXTJOIN("",FALSE,MAP(SEQUENCE(1,_n,0),LAMBDA(_j,DEC2HEX(MOD(_lo(_shr(_v,_j*8)),256),2))))),
_patch,LAMBDA(_pa,_n,_v,"r,"&QUOTIENT(_lo(_pa)-2147483648,4096)&","&MOD(_lo(_pa),4096)&",x"&_hex(_v,_n)),
_alu,LAMBDA(_i,_a,_z,_pc,LET(${decode})),
_step,LAMBDA(_s,LET(
_pc,_part(_s,1),_mode,VALUE(_part(_s,2)),_cycles,_add(_part(_s,3),"1~0"),_ret,_part(_s,4),_time,_add(_part(_s,5),"1~0"),_wait,VALUE(_part(_s,6))=1,_reservation,_part(_s,7),_resn,VALUE(_part(_s,8)),_regs,SPLIT(_part(_s,9),","),_cs,_part(_s,10),_stop,_part(_s,11),
_ms,_raw(_cs,768),_deleg,_raw(_cs,771),_satp,_raw(_cs,384),
_pending,_or(_and(_raw(_cs,836),"2~0"),IF(AND(_bit(_raw(_cs,778),63),NOT(_lt(_time,_raw(_cs,333)))),"32~0","0~0")),
_enabled,_and(_pending,_raw(_cs,772)),
_target,LAMBDA(_n,IF(_bit(_deleg,_n),1,3)),
_deliver,LAMBDA(_n,AND(_bit(_enabled,_n),OR(_mode<_target(_n),AND(_mode=_target(_n),_bit(_ms,IF(_target(_n)=3,3,1)))))),
_irq,IF(_deliver(1),1,IF(_deliver(5),5,-1)),
_idle,AND(_wait,_irq<0,_eq(_enabled,"0~0")),
_cfg,_raw(_cs,928),_top,_shl(_raw(_cs,944),2),
_pmpunsupported,OR(_hi(_cfg)<>0,AND(_lo(_cfg)<>0,OR(_lo(_cfg)>15,_lo(_cfg)<8)),NOT(_eq(_raw(_cs,930),"0~0"))),
_pm,LAMBDA(_pa,_n,_kind,_eff,OR(_eff=3,AND(_lo(_cfg)>=8,_lo(_cfg)<=15,_hi(_cfg)=0,NOT(_lt(_top,_add(_pa,_mk(_n,0)))),_bit(_cfg,_kind)))),
_range,LAMBDA(_pa,_n,AND(_hi(_pa)=0,_lo(_pa)>=2147483648,_lo(_pa)+_n<=2281701376)),
_read,LAMBDA(_pa,_n,IF(_range(_pa,_n),_mr("r",_lo(_pa)-2147483648,_n),"0~0")),
_fetchbad,IF(MOD(_lo(_pc),4)<>0,0,IF(OR(NOT(_range(_pc,4)),NOT(_pm(_pc,4,2,_mode))),1,-1)),
_fetchraw,IF(OR(_fetchbad>=0,_irq>=0,_idle),"0~0",_read(_pc,4)),_fetchok,REGEXMATCH(_fetchraw,"^[0-9]+~[0-9]+$"),
_i,IF(_fetchok,_lo(_fetchraw),0),
_op,MOD(_i,128),_f,MOD(QUOTIENT(_i,4096),8),_rd,MOD(QUOTIENT(_i,128),32),_rs,MOD(QUOTIENT(_i,32768),32),_rt,MOD(QUOTIENT(_i,1048576),32),_a,INDEX(_regs,1,_rs+1),_z,INDEX(_regs,1,_rt+1),
_ii,_sx(QUOTIENT(_i,1048576),12),_si,_sx(QUOTIENT(_i,33554432)*32+MOD(QUOTIENT(_i,128),32),12),
_isalu,OR(_op=55,_op=23,_op=111,_op=103,_op=99,_op=19,_op=27,_op=51,_op=59),
_ar,IF(_isalu,_alu(_i,_a,_z,_pc),"0~0|"&_add(_pc,"4~0")),
_badalu,LEFT(_ar,5)="TRAP~",_aluval,IF(_badalu,"0~0",INDEX(SPLIT(_ar,"|"),1,1)),_alupc,IF(_badalu,_pc,INDEX(SPLIT(_ar,"|"),1,2)),
_mem,OR(_op=3,_op=35,_op=47),_fn,QUOTIENT(_i,134217728),_lr,AND(_op=47,_fn=2),_sc,AND(_op=47,_fn=3),
_size,IF(_op=3,2^MOD(_f,4),IF(_op=35,2^MIN(_f,3),IF(_op=47,IF(_f=2,4,8),1))),
_addr,IF(_op=47,_a,_add(_a,IF(_op=35,_si,_ii))),
_eff,IF(AND(_mode=3,_bit(_ms,17)),MOD(QUOTIENT(_lo(_ms),2048),4),_mode),
_store,OR(_op=35,AND(_op=47,NOT(_lr))),
_badmem,AND(_mem,OR(AND(_op=3,_f>6),AND(_op=35,_f>3),AND(_op=47,OR(AND(_f<>2,_f<>3),AND(_lr,_rt<>0),ISNA(MATCH(_fn,{0,1,2,3,4,8,12,16,20,24,28},0)))))),
_memfault,IF(_badmem,2,IF(NOT(_mem),-1,IF(MOD(_lo(_addr),_size)<>0,IF(_store,6,4),IF(OR(NOT(_range(_addr,_size)),NOT(_pm(_addr,_size,IF(_store,1,0),_eff))),IF(_store,7,5),-1)))),
_oldraw,IF(AND(_mem,_memfault<0),_read(_addr,_size),"0~0"),_oldok,REGEXMATCH(_oldraw,"^[0-9]+~[0-9]+$"),_old,IF(_oldok,_oldraw,"0~0"),
_signedold,IF(_size=8,_old,_sx(_lo(_old),_size*8)),_bv,IF(_size=8,_z,_mk(_lo(_z),0)),_signedbv,IF(_size=8,_bv,_sx(_lo(_bv),32)),
_hit,AND(_reservation=_addr,_resn=_size),
_amov,SWITCH(_fn,0,_add(_old,_bv),1,_bv,3,_bv,4,_xor(_old,_bv),8,_or(_old,_bv),12,_and(_old,_bv),16,IF(_slt(_signedold,_signedbv),_old,_bv),20,IF(_slt(_signedold,_signedbv),_bv,_old),24,IF(_lt(_old,_bv),_old,_bv),28,IF(_lt(_old,_bv),_bv,_old),"0~0"),
_memval,IF(_op=47,IF(_sc,_mk(IF(_hit,0,1),0),_signedold),IF(_f<4,_signedold,_old)),
_cn,QUOTIENT(_i,1048576),_kind,MOD(_f,4),_isc,AND(_op=115,_f<>0),_src,IF(_f>=5,_mk(_rs,0),_a),_writing,AND(_isc,OR(_kind=1,_rs<>0)),
_readcsr,LAMBDA(_n,SWITCH(_n,256,_and(_ms,"909666~2147483651"),260,_and(_raw(_cs,772),_deleg),324,_and(_pending,_deleg),836,_pending,769,"1315073~2147483648",3072,_cycles,3073,_time,3074,_ret,2816,_cycles,2818,_ret,3857,"0~0",3858,"0~0",3859,"0~0",3860,"0~0",_raw(_cs,_n))),
_cv,IF(_isc,_readcsr(_cn),"0~0"),
_csrpriv,AND(_isc,OR(MOD(QUOTIENT(_cn,256),4)>_mode,AND(_writing,QUOTIENT(_cn,1024)=3),AND(_cn=384,_mode=1,_bit(_ms,20)),AND(_cn>=3072,_cn<=3074,_mode<3,OR(NOT(_bit(_raw(_cs,774),_cn-3072)),AND(_mode=0,NOT(_bit(_raw(_cs,262),_cn-3072))))),AND(_cn=333,_mode<3,OR(NOT(_bit(_raw(_cs,778),63)),NOT(_bit(_raw(_cs,774),1)))))),
_cbad,AND(_isc,OR(_kind=0,_cv="FAULT",_csrpriv)),
_newcv,IF(_cbad,"0~0",SWITCH(_kind,1,_src,2,_or(_cv,_src),3,_and(_cv,_xor(_src,"4294967295~4294967295")),"0~0")),
_wc,IF(_cn=256,768,IF(_cn=260,772,IF(_cn=324,836,_cn))),
_masked,SWITCH(_cn,256,_or(_and(_ms,"4294057629~2147483644"),_and(_newcv,"909666~2147483651")),260,_or(_and(_raw(_cs,772),_xor(_deleg,"4294967295~4294967295")),_and(_and(_newcv,_deleg),"2730~0")),324,_and(_newcv,"2~0"),836,_and(_newcv,"2~0"),772,_and(_newcv,"2730~0"),771,_and(_newcv,"2730~0"),770,_and(_newcv,"46079~0"),778,_and(_newcv,"0~2684354560"),833,_and(_newcv,"4294967294~4294967295"),321,_and(_newcv,"4294967294~4294967295"),773,IF(MOD(_lo(_newcv),4)>1,_and(_newcv,"4294967292~4294967295"),_newcv),261,IF(MOD(_lo(_newcv),4)>1,_and(_newcv,"4294967292~4294967295"),_newcv),384,IF(OR(QUOTIENT(_hi(_newcv),268435456)=0,QUOTIENT(_hi(_newcv),268435456)=8),_newcv,_satp),IF(AND(_cn>=944,_cn<960),_and(_newcv,"4294967295~4194303"),_newcv)),
_mret,_i=807403635,_sret,_i=270532723,_wfi,_i=273678451,_sfence,BITAND(_i,4261445631)=301990003,
_return,OR(_mret,_sret),_returnmode,IF(_mret,MOD(QUOTIENT(_lo(_ms),2048),4),IF(_bit(_ms,8),1,0)),
_returnpc,IF(_mret,_raw(_cs,833),_raw(_cs,321)),
_sysbad,AND(_op=115,_f=0,OR(AND(_mret,OR(_mode<>3,_returnmode=2)),AND(_sret,OR(_mode<1,AND(_mode=1,_bit(_ms,22)))),AND(_wfi,OR(_mode<1,AND(_mode<3,_bit(_ms,21)))),AND(_sfence,OR(_mode<1,AND(_mode=1,_bit(_ms,20)))),NOT(OR(_i=115,_i=1048691,_mret,_sret,_wfi,_sfence)))),
_returnms,IF(_mret,_or(_and(_ms,IF(_returnmode=3,"4294961015~4294967295","4294829943~4294967295")),_mk(IF(_bit(_ms,7),136,128),0)),_or(_and(_ms,"4294835933~4294967295"),_mk(IF(_bit(_ms,5),34,32),0))),
_normalcs,IF(_return,_set(_cs,768,_returnms),IF(AND(_writing,NOT(_cbad)),_set(_cs,_wc,_masked),_cs)),
_known,OR(_isalu,_mem,_op=115,AND(_op=15,OR(_f=0,_f=1))),
_cause,IF(_irq>=0,_irq,IF(_idle,-1,IF(_fetchbad>=0,_fetchbad,IF(OR(NOT(_known),_badmem,_cbad,_sysbad,AND(_isalu,_badalu,RIGHT(_ar,1)="2")),2,IF(AND(_isalu,_badalu),0,IF(_memfault>=0,_memfault,IF(_i=115,IF(_mode=3,11,IF(_mode=1,9,8)),IF(_i=1048691,3,IF(AND(_return,MOD(_lo(_returnpc),4)<>0),0,-1))))))))),
_trap,_cause>=0,
_jumptarget,SWITCH(_op,103,_and(_add(_a,_ii),"4294967294~4294967295"),111,_add(_pc,_sx(QUOTIENT(_i,2147483648)*1048576+MOD(QUOTIENT(_i,4096),256)*4096+MOD(QUOTIENT(_i,1048576),2)*2048+MOD(QUOTIENT(_i,2097152),1024)*2,21)),99,_add(_pc,_sx(QUOTIENT(_i,2147483648)*4096+MOD(QUOTIENT(_i,128),2)*2048+MOD(QUOTIENT(_i,33554432),64)*32+MOD(QUOTIENT(_i,256),16)*2,13)),_pc),
_tval,IF(_irq>=0,"0~0",IF(_fetchbad>=0,_pc,IF(_cause=2,_mk(_i,0),IF(_memfault>=0,_addr,IF(_cause=3,_pc,IF(_cause=0,IF(_return,_returnpc,_jumptarget),"0~0")))))),
_to,IF(AND(_mode<>3,_bit(_raw(_cs,IF(_irq>=0,771,770)),MAX(_cause,0))),1,3),
_tms,IF(_to=3,_or(_and(_ms,"4294961015~4294967295"),_mk(_mode*2048+IF(_bit(_ms,3),128,0),0)),_or(_and(_ms,"4294967005~4294967295"),_mk(IF(_mode=1,256,0)+IF(_bit(_ms,1),32,0),0))),
_tbase,IF(_to=3,832,320),_trapcs,_set(_set(_set(_set(_cs,768,_tms),_tbase+1,_and(_pc,"4294967294~4294967295")),_tbase+2,_mk(MAX(_cause,0),IF(_irq>=0,2147483648,0))),_tbase+3,_tval),
_vec,_raw(_cs,IF(_to=3,773,261)),_trappc,_add(_and(_vec,"4294967292~4294967295"),_mk(IF(AND(_irq>=0,MOD(_lo(_vec),4)=1),_irq*4,0),0)),
_write,AND(NOT(_trap),NOT(_idle),OR(AND(_isalu,_op<>99),_op=3,_op=47,_isc)),
_value,IF(_mem,_memval,IF(_isc,_cv,_aluval)),
_outregs,TEXTJOIN(",",FALSE,MAP(SEQUENCE(1,32,0),LAMBDA(_r,IF(_r=0,"0~0",IF(AND(_write,_r=_rd),_value,INDEX(_regs,1,_r+1)))))),
_patches,IF(AND(NOT(_trap),NOT(_idle),_store,OR(NOT(_sc),_hit)),_patch(_addr,_size,IF(_op=35,_z,_amov)),"-"),
_outres,IF(OR(_trap,AND(_mem,_store)),"-",IF(AND(_lr,NOT(_idle)),_addr,_reservation)),
_outresn,IF(_outres="-",0,IF(_lr,_size,_resn)),
_why,IF(_stop<>"-",_stop,IF(OR(NOT(_fetchok),NOT(_oldok)),"memory_bank_fault",IF(OR(AND(_mode<>3,QUOTIENT(_hi(_satp),268435456)<>0),AND(_mem,_eff<>3,QUOTIENT(_hi(_satp),268435456)<>0)),"unsupported_sv39",IF(_pmpunsupported,"unsupported_pmp",IF(AND(_mem,_memfault>=0,_hi(_addr)=0,OR(AND(_lo(_addr)>=268435456,_lo(_addr)<268443648),AND(_lo(_addr)>=201326592,_lo(_addr)<205520896),AND(_lo(_addr)>=33554432,_lo(_addr)<33619968))),"unsupported_mmio","-"))))),
_outpc,IF(_trap,_trappc,IF(_idle,_pc,IF(_return,_returnpc,_alupc))),
_outmode,IF(_trap,_to,IF(_return,_returnmode,_mode)),
_outcycles,IF(AND(_writing,_cn=2816,NOT(_trap)),_newcv,_cycles),
_outret,IF(OR(_trap,_idle),_ret,_add(IF(AND(_writing,_cn=2818),_newcv,_ret),"1~0")),
_outwait,IF(_trap,0,IF(_idle,1,IF(_wfi,1,0))),
_outcs,IF(_trap,_trapcs,_normalcs),
IF(_why<>"-",TEXTJOIN(";",FALSE,_pc,_mode,_part(_s,3),_ret,_part(_s,5),IF(_wait,1,0),_reservation,_resn,_part(_s,9),_cs,_why,_part(_s,12))&"@-",TEXTJOIN(";",FALSE,_outpc,_outmode,_outcycles,_outret,_time,_outwait,_outres,_outresn,_outregs,_outcs,"-",IF(_trap,IF(_irq>=0,"i","")&_cause,"-"))&"@"&_patches)
))`.replace(/\n/g,'')

export function stepFormula(s,{memory='_mr,LAMBDA(_kind,_offset,_bytes,"0~0")',select=''}={}){
  const run=`_step(${q(s)})`
  return `=LET(${math},${memory},${step},${select?`_result,${run},${select}`:run})`
}

export function controller({self="'CPU'!B2",pulse="'IN'!C1",run="'IN'!J1",memory=mem(),transaction=tx(),init=initial()}={}){
  if(!memory||!transaction)throw Error('memory() and transaction() LET helpers required')
  const boot=`0#I#0|0|A|#${init}#${init}#0#0`
  return `=LET(${math},_old,${self},_s,IF(OR(_old="",_old=0),${q(boot)},_old),_env,SPLIT(_s,"#",FALSE,FALSE),_epoch,VALUE(INDEX(_env,1,1)),_phase,INDEX(_env,1,2),_req,INDEX(_env,1,3),_live,INDEX(_env,1,4),_candidate,INDEX(_env,1,5),_last,VALUE(INDEX(_env,1,6)),_ack,VALUE(INDEX(_env,1,7)),_pulse,N(${pulse}),${memory},${transaction},${step},_hold,${run}="PAUSE",IF(_phase="P",IF(_mtready("P"),_epoch&"#C#"&SUBSTITUTE(_req,"|P|","|C|")&"#"&_live&"#"&_candidate&"#"&_last&"#"&_ack,_s),IF(_phase="C",IF(_mtready("C"),(_epoch+1)&"#I#"&_req&"#"&_candidate&"#"&_candidate&"#"&_last&"#"&_last,_s),IF(OR(_hold,_pulse<=_last,_part(_live,11)<>"-"),_s,LET(_result,_step(_live),_new,INDEX(SPLIT(_result,"@",FALSE,FALSE),1,1),_patches,INDEX(SPLIT(_result,"@",FALSE,FALSE),1,2),_epoch&"#P#"&(_epoch+1)&"|"&_epoch&"|P|"&IF(_patches="-","",_patches)&"#"&_live&"#"&_new&"#"&_pulse&"#"&_ack)))))`
}

export const views=(cell="'CPU'!B2")=>({epoch:`=VALUE(INDEX(SPLIT(${cell},"#"),1,1))`,phase:`=INDEX(SPLIT(${cell},"#"),1,2)`,request:`=INDEX(SPLIT(${cell},"#"),1,3)`,state:`=INDEX(SPLIT(${cell},"#"),1,4)`,pulse:`=VALUE(INDEX(SPLIT(${cell},"#"),1,6))`,committedPulse:`=VALUE(INDEX(SPLIT(${cell},"#"),1,7))`})

export function cases(){
  const out=[],base=0x80000000n,word=(op,rd,f,a,b,hi=0)=>(hi<<25)|(b<<20)|(a<<15)|(f<<12)|(rd<<7)|op,imm=(op,rd,f,a,n)=>((n&4095)<<20)|(a<<15)|(f<<12)|(rd<<7)|op
  const add=(name,ins,setup=()=>{})=>{
    const m=new RV(),cells=new Map(),write=(off,n,v)=>{m.write(base+BigInt(off),n,v);cells.set(`${off}:${n}`,pair(v))}
    setup(m,write);m.write(m.pc,4,BigInt(ins>>>0));cells.set(`${Number(m.pc-base)}:4`,pair(BigInt(ins>>>0)))
    const before=state(m),memory=`_mr,LAMBDA(_kind,_offset,_bytes,SWITCH(_offset&":"&_bytes,${[...cells].flatMap(([k,v])=>[q(k),q(v)]).join(',')},"0~0"))`
    const result=m.step();const patches=result.stores.map(({a,n,v})=>{const b=Buffer.alloc(n);for(let j=0;j<n;j++)b[j]=Number(v>>BigInt(j*8)&255n);return `r,${Number(a-base)>>12},${Number(a)&4095},x${b.toString('hex').toUpperCase()}`}).join(';')||'-'
    out.push({name,formula:stepFormula(before,{memory}),expected:state(m)+'@'+patches})
  }
  add('addi retirement',imm(19,10,0,0,42))
  add('x0 stays zero',imm(19,0,0,0,-1))
  add('mul 64 exact',word(51,3,0,1,2,1),m=>{m.x[1]=0x123456789abcdef0n;m.x[2]=0xfedcba9876543210n})
  add('unsigned division',word(51,3,5,1,2,1),m=>{m.x[1]=0xffffffffffffffffn;m.x[2]=33n})
  add('signed load byte',imm(3,3,0,1,0),(m,w)=>{m.x[1]=base+256n;w(256,1,255n)})
  add('load doubleword',imm(3,3,3,1,0),(m,w)=>{m.x[1]=base+256n;w(256,8,0xfedcba9876543210n)})
  add('store doubleword',word(35,0,3,1,2),(m,w)=>{m.x[1]=base+256n;m.x[2]=0x123456789abcdef0n})
  add('misaligned load trap',imm(3,3,3,1,0),m=>{m.x[1]=base+257n;m.csr.set(0x305,base+512n)})
  add('misaligned store no patch',word(35,0,3,1,2),m=>{m.x[1]=base+257n;m.x[2]=19n;m.csr.set(0x305,base+512n)})
  add('LR.D reservation',word(47,3,3,1,0,8),(m,w)=>{m.x[1]=base+256n;w(256,8,19n)})
  add('SC.D success',word(47,3,3,1,2,12),m=>{m.x[1]=base+256n;m.x[2]=29n;m.res={a:m.x[1],n:8}})
  add('SC.D failure',word(47,3,3,1,2,12),m=>{m.x[1]=base+256n;m.x[2]=29n})
  add('AMOADD.D',word(47,3,3,1,2),(m,w)=>{m.x[1]=base+256n;m.x[2]=29n;w(256,8,19n)})
  add('M ECALL',115,m=>m.csr.set(0x305,base+512n))
  add('illegal instruction',0xffffffff,m=>m.csr.set(0x305,base+512n))
  add('MRET to supervisor',0x30200073,m=>{m.csr.set(0x300,1n<<11n);m.csr.set(0x341,base+512n)})
  add('CSR read/write',imm(115,3,1,1,0x340),m=>{m.x[1]=0x123456789abcdef0n;m.csr.set(0x340,29n)})
  add('CSR zero source read',imm(115,3,2,0,0x340),m=>m.csr.set(0x340,29n))
  add('read-only CSR write trap',imm(115,3,1,1,0xc00),m=>{m.x[1]=12n;m.csr.set(0x305,base+512n)})
  add('WFI enters wait',0x10500073)
  add('WFI advances virtual time',0x13,m=>{m.wfi=true;m.time=41n})
  add('Sstc interrupt preempts',0x13,m=>{m.mode=1;m.csr.set(0x3a0,15n);m.csr.set(0x3b0,0x3fffffffffffffn);m.csr.set(0x300,2n);m.csr.set(0x303,32n);m.csr.set(0x304,32n);m.csr.set(0x30a,1n<<63n);m.csr.set(0x14d,1n);m.csr.set(0x105,base+512n)})
  add('user ECALL delegation',115,m=>{m.mode=0;m.csr.set(0x3a0,15n);m.csr.set(0x3b0,0x3fffffffffffffn);m.csr.set(0x302,256n);m.csr.set(0x105,base+512n)})
  add('user privileged CSR trap',imm(115,3,2,0,0x300),m=>{m.mode=0;m.csr.set(0x3a0,15n);m.csr.set(0x3b0,0x3fffffffffffffn);m.csr.set(0x305,base+512n)})
  add('SSTATUS masked read',imm(115,3,2,0,0x100),m=>m.csr.set(0x300,0xffffffffffffffffn))
  add('SSTATUS preserves machine bits',imm(115,3,1,1,0x100),m=>{m.x[1]=0x80000003000de162n;m.csr.set(0x300,0x1008n)})
  add('SRET user return',0x10200073,m=>{m.csr.set(0x300,0x20022n);m.csr.set(0x141,base+512n)})
  add('JAL misaligned target',0x002000ef,m=>m.csr.set(0x305,base+512n))
  add('JALR misaligned target',imm(103,3,0,1,0),m=>{m.x[1]=base+2n;m.csr.set(0x305,base+512n)})
  add('branch misaligned target',0x00000163,m=>m.csr.set(0x305,base+512n))
  add('branch does not write rd bits',0x00000863,m=>{m.x[16]=91n})
  add('PMP deny user load',imm(3,3,3,1,0),m=>{m.mode=0;m.x[1]=base+4096n;m.csr.set(0x3a0,13n);m.csr.set(0x3b0,(base+4096n)>>2n);m.csr.set(0x305,base+512n)})
  add('AMOMIN.W signed comparison',word(47,3,2,1,2,64),(m,w)=>{m.x[1]=base+256n;m.x[2]=1n;w(256,4,0x80000000n)})
  add('AMOMAXU.D unsigned comparison',word(47,3,3,1,2,112),(m,w)=>{m.x[1]=base+256n;m.x[2]=0xffffffffffffffffn;w(256,8,19n)})
  add('timer vector mode',0x13,m=>{m.mode=1;m.csr.set(0x300,2n);m.csr.set(0x303,32n);m.csr.set(0x304,32n);m.csr.set(0x30a,1n<<63n);m.csr.set(0x14d,1n);m.csr.set(0x105,(base+512n)|1n)})
  add('S software interrupt',0x13,m=>{m.mode=1;m.csr.set(0x300,2n);m.csr.set(0x303,2n);m.csr.set(0x304,2n);m.csr.set(0x344,2n);m.csr.set(0x105,base+512n)})
  const stopped=(name,m,why,memory)=>out.push({name,formula:stepFormula(state(m),{memory}),expected:state(m,why)+'@-'})
  const vm=new RV();vm.mode=1;vm.csr.set(0x180,8n<<60n);stopped('Sv39 explicitly unsupported',vm,'unsupported_sv39','_mr,LAMBDA(_k,_a,_n,"19~0")')
  stopped('bank corruption stops unchanged',new RV(),'memory_bank_fault','_mr,LAMBDA(_k,_a,_n,"FAULT~bank")')
  const mmio=new RV();mmio.x[1]=0x10000000n;stopped('UART requires device implementation',mmio,'unsupported_mmio',`_mr,LAMBDA(_k,_a,_n,${q(pair(BigInt(imm(3,3,0,1,0))))})`)
  return [...out,...controlCases(),...busCases()]
}

export function controlCases(){
  const m=new RV(),ins=0x02a00513,before=state(m);m.write(m.pc,4,BigInt(ins));m.step();const after=state(m)
  const env=(epoch,phase,req,live,candidate,pulse,ack=0)=>[epoch,phase,req,live,candidate,pulse,ack].join('#')
  const idle=env(0,'I','0|0|A|',before,before,0),prep=env(0,'P','1|0|P|',before,after,1),commit=env(0,'C','1|0|C|',before,after,1),done=env(1,'I','1|0|C|',after,after,1,1)
  const memory=`_mr,LAMBDA(_k,_a,_n,${q(pair(BigInt(ins)))})`,out=[]
  const add=(name,self,expected,{ready='FALSE',pulse=1,run='RUN'}={})=>out.push({name,formula:controller({self:q(self),pulse:String(pulse),run:q(run),memory,transaction:`_mtready,LAMBDA(_phase,${ready})`}),expected})
  add('control stages candidate without publishing',idle,prep)
  add('control waits for prepare ack',prep,prep)
  add('control prepare ack requests commit',prep,commit,{ready:'TRUE'})
  add('control waits for commit ack',commit,commit)
  add('control publishes only after commit ack',commit,done,{ready:'TRUE'})
  add('control repeated pulse is idempotent',done,done,{ready:'TRUE'})
  add('control pause stops new work',idle,idle,{run:'PAUSE'})
  add('control pause drains prepared transaction',commit,done,{ready:'TRUE',run:'PAUSE'})
  const invalidAck=controller({self:q(prep),pulse:'1',run:q('RUN'),memory,transaction:tx({ramAck:'{"99|1|P|"}',diskAck:'{"99|1|P|"}',ramPages:1,diskPages:1})})
  out.push({name:'control empty-store real bus ack',formula:invalidAck,expected:commit})
  return out
}

export function busCases(){
  const m=new RV(),ins=0x0020b023;m.x[1]=0x80000100n;m.x[2]=0x123456789abcdef0n;const before=state(m);m.write(m.pc,4,BigInt(ins));m.step();const after=state(m)
  const patch='r,0,256,xF0DEBC9A78563412',prep=`0#P#1|0|P|${patch}#${before}#${after}#1#0`,commit=prep.replace('|P|','|C|').replace('#P#','#C#'),done=`1#I#1|0|C|${patch}#${after}#${after}#1#1`,out=[]
  const add=(name,self,ack,expected)=>out.push({name,formula:controller({self:q(self),pulse:'1',run:q('RUN'),memory:'_mr,LAMBDA(_k,_a,_n,"0~0")',transaction:tx({ramAck:`{${q(ack)}}`,diskAck:`{${q(ack)}}`,ramPages:1,diskPages:1})}),expected})
  add('bus rejects wrong transaction ack',prep,'2|1|P|',prep)
  add('bus rejects wrong epoch ack',prep,'1|2|P|',prep)
  add('bus rejects failed bank ack',prep,'1|1|F|identity',prep)
  add('bus prepare remains unpublished',prep,'1|1|P|',commit)
  add('bus commit waits for C ack',commit,'1|1|P|',commit)
  add('bus commit publishes matching ack',commit,'1|1|C|',done)
  add('bus duplicate committed pulse',done,'1|1|C|',done)
  return out
}

function balanced(s){let depth=0,str=false;for(let i=0;i<s.length;i++){if(s[i]==='"'){if(str&&s[i+1]==='"'){i++;continue}str=!str}else if(!str){if(s[i]==='(')depth++;if(s[i]===')')depth--;assert(depth>=0,`extra closing parenthesis at ${i}`)}}assert(!str,'unclosed formula string');assert.equal(depth,0,'unclosed formula parenthesis')}

export function tests(){
  const cs=cases();for(const c of cs){assert(c.formula.length<50000,`${c.name}: ${c.formula.length}`);assert(!c.expected.includes('undefined'));balanced(c.formula)}
  assert.equal(csr.length,new Set(csr).size);assert.equal(initial().split(';').length,fields.length)
  const f=controller();assert(f.length<50000);assert(f.includes('_mtready("C")'));assert(f.includes('_phase="P"'));balanced(f)
  return {fixtures:cs.length,stepChars:cs[0].formula.length,controllerChars:f.length,live:false,limits}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){if(process.argv[2]==='test')console.log(JSON.stringify(tests()));if(process.argv[2]==='emit')console.log(JSON.stringify({fields,csr,limits,initial:initial(),cases:cases()}))}
