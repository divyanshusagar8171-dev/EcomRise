// EcomRise V3: private local AI history. Node.js 22+.
// node digital-kam/ai-history.mjs --self-test
// node digital-kam/ai-history.mjs "question" [--review] [--save-content]
// node digital-kam/ai-history.mjs --history
// Metadata saved by default when using this wrapper; --save-content opts into question and response.
// Never enter secrets or customer personal data. Logs are NOT independently verified or tamper-proof.
// Local folder outside repository: ~/.ecomrise/history.jsonl. No cloud syncing.
import {ask,selfTest} from './ai-core.mjs';
import {mkdir,appendFile,readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
function makeRecord(input,result,opts={}){
 const type=opts.type||'ai_response';
 const r={schema:1,id:opts.id,at:opts.at,type,source:'local-cli',verifiedExternally:false,status:result.status,providers:Array.isArray(result.providers)?result.providers.map(p=>({provider:p.provider,model:p.model})):[],task:result.task||null,review:result.review||null,liveSearch:result.liveSearch===true,actionsExecuted:result.actionsExecuted||0};
 if(opts.includeContent===true){r.question=String(input.question||'').slice(0,12000);r.answer=String(result.answer||'').slice(0,30000)}
 return r;
}
function auditTest(){
 const r=makeRecord({question:'private question',key:'secret'},{status:'ok',answer:'test answer',providers:[{provider:'openai',model:'test',key:'secret'}]},{id:'1',at:'test'});
 if('question' in r||'answer' in r||JSON.stringify(r).includes('secret'))throw Error('metadata privacy');
 const c=makeRecord({question:'q'},{status:'ok',answer:'a'},{includeContent:true,id:'2',at:'test'});
 if(c.question!=='q'||c.answer!=='a'||c.verifiedExternally!==false)throw Error('content opt-in');
 const f=makeRecord({}, {status:'failed'},{id:'3',at:'test'});
 if(f.status!=='failed'||f.actionsExecuted!==0)throw Error('failure record');
 return '3 audit record checks passed';
}
const dir=join(homedir(),'.ecomrise'),file=join(dir,'history.jsonl');
async function save(record){await mkdir(dir,{recursive:true,mode:0o700});await appendFile(file,JSON.stringify(record)+'\n',{encoding:'utf8',mode:0o600});}
async function record(input,result,options={}){await save(makeRecord(input,result,{...options,id:randomUUID(),at:new Date().toISOString()}))}
async function main(){
 const args=process.argv.slice(2);
 if(args.includes('--history')){try{console.log(await readFile(file,'utf8'))}catch(e){if(e.code==='ENOENT')console.log('No local history yet');else throw e}return}
 if(args.includes('--self-test')){let outcome;try{outcome=(await selfTest())+'; '+auditTest();console.log(outcome);await record({}, {status:'passed'}, {type:'test_result'}); // scope is mocked, not live
 }catch(e){await record({}, {status:'failed'}, {type:'test_result'});throw e}return}
 const input={question:args.filter(x=>!['--review','--save-content'].includes(x)).join(' '),review:args.includes('--review')};
 const opts={includeContent:args.includes('--save-content')};
 // Fail before external calls if local logging is unavailable.
 await record(input,{status:'requested'},{...opts,type:'ai_request'});
 let result;
 try{result=await ask(input,process.env,({url,headers,body})=>fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(45000),redirect:'error'}))}
 catch(e){await record(input,{status:'failed'},{type:'ai_response'});throw e}
 console.log(JSON.stringify(result,null,2));
 try{await record(input,result,opts)}catch(e){console.error('Response produced but history save failed. Do not treat it as recorded.');process.exitCode=1}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
