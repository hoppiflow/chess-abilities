'use strict'
const http=require('node:http'), {randomBytes}=require('node:crypto')
const html=require('node:fs').readFileSync(__dirname+'/chess.html','utf8')
// Load only the shared engine from the bundled, local game file.
const src=html.split('<script>')[1]
const {initial,deck,draw,moves,advance,options,checked,notation,position,plan}=new Function(
 src.slice(0,src.indexOf('function playCard'))+
 src.slice(src.indexOf('function positionKey'),src.indexOf('function commit'))+
 'return {initial,deck,draw,moves,advance,options,checked,notation,plan,position:(s,m)=>{S=s;legal=m;return positionKey()}}')()
const rooms=new Map(),rates=new Map(),id=n=>randomBytes(n).toString('hex').toUpperCase()
const label=c=>c==='w'?'Белые':'Чёрные'
setInterval(()=>{
 rates.clear()
 for(const [code,r] of rooms)if(Date.now()-r.time>7200000)rooms.delete(code)
},60000).unref()
function request(q,ip){
 const count=(rates.get(ip)||0)+1;rates.set(ip,count)
 if(count>400)return {error:'Слишком много запросов. Подождите минуту.'}
 let {op,code,token}=q
 if(op==='create'){
 if(rooms.size>=1000||count>150)return {error:'Сервер занят'}
 do{code=id(4)}while(rooms.has(code))
 const s=initial()
 for(const c of ['w','b']){s.h[c]=[deck[4],deck[51]];draw(s,c);draw(s,c)}
 token=id(24)
 rooms.set(code,{s,w:token,v:1,log:[],rep:{[position(s,moves(s))]:1},seen:{},time:Date.now()})
 }
 const r=rooms.get(code)
 if(!r)return {error:'Комната не найдена или истекла'}
 if(op==='join'&&!r.b&&token!==r.w){token=r.b=id(24);r.v++}
 const c=token===r.w?'w':token&&token===r.b?'b':null
 if(!c)return {error:'Места заняты или неверный ключ входа'}
 const o=c==='w'?'b':'w'
 r.seen[c]=r.time=Date.now()
 const online=r.time-r.seen[o]<15000
 if(op==='poll'&&q.v===r.v)return {v:r.v,online}
 let s=r.s
 if(['move','card','giveup'].includes(op)){
 if(q.v!==r.v||r.end||!r.b)return {error:'Позиция уже изменилась'}
 if(op==='giveup')r.end=label(c)+' сдались. '+label(o)+' победили!'
 else if(s.c!==c)return {error:'Сейчас ход соперника'}
 else if(op==='card'){
 const x=deck[q.card]
 if(!x||!s.h[c].includes(x))return {error:'Карта недоступна'}
 const a=options(s,x).find(a=>JSON.stringify(a.path)===JSON.stringify(q.path))
 if(!a)return {error:'Нет допустимой цели. Выберите другую карту.'}
 r.s=s=a.t
 r.log.push(label(c)+' · '+x.icon+' '+x.name+' −'+x.cost+'⚡ '+a.path.map(i=>'abcdefgh'[i%8]+(8-(i>>3))).join(' → '))
 r.fx={path:a.path.length?a.path:[s.b.indexOf(c+'K')],icon:x.icon}
 }else{
 const m=moves(s).find(m=>m.i===q.i&&m.j===q.j&&m.prom===q.prom)
 if(!m)return {error:'Недопустимый ход'}
 r.s=s=advance(s,m)
 const check=checked(s,s.c),legal=moves(s),key=position(s,legal)
 r.rep[key]=(r.rep[key]||0)+1
 r.log.push(label(c)+' · '+notation(m)+(check?' · Шах!':'')+(s.event?' · '+s.event:''))
 r.fx={path:[m.j],icon:m.cap?'✦':'•'}
 if(!legal.length)r.end=check?'Мат! '+label(c)+' победили':'Пат · ничья'
 else if(s.b.every(p=>!p||p[1]==='K')||s.quiet>=100||r.rep[key]>=3)r.end='Ничья'
 }
 r.v++
 }
 const h={}
 for(const side of ['w','b'])h[side]=s.h[side].map(x=>side===c||s[c+'eye']>s.n?deck.indexOf(x):-1)
 return {code,token,c,v:r.v,online,ready:!!r.b,s:{...s,h},log:r.log.slice(-200),end:r.end,fx:r.fx,
 hint:s.c===c&&s[c+'help']>s.n&&!r.end?plan(s,false)?.m:null}
}
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('Referrer-Policy','no-referrer')
 if(req.method==='GET'&&['/','/chess.html'].includes(req.url.split('?')[0])){
 res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
 if(req.url==='/health')return res.end('ok')
 if(req.url!=='/api'||req.method!=='POST'||req.headers['content-type']!=='application/json'){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type','application/json; charset=utf-8')
 try{
 let body=''
 for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error('size')}
 const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').at(-1).trim()
 res.end(JSON.stringify(request(JSON.parse(body),ip)))
 }catch{res.end(JSON.stringify({error:'Некорректный запрос'}))}
}).listen(process.env.PORT||3097,'0.0.0.0')
