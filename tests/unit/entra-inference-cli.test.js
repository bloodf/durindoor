import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { login, token, logout, install, validate, callbackCode, main } from '../../scripts/cli/durindoor-sso.mjs';

const config={baseUrl:'https://gateway.example/v1',tenantId:'11111111-1111-1111-1111-111111111111',clientId:'22222222-2222-2222-2222-222222222222',audience:'33333333-3333-3333-3333-333333333333',requiredScope:'access_as_user',scope:'api://33333333-3333-3333-3333-333333333333/access_as_user',credentialStorage:'opaque-refresh-file'};
const now=1800000000000;
const jwt=(claims={})=>`eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify({iss:validate(config).issuer,aud:config.audience,scp:config.requiredScope,exp:now/1000+3600,...claims})).toString('base64url')}.c2ln`;
function fixture(options={}) {
  const dir=fs.mkdtempSync(path.join('/tmp','entra-cli-')); fs.chmodSync(dir,0o700);
  const root=path.join(dir,'grants'); let request,handler,closed=0,spawned=0,calls=[],response={access_token:jwt(),refresh_token:'opaque-initial-secret',token_type:'Bearer',expires_in:3600};
  const deps={fs,root,uid:process.getuid(),platform:'linux',now:()=>now,
    createServer(fn) { handler=fn; return {on(){},address:()=>({port:49123}),listen(port,host,ready){expect(port).toBe(0);expect(host).toBe('127.0.0.1');ready();},close(){closed++;}}; },
    spawn(command,args,opts) {
      spawned++; expect(command).toBe('xdg-open');expect(opts.shell).toBe(false);
      const url=new URL(args[0]); request=url;
      queueMicrotask(()=>{
        const urlText=`/callback?code=synthetic-code&state=${url.searchParams.get('state')}`;
        const res={writeHead(status){expect(status).toBe(200);return this;},end(){}};
        handler({method:'GET',url:urlText,headers:{host:'127.0.0.1:49123'}},res);
      });
      return {on(){}};
    },
    async fetch(url,opts) { calls.push({url,opts}); return new Response(JSON.stringify(response),{status:200}); },...options};
  return {deps,dir,calls,get request(){return request;},get closed(){return closed;},get spawned(){return spawned;},set response(v){response=v;},get response(){return response;},record(){return fs.readdirSync(root).filter(x=>x.endsWith('.json')).map(x=>path.join(root,x))[0];},clean(){fs.rmSync(dir,{recursive:true,force:true});}};
}
async function use(fn,opts) {const f=fixture(opts);try{await fn(f);}finally{f.clean();}}
const error=/run login explicitly/;

