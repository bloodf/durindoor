#!/usr/bin/env node
/*
MIT License

Copyright (c) 2026 diegosouzapw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/**
 * Standalone Entra commercial-cloud PKCE helper (Node 20+, POSIX only).
 * --config is an operator JSON file; no discovery or endpoint overrides exist.
 * Default config-only login cannot support a later token invocation. Explicit
 * credentialStorage:"opaque-refresh-file" opts into a plaintext opaque secret
 * protected by private POSIX storage, never an access/ID JWT cache. Windows ACL
 * support is absent and fails closed. Logout is local, not remote revocation.
 * Usage: node durindoor-sso.mjs <login|token|install|logout> --config /absolute/config.json
 * Config: {baseUrl,tenantId,clientId,audience,requiredScope,scope,credentialStorage?}.
 * scope is one fully qualified delegated scope (api://resource/access_as_user);
 * audience is the expected JWT aud; requiredScope is the JWT scp word.
 * Only token writes a JWT to stdout. Invalid/unavailable grants require login;
 * no automatic login or refresh retries occur. Crashed processes may leave an
 * exclusive lock: an operator must confirm the process is dead and remove that
 * private lock before logging in again. Locks are never automatically stolen.
 * No live interoperability claim: tests use inert synthetic dependencies.
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const fail = () => { throw new Error('SSO operation failed; run login explicitly with the operator config.'); };
const hash = x => createHash('sha256').update(x).digest('hex');
// These boundary decoders establish the complete contract before callers use
// values from operator JSON, grant JSON or token-response JSON. assert.match
// rejects non-string inputs without coercing them into accepted credentials.
function parseText(value, pattern, maxBytes) {
  try {
    assert.match(value, pattern);
    // JavaScript's $ anchor can stop before a final newline; require all bytes.
    assert.equal(value.match(pattern)[0], value);
    assert.ok(value.length > 0 && Buffer.byteLength(value) <= maxBytes);
    return value;
  } catch { fail(); }
}
function parseRecord(value) {
  try { assert.equal(Object.getPrototypeOf(value), Object.prototype); return value; }
  catch { fail(); }
}
function parseRefreshToken(value) {
  const secret = parseText(value, /^[\x21-\x7e]+$/, 16384);
  if (/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*){2,4}$/.test(secret)) fail();
  return secret;
}
export function validate(config) {
  parseRecord(config);
  if (Object.keys(config).some(k => !['baseUrl','tenantId','clientId','audience','requiredScope','scope','credentialStorage'].includes(k))) fail();
  const c = { ...config };
  const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const k of ['tenantId','clientId']) { c[k] = parseText(c[k], guid, 36).toLowerCase(); }
  for (const k of ['audience','requiredScope','scope','baseUrl']) c[k] = parseText(c[k], /^[^\s\p{Cc}]+$/u, 2048);
  if (!/^[A-Za-z0-9_.-]+$/.test(c.requiredScope)) fail();
  let scope, base;
  try { scope = new URL(c.scope); base = new URL(c.baseUrl); } catch { fail(); }
  if (!['api:','https:'].includes(scope.protocol) || !scope.host || scope.username || scope.password || scope.search || scope.hash || scope.pathname !== `/${c.requiredScope}`) fail();
  if (base.username || base.password || base.search || base.hash || !(base.protocol === 'https:' || (base.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(base.hostname)))) fail();
  if (c.credentialStorage !== undefined && c.credentialStorage !== 'opaque-refresh-file') fail();
  c.scope = scope.href;
  c.baseUrl = base.href.replace(/\/$/, '');
  c.issuer = `https://login.microsoftonline.com/${c.tenantId}/v2.0`;
  c.endpoint = `https://login.microsoftonline.com/${c.tenantId}/oauth2/v2.0`;
  c.scopes = [...new Set([c.scope, ...(c.credentialStorage ? ['offline_access'] : [])])].sort().join(' ');
  return c;
}
const binding = c => ({ version: 1, tenantId:c.tenantId, issuer:c.issuer, clientId:c.clientId, audience:c.audience, scopes:c.scopes, baseUrl:c.baseUrl });
function context(config, deps) {
  const c = validate(config);
  const d = { fs, platform:process.platform, uid:process.getuid?.(), root:path.join(os.homedir(),'.durindoor-sso'), fetch:globalThis.fetch, randomBytes, createServer, spawn, now:Date.now, ...deps };
  if (!['linux','darwin'].includes(d.platform) || !Number.isInteger(d.uid)) fail();
  return { c,d, key:hash(JSON.stringify(binding(c))) };
}
function stat(d, p, directory = false, privateMode = true) {
  const s = d.fs.lstatSync(p);
  if (s.isSymbolicLink() || (directory ? !s.isDirectory() : !s.isFile()) || (!directory && s.nlink !== 1) || (privateMode && (s.uid !== d.uid || (s.mode & 0o777) !== (directory ? 0o700 : 0o600)))) fail();
  return s;
}
function parents(d, dir) {
  const parts = path.resolve(dir).split(path.sep); let p = path.parse(dir).root;
  for (const part of parts.filter(Boolean)) {
    p = path.join(p,part);
    const s = stat(d,p,true,false);
    // Root-owned sticky /tmp is safe; other writable ancestors are not.
    if ((s.mode & 0o022) && !(s.uid === 0 && (s.mode & 0o1000))) fail();
    if (s.uid !== 0 && s.uid !== d.uid) fail();
  }
}
function directory(d, dir) {
  parents(d,path.dirname(dir));
  try { d.fs.mkdirSync(dir,{ mode:0o700 }); } catch(e) { if(e.code !== 'EEXIST') throw e; }
  stat(d,dir,true);
}
function read(d,p) {
  let fd;
  try {
    stat(d,p); fd=d.fs.openSync(p,d.fs.constants.O_RDONLY | d.fs.constants.O_NOFOLLOW);
    const s=d.fs.fstatSync(fd); if(s.uid!==d.uid || s.nlink!==1 || !s.isFile() || (s.mode&0o777)!==0o600 || s.size>32768) fail();
    const buf=Buffer.alloc(32769); const n=d.fs.readSync(fd,buf,0,buf.length,0); if(n>32768) fail();
    return JSON.parse(buf.subarray(0,n).toString('utf8'));
  } catch(e) { if(e.code==='ENOENT') return null; fail(); } finally { if(fd!==undefined)d.fs.closeSync(fd); }
}
function syncDir(d,dir) { const fd=d.fs.openSync(dir,d.fs.constants.O_RDONLY | d.fs.constants.O_NOFOLLOW); try { d.fs.fsyncSync(fd); } finally { d.fs.closeSync(fd); } }
function write(d,p,value) {
  const body=JSON.stringify(value); if(Buffer.byteLength(body)>32768) fail();
  try { stat(d,p); } catch(e) { if(e.code!=='ENOENT')throw e; }
  const temp=`${p}.${d.randomBytes(16).toString('hex')}.tmp`; let fd;
  try {
    fd=d.fs.openSync(temp,d.fs.constants.O_WRONLY|d.fs.constants.O_CREAT|d.fs.constants.O_EXCL|d.fs.constants.O_NOFOLLOW,0o600);
    d.fs.writeFileSync(fd,body); d.fs.fsyncSync(fd); d.fs.closeSync(fd); fd=undefined;
    d.fs.renameSync(temp,p); syncDir(d,path.dirname(p));
  } finally { if(fd!==undefined)d.fs.closeSync(fd); try { d.fs.unlinkSync(temp); } catch(e) { if(e.code!=='ENOENT')throw e; } }
}
async function locked(ctx,fn) {
  const {d,key}=ctx; directory(d,d.root); const lock=path.join(d.root,`${key}.lock`); let fd;
  try { fd=d.fs.openSync(lock,d.fs.constants.O_WRONLY|d.fs.constants.O_CREAT|d.fs.constants.O_EXCL|d.fs.constants.O_NOFOLLOW,0o600); }
  catch { fail(); }
  try { return await fn(path.join(d.root,`${key}.json`)); }
  finally { d.fs.closeSync(fd); d.fs.unlinkSync(lock); syncDir(d,d.root); }
}
function bound(c,r) { parseRecord(r); if(JSON.stringify(r.binding)!==JSON.stringify(binding(c)))fail(); }
async function exchange(c,d,body) {
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),20000);
  const abort=()=>controller.abort(); d.signal?.addEventListener('abort',abort,{once:true});
  try {
    if(d.signal?.aborted)fail();
    const r=await d.fetch(`${c.endpoint}/token`,{method:'POST',redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.clientId,...body})});
    if(!r.ok || r.redirected || !r.body)fail();
    const reader=r.body.getReader(); let chunks=[],size=0;
    try { while(true) { const {done,value}=await reader.read(); if(done)break; size+=value.length; if(size>65536) { await reader.cancel(); fail(); } chunks.push(Buffer.from(value)); } } finally { reader.releaseLock(); }
    const data=parseRecord(JSON.parse(Buffer.concat(chunks).toString()));
    data.access_token=parseText(data.access_token,/^[\w-]+\.[\w-]+\.[\w-]+$/,32768);
    data.token_type=parseText(data.token_type,/^bearer$/i,6);
    if(!Number.isFinite(data.expires_in) || data.expires_in<=60)fail();
    const claims=parseRecord(JSON.parse(Buffer.from(data.access_token.split('.')[1],'base64url').toString()));
    claims.scp=parseText(claims.scp,/^[A-Za-z0-9_.-]+(?: [A-Za-z0-9_.-]+)*$/,32768);
    const now=d.now()/1000;
    // Claims are sanity checks, not local signature verification; the gateway verifies JWTs.
    if(claims.iss!==c.issuer || claims.aud!==c.audience || !Number.isFinite(claims.exp) || claims.exp<=now+60 || (claims.nbf!==undefined && (!Number.isFinite(claims.nbf)||claims.nbf>now)) || !claims.scp.split(' ').includes(c.requiredScope))fail();
    if(c.credentialStorage)data.refresh_token=parseRefreshToken(data.refresh_token);
    return data;
  } catch { fail(); } finally { clearTimeout(timer); d.signal?.removeEventListener('abort',abort); }
}
export function callbackCode(req, host, state) {
  try {
    if(req.method!=='GET' || req.headers.host!==host || !req.url.startsWith('/callback?'))fail();
    const u=new URL(req.url,`http://${host}`);
    if(u.hash || u.pathname!=='/callback' || [...u.searchParams.keys()].some(k=>!['code','state'].includes(k)) || u.searchParams.getAll('state').length!==1 || u.searchParams.getAll('code').length!==1 || u.searchParams.get('state')!==state)fail();
    const code=u.searchParams.get('code'); if(!code || code.length>4096 || /[\x00-\x20\x7f]/.test(code))fail(); return code;
  } catch { fail(); }
}
async function authorize(c,d,state,challenge) {
  let server,timer,abort;
  try {
    return await new Promise((resolve,reject)=>{
      let used=false;
      const finish=(error,value)=>{ if(used)return; used=true; error?reject(error):resolve(value); };
      server=d.createServer((req,res)=>{
        try { if(used)fail(); const code=callbackCode(req,`127.0.0.1:${server.address().port}`,state); res.writeHead(200).end('Return to your terminal.'); finish(null,{code,redirect_uri:`http://127.0.0.1:${server.address().port}/callback`}); }
        catch { res.writeHead(400).end('Invalid callback'); }
      });
      server.on('error',()=>finish(new Error('callback failed')));
      abort=()=>finish(new Error('cancelled')); d.signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(abort,120000); if(d.signal?.aborted) { abort(); return; }
      server.listen(0,'127.0.0.1',()=>{
        const redirect_uri=`http://127.0.0.1:${server.address().port}/callback`;
        const url=new URL(`${c.endpoint}/authorize`); url.search=new URLSearchParams({client_id:c.clientId,response_type:'code',redirect_uri,scope:c.scopes,state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
        try { const child=d.spawn(d.platform==='darwin'?'open':'xdg-open',[url.href],{shell:false,stdio:'ignore'}); child.on('error',abort); } catch { abort(); }
      });
    });
  } finally { clearTimeout(timer); d.signal?.removeEventListener('abort',abort); server?.close(); }
}
export async function login(config,deps={}) {
  const ctx=context(config,deps),{c,d}=ctx;
  return locked(ctx,async p=>{
    const verifier=d.randomBytes(32).toString('base64url'), state=d.randomBytes(32).toString('base64url');
    const challenge=createHash('sha256').update(verifier).digest('base64url');
    const auth=await authorize(c,d,state,challenge);
    const data=await exchange(c,d,{grant_type:'authorization_code',...auth,code_verifier:verifier,scope:c.scopes});
    try {
      if(c.credentialStorage)write(d,p,{binding:binding(c),refreshToken:data.refresh_token});
      return { reusable:!!c.credentialStorage };
    } finally { data.access_token=null; data.refresh_token=null; }
  });
}
export async function token(config,deps={}) {
  const ctx=context(config,deps),{c,d}=ctx; if(!c.credentialStorage)fail();
  return locked(ctx,async p=>{
    let r=read(d,p); bound(c,r); r.refreshToken=parseRefreshToken(r.refreshToken);
    let secret=r.refreshToken; r=null;
    write(d,p,{binding:binding(c),consumed:true});
    let data;
    try { data=await exchange(c,d,{grant_type:'refresh_token',refresh_token:secret,scope:c.scopes}); if(data.refresh_token===secret) { data.access_token=null; data.refresh_token=null; fail(); } }
    finally { secret=null; }
    try { write(d,p,{binding:binding(c),refreshToken:data.refresh_token}); return data.access_token; }
    catch {
      // A failed directory sync may leave the replacement visible. Remove it
      // rather than letting a subsequent invocation use an uncertain commit.
      try { d.fs.unlinkSync(p); syncDir(d,d.root); } catch { /* fail closed below */ }
      fail();
    }
    finally { data.access_token=null; data.refresh_token=null; }
  });
}
export async function logout(config,deps={}) {
  const ctx=context(config,deps); return locked(ctx,async p=>{ let r=read(ctx.d,p); if(r) { bound(ctx.c,r); r=null; ctx.d.fs.unlinkSync(p); syncDir(ctx.d,ctx.d.root); } });
}
const quote = s => "'"+s.replaceAll("'", "'\\''")+"'";
export async function install(target,config,deps={}) {
  const {c,d}=context(config,deps);
  if(!path.isAbsolute(target) || !path.isAbsolute(deps.configPath||'') || !path.isAbsolute(deps.helperPath||''))fail();
  directory(d,path.dirname(target)); const existing=read(d,target)||{};
  parseRecord(existing); if(existing.env!==undefined)parseRecord(existing.env);
  write(d,target,{...existing,apiKeyHelper:`${quote(process.execPath)} ${quote(deps.helperPath)} token --config ${quote(deps.configPath)}`,env:{...existing.env,ANTHROPIC_BASE_URL:c.baseUrl}});
}
export async function main(argv=process.argv.slice(2)) {
  try {
    const [op,flag,file,...extra]=argv;
    if(!['login','token','logout','install'].includes(op)||flag!=='--config'||!file||extra.length)fail();
    const s=fs.statSync(file); if(!s.isFile()||s.size>32768)fail();
    const config=JSON.parse(fs.readFileSync(file,'utf8'));
    const deps={configPath:path.resolve(file),helperPath:fileURLToPath(import.meta.url)};
    if(op==='install')await install(path.join(os.homedir(),'.claude','settings.json'),config,deps);
    else if(op==='token')process.stdout.write(await token(config,deps));
    else if(op==='login') { const result=await login(config,deps); process.stderr.write(result.reusable?'Login complete.\n':'Login complete; config-only mode cannot serve later token invocations.\n'); }
    else { await logout(config,deps); process.stderr.write('Local logout complete; remote grant was not revoked.\n'); }
  } catch { process.stderr.write('SSO operation failed; run login explicitly with the operator config.\n'); process.exitCode=1; }
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
