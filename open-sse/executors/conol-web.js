// Ported from OmniRoute open-sse/executors/conol-web (MIT), staged in #2163.
// The accepted-work terminal handling below is local to DurinDoor (#2034).
import { WebSessionExecutor } from "./webSessionBase.js";
import { cancelDiscardedResponse } from "./sendRequest.js";
import { isQuotaDispatchUnavailable } from "../services/quota/dispatch.js";
import { errorResponse } from "../utils/error.js";
import { readBodyWithTimeout } from "../utils/bodyTimeout.js";
import { isRecord } from "../../src/shared/utils/typeChecks.js";
import { MAX_PROVIDER_BODY_BYTES, PROVIDER_BODY_TIMEOUT_MS } from "../config/runtimeConfig.js";
const ROOT="https://conol.ai", COOKIE="__Secure-better-auth.session_token";
// Connection failures that prove the message submission never reached Conol.
const UNSENT=new Set(["ECONNREFUSED","ENOTFOUND","EAI_AGAIN","ENETUNREACH","EHOSTUNREACH","UND_ERR_CONNECT_TIMEOUT","ERR_PROXY_CONNECTION_FAILED"]);
function provenUnsent(error){for(let cause=error,depth=0;cause&&depth<4;cause=cause.cause,depth++)if(UNSENT.has(cause.code))return true;return false;}
function response(text,model,streaming){const id=`chatcmpl-${crypto.randomUUID()}`,created=Math.floor(Date.now()/1000); if(!streaming)return new Response(JSON.stringify({id,object:"chat.completion",created,model,choices:[{index:0,message:{role:"assistant",content:text},finish_reason:"stop"}],usage:{prompt_tokens:1,completion_tokens:Math.max(1,Math.ceil(text.length/4)),total_tokens:Math.max(2,Math.ceil(text.length/4)+1)}}),{headers:{"content-type":"application/json"}});const e=new TextEncoder();return new Response(new ReadableStream({start(c){for(const delta of [{role:"assistant"},{content:text},{}])c.enqueue(e.encode(`data: ${JSON.stringify({id,object:"chat.completion.chunk",created,model,choices:[{index:0,delta,finish_reason:delta.content?null:"stop"}]})}\n\n`));c.enqueue(e.encode("data: [DONE]\n\n"));c.close();}}),{headers:{"content-type":"text/event-stream"}});}
/**
 * Read the event stream up to its end marker, bounded by the provider body
 * deadline and size limit; stopping early cancels the body. Every data line must
 * be a JSON event: broken, HTML or error frames make the turn unusable. The turn
 * is complete at an explicit done marker or at a final `assistant` event; text
 * deltas alone before EOF are a truncated turn, never a success.
 */
