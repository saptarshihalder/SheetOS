import {serial,num,put,zero,ram,disk,end,cases} from './layout.mjs'

export function devices(add) {
  const rx=`MID(_s,${serial},1)<>":"`
  add('claim',`_s,LET(_en,${num('enable')},_taken,${num('claim')},
    _pri,${num('threshold')},_dp,${num('diskPriority')},_up,${num('uartPriority')},
    _disk,AND(${num('irq')},BITAND(_en,2),BITAND(_taken,2)=0,_dp>_pri),
    IF(AND(${rx},BITAND(${num('ier')},1),BITAND(_en,1024),BITAND(_taken,1024)=0,
      _up>IF(_disk,_dp,_pri)),10,IF(_disk,1,0)))`)
  const uart=0x10000000, virt=uart+4096, claim=0xc201004
  const registers={
    [0xc000004]:'diskPriority',[0xc000028]:'uartPriority',[0xc002080]:'enable',
    [0xc201000]:'threshold',[uart+3]:'lcr',[virt+20]:'featureSel',[virt+56]:'num',
    [virt+68]:'ready',[virt+112]:'status',[virt+128]:'desc',[virt+144]:'avail',[virt+160]:'used'
  }
  const rd={
    [uart]:`IF(${rx},HEX2DEC(MID(_s,${serial},2)),0)`,[uart+1]:num('ier'),
    [uart+2]:`IF(AND(${rx},BITAND(${num('ier')},1)),4,1)`,[uart+5]:`IF(${rx},97,96)`,
    [virt]:0x74726976,[virt+4]:2,[virt+8]:2,[virt+12]:0x554d4551,
    [virt+16]:`IF(${num('featureSel')}=1,1,0)`,[virt+52]:256,[virt+96]:num('irq'),
    [virt+256]:(end-disk)/512,[claim]:'lv_claim(_s)'
  }
  const wr={
    [uart]:`IF(${num('lcr')}>=128,_s,lv_tx(_s,_x))`,
    [uart+1]:`IF(${num('lcr')}>=128,_s,${put('_s','ier','MOD(_x,16)')})`,
    [virt+80]:put('_s','notify','IF(_x=0,1,0)'),
    [virt+100]:put('_s','irq',`IF(MOD(_x,2),0,${num('irq')})`),
    [claim]:put('_s','claim',`${num('claim')}-BITAND(${num('claim')},2^_x)`)
  }
  for(const [addr,key] of Object.entries(registers)){
    rd[addr]=num(key)
    wr[addr]=put('_s',key,'_x')
  }
  add('tx',`_s,_x,LET(_end,FIND(":",_s),_line,RIGHT(MID(_s,_end+1,32767)&DEC2HEX(_x,2),2048),
    ${put('LEFT(_s,_end)','prompt','IF(RIGHT(_line,4)="2420",1,0)')}&_line)`)
  add('io',`_s,_m,_next,_rd,_p,_n,_b,_f,_store,
    IF(_store,LET(_x,MOD(rv_lo(_b),2^(8*_n)),
      lv_finish(${cases('_p',wr,'_s')},_m,_next,0,${zero})),
      LET(_v,${cases('_p',rd,0)},
        _u,IF(AND(_p=${uart},${rx}),REPLACE(_s,${serial},2,""),
          IF(AND(_p=${claim},_v>0),${put('_s','claim',`BITOR(${num('claim')},2^_v)`)},_s)),
        lv_finish(_u,_m,_next,_rd,lv_extend(_v,_f,_n))))`)

  // xv6 issues exactly one 1 KiB data descriptor per request. Decode the
  // queue in live RAM. The used ring and status byte commit with the data.
  add('dma',`_s,_m,LET(_a,${num('avail')},_d,${num('desc')},_u,${num('used')},_n,${num('num')},
    _last,${num('last')},_avail,lv_load(_m,_a+2,2),
    IF(_last=_avail,${put('_s','notify',0)}&"!"&_m,LET(
    _head,lv_load(_m,_a+4+2*MOD(_last,_n),2),_h,_d+16*_head,
    _buf,_d+16*lv_load(_m,_h+14,2),_tail,_d+16*lv_load(_m,_buf+14,2),
    _op,lv_load(_m,_h,4),_type,lv_load(_m,_op,4),_sector,lv_load(_m,_op+8,4),
    _src,${disk}+512*_sector,_dst,lv_load(_m,_buf,4),_status,lv_load(_m,_tail,4),
    _ui,lv_load(_m,_u+2,2),_slot,_u+4+8*MOD(_ui,_n),_new,MOD(_last+1,65536),
    IF(OR(_head>=_n,_type>1,_src+1024>${end},_dst<${ram},_dst+1024>${disk},MOD(_dst,8)<>0,
      lv_load(_m,_buf+8,4)<>1024,lv_load(_m,_buf+12,2)<>IF(_type,1,3),
      lv_load(_m,_h+12,2)<>1,lv_load(_m,_tail+12,2)<>2),NA(),LET(
      _copy,REDUCE(_m,SEQUENCE(128,1,0,8),LAMBDA(_log,_i,
        lv_store(_log,IF(_type,_src,_dst)+_i,8,lv_ram(_m,IF(_type,_dst,_src)+_i)))),
      _t,lv_store(_copy,_status,1,${zero}),_v,lv_store(_t,_slot,4,rv_pack(0,_head)),
      _w,lv_store(_v,_slot+4,4,rv_pack(0,IF(_type,1,1025))),
      _r,${put(put(put('_s','last','_new'),'irq',1),'notify','IF(_new=_avail,0,1)')},
      _r&"!"&lv_store(_w,_u+2,2,rv_pack(0,MOD(_ui+1,65536))))))))`)
}
