import { beforeEach, afterEach, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { parseTOML } from "confbox";
const mocks = vi.hoisted(() => ({ home: "" }));
vi.mock("os", () => ({ default: { homedir: () => mocks.home, platform: () => "linux" } }));
vi.mock("child_process", () => ({ exec: vi.fn(() => { throw Error("process execution forbidden"); }) }));
vi.mock("next/server", () => ({ NextResponse: { json: (body, init) => Response.json(body, init) } }));
vi.mock("@/app/api/v1/models/buildModelsList.js", () => ({ buildModelsList: async () => [{id:"p/main"},{id:"p/sub"}] }));
vi.mock("@/lib/cliTools/codexModelCatalog", async (original) => ({ ...await original(), loadBundledCodexCatalog: async () => ({models:[{slug:"main",visibility:"list",context_window:32000,max_context_window:64000}]}) }));
const route = await import("@/app/api/cli-tools/codex-settings/route.js");
const file = name => path.join(mocks.home,".codex",name);
const apply = extra => route.POST(new Request("http://localhost/api/cli-tools/codex-settings",{method:"POST",body:JSON.stringify({baseUrl:"http://localhost:20128",apiKey:"test",model:"p/main",subagentModel:"p/sub",...extra})}));
const config = async () => parseTOML(await fs.readFile(file("config.toml"),"utf8"));
beforeEach(async () => { mocks.home=await fs.mkdtemp(path.join(process.env.HOME,"case-")); await fs.mkdir(file(""),{mode:0o700}); });
afterEach(async () => {vi.restoreAllMocks();await fs.rm(mocks.home,{recursive:true,force:true});});
it("sets both main catalog limits, preserves distinct subagent defaults, and clears",async()=>{
 expect((await apply({contextWindow:"400000"})).status).toBe(200);
 expect((await config()).model_context_window).toBe(400000);
 let catalog=JSON.parse(await fs.readFile(file("durindoor-models.json"),"utf8"));
 expect(catalog.models.find(m=>m.slug==="p/main")).toMatchObject({context_window:400000,max_context_window:400000});
 expect(catalog.models.find(m=>m.slug==="p/sub").context_window).toBe(32000);
 await apply({contextWindow:null}); expect((await config()).model_context_window).toBeUndefined();
 catalog=JSON.parse(await fs.readFile(file("durindoor-models.json"),"utf8"));expect(catalog.models.find(m=>m.slug==="p/main").context_window).toBe(32000);
});
it("omission preserves override and only removes top-level output limit",async()=>{
 await fs.writeFile(file("config.toml"),'model_context_window = 12\nmodel_max_output_tokens = 4\n[profiles.mine]\nmodel_max_output_tokens = 9\n');
 await apply({});expect(await config()).toMatchObject({model_context_window:12,profiles:{mine:{model_max_output_tokens:9}}});expect((await config()).model_max_output_tokens).toBeUndefined();
 await route.DELETE();expect((await config()).model_context_window).toBeUndefined();
});
it.each([true,{},[],1.5,0,-1,100000001,"Infinity","NaN"])("rejects invalid context %j before writes",async value=>{
 await fs.rm(file(""),{recursive:true});expect((await apply({contextWindow:value})).status).toBe(400);await expect(fs.stat(file(""))).rejects.toMatchObject({code:"ENOENT"});
});
it("main override wins for the same slug",async()=>{await apply({contextWindow:1,subagentModel:"p/main"});const c=JSON.parse(await fs.readFile(file("durindoor-models.json"),"utf8"));expect(c.models.find(m=>m.slug==="p/main").context_window).toBe(1);});
it("preserves a foreign provider override during reset and restores the old catalog pointer",async()=>{
 await fs.writeFile(file("config.toml"),'model = "mine"\nmodel_provider = "foreign"\nmodel_context_window = 77\nmodel_catalog_json = "my-catalog.json"\n[profiles.other]\nmodel_context_window = 88\n');
 await route.DELETE();expect((await config()).model_context_window).toBe(77);
 await apply({contextWindow:99});await route.DELETE();expect(await config()).toMatchObject({model:"mine",model_provider:"foreign",model_catalog_json:"my-catalog.json",profiles:{other:{model_context_window:88}}});expect((await config()).model_context_window).toBeUndefined();
});
it.each([1,100000000,"1","100000000"])("accepts inclusive boundary %j",async value=>{expect((await apply({contextWindow:value})).status).toBe(200);expect((await config()).model_context_window).toBe(Number(value));});
it.each([Infinity,-Infinity,NaN])("rejects non-finite input before writes",async value=>{const response=await route.POST({json:async()=>({baseUrl:"http://localhost",apiKey:"test",model:"p/main",contextWindow:value})});expect(response.status).toBe(400);expect(await fs.readdir(file(""))).toEqual([]);});