describe('standalone Entra PKCE helper',()=>{
  it('separates explicit delegated scope from audience and rejects endpoint overrides',()=>{
    expect(validate(config).scopes).toBe(`${config.scope} offline_access`);
    for(const patch of [{scope:config.audience},{scope:'openid'},{audience:'trailing-newline\n'},{scope:'https://x/wrong'},{tenantId:'common'},{clientId:'bad'},{authorityHost:'https://evil'},{baseUrl:'https://u:p@evil'},{baseUrl:'http://evil'},{credentialStorage:'jwt-cache'},{scope:'api://x/access_as_user?evil=1'}])expect(()=>validate({...config,...patch})).toThrow(error);
    expect(validate({...config,tenantId:config.tenantId.toUpperCase()}).tenantId).toBe(config.tenantId);
  });
  it.each([null, [], 123, true, {toString:'synthetic'}])('rejects non-string config values without coercion %#',value=>{
    for(const field of ['tenantId','clientId','audience','requiredScope','scope','baseUrl']) {
      expect(()=>validate({...config,[field]:value})).toThrow(error);
    }
    expect(()=>validate(value)).toThrow(error);
  });
  it.each(['access_token','refresh_token','token_type','scp'])('decodes %s at the HTTP boundary without coercion',async field=>use(async f=>{
    await login(config,f.deps);
    f.response={...f.response,refresh_token:'new-opaque-secret'};
    if(field==='scp')f.response.access_token=jwt({scp:[config.requiredScope]});
    else f.response[field]=[f.response[field]];
    await expect(token(config,f.deps)).rejects.toThrow(error);
    await expect(token(config,f.deps)).rejects.toThrow(error);
    expect(f.calls).toHaveLength(2);
  }));
  it('uses S256, random state, fixed endpoint, one-use loopback callback and no JWT persistence',async()=>use(async f=>{
    expect(await login(config,f.deps)).toEqual({reusable:true});
    const body=f.calls[0].opts.body;
    expect(f.request.searchParams.get('code_challenge_method')).toBe('S256');
    expect(f.request.searchParams.get('state').length).toBeGreaterThanOrEqual(43);
    expect(f.request.searchParams.get('code_challenge')).toBe(createHash('sha256').update(body.get('code_verifier')).digest('base64url'));
    expect(body.get('redirect_uri')).toBe('http://127.0.0.1:49123/callback');
    expect(f.calls[0].url).toBe(`https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`);
    expect(f.calls[0].opts.redirect).toBe('error');expect(f.closed).toBe(1);
    const stored=fs.readFileSync(f.record(),'utf8');expect(stored).not.toContain(jwt());
    expect(Object.keys(JSON.parse(stored))).toEqual(['binding','refreshToken']);
    expect(fs.statSync(f.record()).mode&0o777).toBe(0o600);
    expect(fs.statSync(f.deps.root).mode&0o777).toBe(0o700);
  }));
  it('rejects invalid callback method, path, host, state, duplicate and missing code',()=>{
    const good={method:'GET',url:'/callback?code=synthetic&state=expected',headers:{host:'127.0.0.1:1234'}};
    expect(callbackCode(good,'127.0.0.1:1234','expected')).toBe('synthetic');
    for(const patch of [{method:'POST'},{url:'/other?code=x&state=expected'},{headers:{host:'evil'}},{url:'/callback?code=x&state=wrong'},{url:'/callback?code=x&state=expected&code=y'},{url:'/callback?state=expected'},{url:'/callback?code=x&state=expected&error=bad'},{url:'/callback?code=%0A&state=expected'}])expect(()=>callbackCode({...good,...patch},'127.0.0.1:1234','expected')).toThrow(error);
  });
  it('config-only login explicitly cannot serve a subsequent token invocation',async()=>use(async f=>{
    const c={...config};delete c.credentialStorage;
    expect(await login(c,f.deps)).toEqual({reusable:false});
    expect(f.record()).toBeUndefined();
    await expect(token(c,f.deps)).rejects.toThrow(error);expect(f.calls).toHaveLength(1);
  }));
  it('durably consumes before refresh and commits a new replacement before returning JWT',async()=>use(async f=>{
    await login(config,f.deps); f.response={...f.response,refresh_token:'opaque-replacement-secret'};
    const original=f.deps.fetch;
    f.deps.fetch=async(...args)=>{expect(JSON.parse(fs.readFileSync(f.record()))).toEqual({binding:JSON.parse(fs.readFileSync(f.record())).binding,consumed:true});return original(...args);};
    expect(await token(config,f.deps)).toBe(jwt());
    expect(JSON.parse(fs.readFileSync(f.record())).refreshToken).toBe('opaque-replacement-secret');
    expect(f.calls).toHaveLength(2);expect(f.calls[1].opts.body.get('refresh_token')).toBe('opaque-initial-secret');
  }));
  it.each(['missing','network','redirect','oversize','expired','wrong-aud','wrong-issuer','wrong-scope','jwt-refresh','same-refresh'])('fails closed after %s, never replays consumed grant',async kind=>use(async f=>{
    await login(config,f.deps);let count=0;
    f.deps.fetch=async()=>{count++;
      if(kind==='network')throw new Error('secret provider detail');
      if(kind==='redirect')return {ok:true,redirected:true};
      let r={...f.response,refresh_token:'opaque-new-secret'};
      if(kind==='missing')delete r.refresh_token;
      if(kind==='oversize')r.padding='x'.repeat(65537);
      if(kind==='expired')r.access_token=jwt({exp:now/1000});
      if(kind==='wrong-aud')r.access_token=jwt({aud:'evil'});
      if(kind==='wrong-issuer')r.access_token=jwt({iss:'https://evil'});
      if(kind==='wrong-scope')r.access_token=jwt({scp:'other'});
      if(kind==='jwt-refresh')r.refresh_token='eyJhbGci.e30.signature';
      if(kind==='same-refresh')r.refresh_token='opaque-initial-secret';
      return new Response(JSON.stringify(r));
    };
    await expect(token(config,f.deps)).rejects.toThrow(error);
    await expect(token(config,f.deps)).rejects.toThrow(error);expect(count).toBe(1);
    expect(fs.readFileSync(f.record(),'utf8')).not.toContain('opaque-initial-secret');
  }));
  it('refuses a crash-consumed marker without HTTP or interactive fallback',async()=>use(async f=>{
    await login(config,f.deps);const p=f.record();const r=JSON.parse(fs.readFileSync(p));
    fs.writeFileSync(p,JSON.stringify({binding:r.binding,consumed:true}));
    await expect(token(config,f.deps)).rejects.toThrow(error);
    expect(f.calls).toHaveLength(1);expect(f.spawned).toBe(1);
    await login(config,f.deps);expect(JSON.parse(fs.readFileSync(p)).refreshToken).toBe('opaque-initial-secret');
  }));
  it('redacts malformed grant contents from exported API errors',async()=>use(async f=>{
    await login(config,f.deps);fs.writeFileSync(f.record(),'synthetic-refresh-secret invalid json');
    await expect(token(config,f.deps)).rejects.toThrow(error);
    try {await token(config,f.deps);}catch(e){expect(e.message).not.toContain('synthetic-refresh-secret');}
    expect(f.calls).toHaveLength(1);
  }));
  it('does not transmit if durable preconsumption fails',async()=>use(async f=>{
    await login(config,f.deps);const count=f.calls.length;
    f.deps.fs={...fs,fsyncSync(){throw new Error('disk failure');}};
    await expect(token(config,f.deps)).rejects.toThrow();expect(f.calls).toHaveLength(count);
  }));
  it('never returns access JWT after replacement commit fails',async()=>use(async f=>{
    await login(config,f.deps);f.response={...f.response,refresh_token:'opaque-new-secret'};let renames=0;
    f.deps.fs={...fs,renameSync(a,b){if(++renames===2)throw new Error('disk failure');fs.renameSync(a,b);}};
    await expect(token(config,f.deps)).rejects.toThrow();
    expect(f.record()).toBeUndefined();
    await expect(token(config,f.deps)).rejects.toThrow(error);expect(f.calls).toHaveLength(2);
  }));
  it('rejects concurrent refresh and leaves the active lock intact',async()=>use(async f=>{
    await login(config,f.deps);let release,started;
    const ready=new Promise(r=>{started=r;});const pending=new Promise(r=>{release=r;});
    f.deps.fetch=async()=>{started();await pending;return new Response(JSON.stringify({...f.response,refresh_token:'new-opaque-secret'}));};
    const first=token(config,f.deps);await ready;
    await expect(token(config,f.deps)).rejects.toThrow(error);
    await expect(logout(config,f.deps)).rejects.toThrow(error);
    expect(fs.readdirSync(f.deps.root).filter(x=>x.endsWith('.lock'))).toHaveLength(1);
    release();await first;
  }));
  it('rejects altered binding and logout only removes the exact own record',async()=>use(async f=>{
    await login(config,f.deps);const p=f.record();const r=JSON.parse(fs.readFileSync(p));r.binding.audience='evil';fs.writeFileSync(p,JSON.stringify(r));
    await expect(token(config,f.deps)).rejects.toThrow(error);
    await expect(logout(config,f.deps)).rejects.toThrow(error);expect(fs.existsSync(p)).toBe(true);
    r.binding.audience=config.audience;fs.writeFileSync(p,JSON.stringify(r));await logout(config,f.deps);expect(fs.existsSync(p)).toBe(false);
    await expect(token(config,f.deps)).rejects.toThrow(error);expect(f.spawned).toBe(1);
  }));
  it.each(['mode','symlink','hardlink','owner','size','platform','parent'])('rejects unsafe %s storage',async kind=>use(async f=>{
    await login(config,f.deps);const p=f.record();
    if(kind==='mode')fs.chmodSync(p,0o644);
    if(kind==='symlink'){fs.renameSync(p,p+'.real');fs.symlinkSync(p+'.real',p);}
    if(kind==='hardlink')fs.linkSync(p,p+'.link');
    if(kind==='owner')f.deps.uid=process.getuid()+1;
    if(kind==='size')fs.writeFileSync(p,'x'.repeat(32769));
    if(kind==='platform')f.deps.platform='win32';
    if(kind==='parent') { const alias=path.join(f.dir,'alias');fs.symlinkSync(f.deps.root,alias);f.deps.root=alias; }
    await expect(token(config,f.deps)).rejects.toThrow();expect(f.calls).toHaveLength(1);
  }));
  it.each(['a.b.c','a.b.c.d.e','bad\nsecret','trailing-newline\n','bad\u0085secret','x'.repeat(16385)])('rejects unsafe refresh credential %#',async value=>use(async f=>{
    f.response={...f.response,refresh_token:value};await expect(login(config,f.deps)).rejects.toThrow(error);expect(f.record()).toBeUndefined();
  }));
  it('cancels callback and closes the listener without token exchange',async()=>use(async f=>{
    const controller=new AbortController();f.deps.signal=controller.signal;
    f.deps.spawn=()=>{queueMicrotask(()=>controller.abort());return {on(){}};};
    await expect(login(config,f.deps)).rejects.toThrow();expect(f.closed).toBe(1);expect(f.calls).toHaveLength(0);
  }));
  it('cancels HTTP with an abort signal and does not retry',async()=>use(async f=>{
    await login(config,f.deps);const controller=new AbortController();f.deps.signal=controller.signal;let count=0;
    f.deps.fetch=async(url,opts)=>{count++;controller.abort();expect(opts.signal.aborted).toBe(true);throw new Error('synthetic secret');};
    await expect(token(config,f.deps)).rejects.toThrow(error);expect(count).toBe(1);
  }));
  it('enforces callback and HTTP deadlines with inert timers',async()=>use(async f=>{
    vi.useFakeTimers();
    try {
      f.deps.spawn=()=>({on(){}});
      const waiting=expect(login(config,f.deps)).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(120001);await waiting;
      expect(f.closed).toBe(1);expect(f.calls).toHaveLength(0);
    } finally {vi.useRealTimers();}
  }));
  it('aborts a stalled refresh at the HTTP deadline without replay',async()=>use(async f=>{
    await login(config,f.deps);vi.useFakeTimers();let calls=0;
    try {
      f.deps.fetch=async(url,opts)=>{calls++;return new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(new Error('timeout'))));};
      const waiting=expect(token(config,f.deps)).rejects.toThrow(error);
      await vi.advanceTimersByTimeAsync(20001);await waiting;
      await expect(token(config,f.deps)).rejects.toThrow(error);expect(calls).toBe(1);
    } finally {vi.useRealTimers();}
  }));
  it('merges private settings and quotes shell metacharacters without credentials',async()=>use(async f=>{
    const dir=path.join(f.dir,'claude');fs.mkdirSync(dir,{mode:0o700});const target=path.join(dir,'settings.json');fs.writeFileSync(target,JSON.stringify({keep:42,env:{EXISTING:'yes'}}),{mode:0o600});
    await install(target,config,{...f.deps,configPath:"/tmp/a'$(touch injected).json",helperPath:'/tmp/helper `bad`.mjs'});
    const settings=JSON.parse(fs.readFileSync(target));expect(settings.keep).toBe(42);expect(settings.env.EXISTING).toBe('yes');
    expect(settings.apiKeyHelper).toContain("'/tmp/a'\\''$(touch injected).json'");expect(settings.apiKeyHelper).toContain("'/tmp/helper `bad`.mjs'");expect(JSON.stringify(settings)).not.toContain('opaque-initial-secret');
    fs.writeFileSync(target,'not json');await expect(install(target,config,{...f.deps,configPath:'/tmp/config',helperPath:'/tmp/helper'})).rejects.toThrow();expect(fs.readFileSync(target,'utf8')).toBe('not json');
  }));
  it('sanitizes command errors and never prints secrets to stdout',async()=>{
    const stderr=process.stderr.write,stdout=process.stdout.write,code=process.exitCode;let err='',out='';
    process.stderr.write=s=>{err+=s;return true;};process.stdout.write=s=>{out+=s;return true;};
    try {await main(['token','--config','/nonexistent/synthetic-secret']);expect(out).toBe('');expect(err).toContain('run login explicitly');expect(err).not.toContain('synthetic-secret');expect(process.exitCode).toBe(1);}
    finally {process.stderr.write=stderr;process.stdout.write=stdout;process.exitCode=code;}
  });
});
