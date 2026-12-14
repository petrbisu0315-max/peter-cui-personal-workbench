import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { onRequest } from '../functions/api/guestbook.js'

const db = new DatabaseSync(':memory:')
db.exec(readFileSync(new URL('./guestbook.sql',import.meta.url),'utf8'))
const env = {
  TURNSTILE_SECRET: 'local-test',
  GUESTBOOK:{prepare(sql){
    const statement=db.prepare(sql)
    return {bind(...args){return {
      run:()=>({meta:statement.run(...args)}),
      first:()=>statement.get(...args),
      all:()=>({results:statement.all(...args)})
    }}}
  }},
}
const origin='https://peter-cui-workbench.pages.dev'
let tasks=[]
let calls=0
globalThis.fetch=async (url,options)=>{
  if (url.includes('siteverify')) return Response.json({success:options.body.get('response')==='test',hostname:new URL(origin).hostname,action:'guestbook'})
  calls++
  assert.equal(options.redirect,'manual')
  assert.equal(options.body.get('email'),'test@example.com')
  return new Response(null,{status:503})
}
async function post(data){
  const body=JSON.stringify(data)
  const request=new Request(origin+'/api/guestbook',{method:'POST',body,headers:{origin,'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))}})
  const result=await onRequest({request,env,waitUntil:task=>tasks.push(task)})
  await Promise.all(tasks)
  return result.status
}
const note={email:'test@example.com',id:crypto.randomUUID(),message:'测试',token:'test',drawing:null}
assert.equal(await post({...note,token:'bad'}),403)
assert.equal(await post({...note,drawing:'not a png'}),400)
assert.equal(await post({...note,message:''}),400)
assert.equal(await post(note),201)
assert.equal(await post(note),200)
assert.equal(calls,1)
assert.equal(db.prepare('SELECT notification FROM notes').get().notification,'provider_http_503')
for(let i=0;i<7;i++) assert.equal(await post({...note,id:crypto.randomUUID()}),201)
assert.equal(await post({...note,id:crypto.randomUUID()}),429)
assert.equal((await onRequest({request:new Request(origin+'/api/guestbook?inbox'),env})).status,401)
console.log('Guestbook verification, persistence, retries, throttling and privacy passed')