async function collectEvents(executor,response,signal){
 const deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(new DOMException("Conol body deadline","TimeoutError")),PROVIDER_BODY_TIMEOUT_MS);
 const merged=signal?AbortSignal.any([signal,deadline.signal]):deadline.signal;
 let raw="",bytes=0,done=false,final=false;
 try{
  if(!response.body){const text=await readBodyWithTimeout(response,{signal,maxBytes:MAX_PROVIDER_BODY_BYTES,timeoutMs:PROVIDER_BODY_TIMEOUT_MS});return {raw:text,...scan(text)};}
  for await(const line of executor.readLines(response.body,{signal:merged})){
   bytes+=line.length+1;if(bytes>MAX_PROVIDER_BODY_BYTES)return {raw,invalid:true};
   raw+=`${line}\n`;const event=scanLine(line);if(event.invalid)return {raw,invalid:true};if(event.final)final=true;if(event.done){done=true;break;}
  }
 }catch(error){if(signal?.aborted)throw error;return {raw,invalid:true,timedOut:deadline.signal.aborted};}
 finally{clearTimeout(timer);}
 return {raw,complete:done||final};
}
function scanLine(line){const trimmed=line.trim();if(!trimmed||trimmed.startsWith(":")||/^(event|id|retry):/.test(trimmed))return {};const data=trimmed.replace(/^data:\s*/,"");if(!data)return {};if(data==="[DONE]")return {done:true};let event;try{event=JSON.parse(data);}catch{return {invalid:true};}if(!isRecord(event)||event.type==="error"||event.error)return {invalid:true};if(event.type==="done")return {done:true};return {final:event.type==="assistant"&&Boolean(String(event.text||event.content||""))};}
function scan(text){let done=false,final=false;for(const line of text.split(/\r?\n/)){const event=scanLine(line);if(event.invalid)return {invalid:true};if(event.final)final=true;if(event.done){done=true;break;}}return {complete:done||final};}
function assistantText(raw){let final="",streamed="";for(const line of raw.replace(/\r\n/g,"\n").split("\n")){let data=line.trim().replace(/^data:\s*/,"");if(!data||data==="[DONE]"||data.startsWith("event:"))continue;try{const event=JSON.parse(data);if(event.type==="stream_event")streamed+=String(event.delta?.text||event.delta||event.text||"");const stages=Array.isArray(event.stages)?event.stages:[];for(const stage of stages){for(const log of Array.isArray(stage.logs)?stage.logs:[]){if(log.role!=="assistant")continue;const content=(Array.isArray(log.content)?log.content:[]).filter((part)=>part.type==="text").map((part)=>part.text||"").join("");if(content)final=content;}}if(event.type==="assistant"){const t=String(event.text||event.content||"");if(t)final=t;}}catch{}}return final||streamed;}
export class ConolWebExecutor extends WebSessionExecutor {
 constructor(){super("conol-web",{id:"conol-web",baseUrl:`${ROOT}/api/sessions`});}
 async runSession(input,{send,sendBillable}){
  // Only the message submission is quota-bearing; session setup and the stream read are not.
  const body=input.body||{},msgs=Array.isArray(body.messages)?body.messages:[],user=[...msgs].reverse().find(m=>m.role==="user"),prompt=Array.isArray(user?.content)?user.content.map(x=>x.text||"").join("\n"):String(user?.content??""),c=this.sessionCookie(input.credentials,COOKIE),base={Cookie:c,Origin:ROOT,Referer:`${ROOT}/`,"User-Agent":"Mozilla/5.0"},modelRaw=String(input.model||body.model||"claude-sonnet-5").replace(/^(conol-web\/|conol\/|cnl\/)/,""),m=modelRaw.match(/-(xhigh|high|medium|low|minimal)$/),model=m?modelRaw.slice(0,-m[0].length):modelRaw,effort=m?.[1]||"xhigh";const err=(s,msg,url=`${ROOT}/api/sessions`)=>({response:this.errorReply(s,msg),url,headers:{},transformedBody:{model}});if(!prompt)return err(400,"No user message found");if(!c)return err(401,"Missing Conol session cookie");
  // After Conol answers the submission, the work may be accepted: the request-scoped
  // terminal stops account, model and combo replay as well as outer retries.
  const scoped=(result)=>({...result,claudeRequestScoped:true});
  const unknown=(url,status=502,message="Conol did not confirm the request outcome; check the conversation before retrying")=>scoped({...err(status,message,url),response:errorResponse(status,message,{type:"upstream_error",code:"upstream_outcome_unknown"})});
  let submitted=false;
  try{const created=await send(`${ROOT}/api/sessions`,{method:"POST",headers:{...base,"content-type":"application/json"},body:JSON.stringify({source:{type:"home"},messages:[],timezone:body.timezone||"UTC"})});if(!created.ok)cancelDiscardedResponse(created);if (created.status >= 300 && created.status < 400)return err(401,"Conol session expired or is invalid");if(!created.ok)return err(created.status,created.status===401||created.status===403?"Conol session expired or is invalid":`Conol session creation failed (HTTP ${created.status})`);let session;try{session=JSON.parse(await readBodyWithTimeout(created,{signal:input.signal,maxBytes:MAX_PROVIDER_BODY_BYTES,timeoutMs:PROVIDER_BODY_TIMEOUT_MS}));}catch(e){if(input.signal?.aborted)throw e;return err(502,"Conol returned an invalid session identifier");}const sid=session?.sessionId;if(!/^[\w-]+$/.test(sid||""))return err(502,"Conol returned an invalid session identifier");
   for(const patch of [{modelPreset:"pro",hasImageHistory:false},{agentModel:model,agentEffort:null},{agentEffort:effort}]){const r=await send(`${ROOT}/api/sessions/${encodeURIComponent(sid)}/model`,{method:"POST",headers:{...base,"content-type":"application/json","x-session-id":sid},body:JSON.stringify(patch)});cancelDiscardedResponse(r);if (r.status >= 300 && r.status < 400)return err(401,"Conol session expired or is invalid");if(!r.ok)return err(r.status,`Conol model configuration failed (HTTP ${r.status})`);}
   const url=`${ROOT}/api/sessions/${sid}/messages`;let post;submitted=true;
   try{post=await sendBillable(url,{method:"POST",headers:{...base,"content-type":"application/json","x-session-id":sid},body:JSON.stringify({messages:[{type:"text",content:prompt}],timezone:body.timezone||"UTC"})});}
   catch(e){if(input.signal?.aborted||isQuotaDispatchUnavailable(e)||provenUnsent(e))throw e;return unknown(url);}
   cancelDiscardedResponse(post);
   // An explicit login redirect, session or rate refusal rejected the message before work began.
   if (post.status >= 300 && post.status < 400)return err(401,"Conol session expired or is invalid");if(post.status>=500)return unknown(url);if(!post.ok)return err(post.status,post.status===401||post.status===403?"Conol session expired or is invalid":`Conol message submission failed (HTTP ${post.status})`,url);
   const get=await send(`${url}?logDeltas=1`,{headers:{...base,Accept:"text/event-stream, application/x-ndjson","x-session-id":sid}});if(!get.ok||/text\/html/i.test(get.headers.get("content-type")||""))cancelDiscardedResponse(get);if (get.status >= 300 && get.status < 400)return scoped(err(401,"Conol session expired or is invalid",url));if(!get.ok)return unknown(url);if(/text\/html/i.test(get.headers.get("content-type")||""))return unknown(url);
   const events=await collectEvents(this,get,input.signal);if(events.timedOut)return unknown(url,504,"Conol response timed out; check the conversation before retrying");if(events.invalid||!events.complete)return unknown(url);const text=assistantText(events.raw);
   if(!text)return unknown(url);return {response:response(text,model,input.stream),url,headers:{cookie:"***"},transformedBody:{model,effort,sessionId:sid}};
  }catch(e){if(isQuotaDispatchUnavailable(e)||(submitted&&input.signal?.aborted))throw e;if(submitted&&!provenUnsent(e))return unknown(`${ROOT}/api/sessions`);return err(e?.name==="TimeoutError"?504:502,e?.name==="TimeoutError"?"Conol request timed out":"Conol request failed");}}
}
