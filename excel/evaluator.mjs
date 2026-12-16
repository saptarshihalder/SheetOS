// Test-only interpreter for the scalar subset emitted by compiler.mjs.
// Parse the serialized Excel expressions, never JS source or guest opcodes.
import assert from 'node:assert/strict'

const precedence = {'=':1,'<>':1,'<':1,'>':1,'<=':1,'>=':1,'&':2,'+':3,'-':3,'*':4,'/':4,'^':5}
const operations = {
  '=':(a,b)=>a===b, '<>':(a,b)=>a!==b, '<':(a,b)=>a<b, '>':(a,b)=>a>b,
  '<=':(a,b)=>a<=b, '>=':(a,b)=>a>=b, '&':(a,b)=>String(a)+String(b),
  '+':(a,b)=>a+b, '-':(a,b)=>a-b, '*':(a,b)=>a*b, '/':(a,b)=>a/b, '^':(a,b)=>a**b
}
class CellError extends Error {}
const fail = message => { throw new CellError(message) }
const slice = (s,n,l) => n<1 || l<0 ? fail('Invalid MID') : s.slice(n-1,n-1+l)
const builtin = {
  INT:Math.floor, MOD:(a,b)=>a-b*Math.floor(a/b),
  AND:(...xs)=>xs.every(Boolean), OR:(...xs)=>xs.some(Boolean), NOT:a=>!a,
  LEFT:(s,n)=>s.slice(0,n), RIGHT:(s,n)=>s.slice(-n), MID:slice,
  REPLACE:(s,n,l,t)=>s.slice(0,n-1)+t+s.slice(n-1+l),
  CHAR:n=>n>=1 && n<=255 ? String.fromCharCode(n) : fail('Invalid CHAR'),
  FIND:(t,s)=>s.includes(t) ? s.indexOf(t)+1 : fail('No match'),
  DEC2HEX:(x,n)=>{
    const s = x.toString(16).toUpperCase()
    if (!Number.isInteger(x) || x<0 || s.length>n || n>10) fail('Invalid DEC2HEX '+x)
    return s.padStart(n,'0')
  },
  HEX2DEC:s=>{
    if (!/^[0-9A-F]{1,8}$/.test(s)) fail('Invalid HEX2DEC '+s)
    return Number.parseInt(s,16)
  },
  BITAND:(a,b)=>(a&b)>>>0, BITOR:(a,b)=>(a|b)>>>0, BITXOR:(a,b)=>(a^b)>>>0,
  MATCH:(x,list,exact)=>exact===0 && list.includes(x) ? list.indexOf(x)+1 : fail('Unknown PC '+x.toString(16)),
  INDEX:(list,n)=>list[n-1] ?? fail('Bad page'),
  SEQUENCE:n=>Array.from({length:n},(_,i)=>i+1),
  REDUCE:(v,xs,fn)=>xs.reduce((x,y)=>fn(x,y),v),
  NA:()=>fail('#N/A')
}

// A small precedence parser. Compile to closures so IF and CHOOSE evaluate
// only the selected arm. Eager evaluation would execute every guest branch.
function parse(source,globals) {
  const tokens = source.match(/"[^"]*"|\d+|[a-zA-Z_][\w.!$:]*|<>|>=|<=|./g)
  let pos = 0
  const take = () => tokens[pos++]
  function atom() {
    const t = take()
    if (t==='(') {
      const e = expr()
      assert.equal(take(),')')
      return e
    }
    if (t==='-') {
      const e = atom()
      return ctx=>-e(ctx)
    }
    if (t.startsWith('"')) return ()=>t.slice(1,-1)
    if (/^\d/.test(t)) return ()=>Number(t)
    if (tokens[pos]!=='(') {
      if (t.startsWith('_xlpm.')) return ctx=>ctx[t] ?? fail('Unbound '+t)
      if (!(t in globals)) throw Error('Unknown range '+t)
      return ()=>globals[t]
    }
    take()
    const args=[], names=[], name=t.replace(/^_xlfn\./,'')
    if (tokens[pos]!==')') for (;;) {
      if ((name==='LAMBDA' || name==='LET') && tokens[pos+1]===',' && tokens[pos].startsWith('_xlpm.')) {
        names.push(take())
        take()
        if (name==='LAMBDA') continue
      }
      args.push(expr())
      if (tokens[pos]!==',') break
      take()
    }
    assert.equal(take(),')',t)
    if (name==='LET' || name==='LAMBDA') {
      const body = args.pop()
      assert.equal(new Set(names).size,names.length)
      if (name==='LET') {
        assert.equal(names.length,args.length)
        return ctx=>{
          const local={...ctx}
          for (let i=0; i<names.length; i++) local[names[i]]=args[i](local)
          return body(local)
        }
      }
      return ctx=>(...params)=>{
        assert.equal(names.length,params.length)
        const local={...ctx}
        for (let i=0; i<names.length; i++) local[names[i]]=params[i]
        return body(local)
      }
    }
    if (name==='IF') return ctx=>args[0](ctx)?args[1](ctx):args[2](ctx)
    if (name==='CHOOSE') {
      assert.equal(take(),'(')
      const state = expr()
      assert.equal(take(),')')
      return ctx=>args[args[0](ctx)](ctx)(state(ctx))
    }
    if (name==='IFERROR') return ctx=>{
      try { return args[0](ctx) } catch(e) { if (e instanceof CellError) return args[1](ctx); throw e }
    }
    if (!builtin[name] && !(name in globals)) throw Error('Unknown formula function '+name)
    return ctx=>(builtin[name] || globals[name])(...args.map(a=>a(ctx)))
  }
  function expr(min=1) {
    let left=atom()
    while (precedence[tokens[pos]]>=min) {
      const op=take(), a=left, b=expr(precedence[op]+1)
      left=ctx=>operations[op](a(ctx),b(ctx))
    }
    return left
  }
  const root=expr()
  assert.equal(pos,tokens.length,'Trailing tokens in '+source)
  return root(Object.create(null))
}

export function evaluate({names,blocks,pages,pageCount,select,lookup},fill=true) {
  const env = {
    'Timing!$B$24':fill ? "ON" : "OFF",
    ['Blocks!$A$2:$A$'+(blocks.length+1)]:blocks.map(b=>b.pc),
    ['Pages!$B$2:$B$'+(pageCount+1)]:Array.from({length:pageCount},(_,i)=>pages[i] ?? '0'.repeat(8192))
  }
  for (const name of Object.keys(names)) env[name]=null
  for (const [name,source] of Object.entries(names)) {
    try { env[name]=parse(source,env) }
    catch(e) { throw Error('Invalid formula '+name+': '+source,{cause:e}) }
  }
  // Exercise the same two cell formulas written to columns F and B.
  const match = parse('LAMBDA(_xlpm._pc,'+lookup.replaceAll('_pc','_xlpm._pc')+')',env)
  const choose = parse('LAMBDA(_xlpm._state,_xlpm._index,'+select
    .replaceAll('_state','_xlpm._state').replaceAll('_index','_xlpm._index')+')',env)
  env.rv_next = state => choose(state,match(state.slice(0,8)))
  return env
}
