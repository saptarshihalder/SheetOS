import {num,put,pos} from './layout.mjs'

export function clock(add,io){
  // Only accept a new key once the previous event was consumed. A frame
  // acknowledgement and the key write land in the same memory transaction.
  add('keyboard',`_m,_event,LET(_seq,lv_load(_m,${io+32},4),
    IF(OR(_event=0,_seq<>lv_load(_m,${io+36},4)),_m,LET(
      _id,rv_pack(0,_seq+1),_a,lv_store(_m,${io+32},4,_id),
      _b,lv_store(_a,${io+44},4,rv_pack(0,1)),_c,lv_store(_b,${io+48},4,_id),
      _d,lv_store(_c,${io+52},4,rv_pack(0,IF(_event>0,1,0))),
      lv_store(_d,${io+56},4,rv_pack(0,ABS(_event))))))`)
  add('input',`_s,_cmd,_bytes,_ack,_event,LET(
    _frame,${num('frame')},_receive,_cmd>${num('command')},
    _t,IF(_receive,REPLACE(${put(put('_s','prompt',0),'command','_cmd')},FIND(":",_s),0,_bytes),_s),
    _send,IF(AND(_frame>0,_ack=_frame),lv_load("",${io+20},4)<>_frame,FALSE),
    _t&"!"&IF(_send,lv_keyboard(lv_store("",${io+20},4,rv_pack(0,_frame)),_event),""))`)
  add('stop',`_s,_limit,_ack,OR(${num('time')}>=_limit,${num('prompt')}=1,${num('frame')}>_ack,LEN(_s)>20000)`)
  add('batch',`_state,_size,_limit,_cmd,_bytes,_ack,_event,_fast,LET(
    _s,lv_prefix(_state),_start,lv_input(_s,_cmd,_bytes,_ack,_event),
    _result,REDUCE(_start,SEQUENCE(_size),LAMBDA(_x,_j,
      IF(RIGHT(_x,1)="~",_x,IF(lv_stop(_x,_limit,_ack),_x,IF(_fast,lv_fast(_x,_limit),lv_tick(_x)))))),
    IF(RIGHT(_result,1)="~",LEFT(_result,LEN(_result)-1),_result))`)
  add('advance',`_state,_size,_limit,_cmd,_bytes,_ack,_event,_fast,
    IF(lv_ready(lv_log(_state),lv_epoch(_state)),
      IF(AND(${num('time','_state')}<_limit,${num('frame','_state')}<=_ack,
        OR(${num('prompt','_state')}=0,_cmd>${num('command','_state')})),
        lv_batch(_state,_size,_limit,_cmd,_bytes,_ack,_event,_fast),_state),_state)`)
  add('output',`_s,LET(_txt,MID(lv_prefix(_s),FIND(":",_s)+1,2048),
    IF(LEN(_txt)=0,"",REDUCE("",SEQUENCE(LEN(_txt)/2,1,1,2),LAMBDA(_t,_i,
      _t&IFERROR(CHAR(HEX2DEC(MID(_txt,_i,2))),"?")))))`)
  // Adler-32 over the fixed CPU prefix. Exclude serial queues and the
  // batch log so the same cycle is comparable at any batch size.
  add('stamp',`_s,DEC2HEX(REDUCE(1,SEQUENCE(${(pos.lcr-1)/2},1,1,2),
    LAMBDA(_h,_i,LET(_a,MOD(MOD(_h,65536)+HEX2DEC(MID(_s,_i,2)),65521),
      _a+65536*MOD(INT(_h/65536)+_a,65521)))),8)`)
  // Scan out eight pixels at a time. Each little-endian word in RAM
  // is stored most significant byte first in the sheet.
  add('line',`_a,REDUCE("",SEQUENCE(40,1,0,8),LAMBDA(_row,_i,_row&lv_ram("",_a+_i)))`)
  // Six evenly spaced levels per channel. The raw palette stays in RAM.
  add('color',`_v,INT((MOD(_v,256)+25)/51)*36+
    INT((MOD(INT(_v/256),256)+25)/51)*6+INT((MOD(INT(_v/65536),256)+25)/51)`)
}
