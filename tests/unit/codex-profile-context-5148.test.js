import { beforeEach, afterEach, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { parseTOML } from "confbox";
const mocks = vi.hoisted(() => ({ home: "" }));
vi.mock("os", () => ({ default: { homedir: () => mocks.home, platform: () => "linux" } }));
vi.mock("child_process", () => ({ exec: vi.fn(() => {throw Error("process execution forbidden");}) }));
vi.mock("next/server", () => ({ NextResponse: { json: (body, init) => Response.json(body, init) } }));
vi.mock("@/lib/cliTools/codexModelCatalog", async original => ({...await original(),loadBundledCodexCatalog: async()=>({models:[{slug:"main",context_window:32000,max_context_window:64000,visibility:"list"}]})}));
const route=await import("@/app/api/cli-tools/codex-profiles/route.js");
const file=name=>path.join(mocks.home,".codex",name);
const request=(body,method="POST")=>new Request("http://localhost/api/cli-tools/codex-profiles",{method,body:JSON.stringify(body)});
const save=body=>route.POST(request({name:"work",model:"p/main",...body}));
const read=async(name="work")=>parseTOML(await fs.readFile(file(`${name}.config.toml`),"utf8"));
beforeEach(async()=>{mocks.home=await fs.mkdtemp(path.join(process.env.HOME,"profiles-"));});
afterEach(async()=>{vi.restoreAllMocks();await fs.rm(mocks.home,{recursive:true,force:true});});
it("lists empty without creating config, creates, edits, clears and deletes a single profile",async()=>{
 expect(await (await route.GET()).json()).toEqual({profiles:[]});await expect(fs.stat(file(""))).rejects.toMatchObject({code:"ENOENT"});
 expect((await save({contextWindow:"100000000"})).status).toBe(200);expect((await read()).model_context_window).toBe(100000000);
 await save({});expect((await read()).model_context_window).toBe(100000000);
 await save({contextWindow:""});expect((await read()).model_context_window).toBeUndefined();
 expect((await (await route.GET()).json()).profiles).toEqual([{name:"work",model:"p/main",contextWindow:null,command:"codex -p work"}]);
 expect((await route.DELETE(request({name:"work"},"DELETE"))).status).toBe(200);expect((await route.DELETE(request({name:"work"},"DELETE"))).status).toBe(404);
 await expect(fs.stat(file("config.toml"))).rejects.toMatchObject({code:"ENOENT"});
});
it("isolates profiles and main catalog even with the same model",async()=>{
 await save({contextWindow:1});await save({name:"other",contextWindow:2});
 const a=await read(),b=await read("other");expect(a.model_catalog_json).not.toBe(b.model_catalog_json);
 expect(JSON.parse(await fs.readFile(a.model_catalog_json,"utf8")).models[0].context_window).toBe(1);
 expect(JSON.parse(await fs.readFile(b.model_catalog_json,"utf8")).models[0].context_window).toBe(2);
});
it.each([true,{},[],1.2,0,100000001,"Infinity"])("rejects invalid context %j without creating files",async value=>{expect((await save({contextWindow:value})).status).toBe(400);await expect(fs.stat(file(""))).rejects.toMatchObject({code:"ENOENT"});});
it.each(["../escape","config","bad/name","__proto__/"])("rejects unsafe name %s",async name=>{expect((await save({name})).status).toBe(400);});
it("serializes quotes safely and preserves nested settings without exposing credentials",async()=>{
 await save({model:'p/"quoted"'});const p=await read();p.secret="do-not-leak";p.nested={limit:9};const {stringifyTOML}=await import("confbox");await fs.writeFile(file("work.config.toml"),stringifyTOML(p));
 await save({contextWindow:4});expect((await read()).nested.limit).toBe(9);expect(JSON.stringify(await (await route.GET()).json())).not.toContain("do-not-leak");
});
it("refuses malformed TOML, foreign provider and symlinks without overwriting",async()=>{
 await fs.mkdir(file(""));for(const content of ['broken = "secret','model_provider = "foreign"\n']) {await fs.writeFile(file("work.config.toml"),content);expect((await save({})).status).toBe(500);expect(await fs.readFile(file("work.config.toml"),"utf8")).toBe(content);expect(JSON.stringify(await (await route.GET()).json())).not.toContain("secret");}
 await fs.unlink(file("work.config.toml"));await fs.writeFile(path.join(mocks.home,"outside"),"untouched");await fs.symlink(path.join(mocks.home,"outside"),file("work.config.toml"));expect((await save({})).status).toBe(500);expect(await fs.readFile(path.join(mocks.home,"outside"),"utf8")).toBe("untouched");
});
it("refuses foreign uid and rolls back a catalog if profile publication fails",async()=>{
 await save({contextWindow:1});const before=await fs.readFile(file("durindoor-profile-work-models.json"),"utf8");
 const lstat=fs.lstat.bind(fs);vi.spyOn(fs,"lstat").mockImplementation(async p=>{const s=await lstat(p);if(String(p).endsWith("work.config.toml"))Object.defineProperty(s,"uid",{value:process.geteuid()+1});return s;});expect((await save({contextWindow:2})).status).toBe(500);vi.restoreAllMocks();
 const rename=fs.rename.bind(fs);vi.spyOn(fs,"rename").mockImplementation(async(a,b)=>{if(b===file("work.config.toml"))throw Error("disk full");return rename(a,b);});expect((await save({contextWindow:2})).status).toBe(500);expect(await fs.readFile(file("durindoor-profile-work-models.json"),"utf8")).toBe(before);expect((await read()).model_context_window).toBe(1);
});
