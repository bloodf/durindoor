"use server";

import { NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import { createMultiFileSettingsRoute } from "@/lib/cliTools/multiFileSettingsRoute";
import path from "path";
import os from "os";

const execAsync = promisify(exec);

const getDataDir = () => path.join(os.homedir(), ".local", "share", "kilo");
const getAuthPath = () => path.join(getDataDir(), "auth.json");
const getVscodeSettingsPath = () => path.join(os.homedir(), ".config", "Code", "User", "settings.json");

const checkInstalled = async () => {
  try {
    const isWindows = os.platform() === "win32";
    const command = isWindows ? "where kilo" : "which kilo";
    const env = isWindows
      ? { ...process.env, PATH: `${process.env.APPDATA}\\npm;${process.env.PATH}` }
      : process.env;
    await execAsync(command, { windowsHide: true, env });
    return true;
  } catch {
    try {
      await fs.access(getAuthPath());
      return true;
    } catch {
      return false;
    }
  }
};

// The shared adapter owns JSONC validation, ownership preflight and ordered atomic
// writes. Route responses and the Kilo-owned keys remain local; VS Code is optional
// and its directories must never be created for a CLI-only installation.
const settings = createMultiFileSettingsRoute({ files: {
  auth: { resolvePath: getAuthPath },
  vscode: { resolvePath: getVscodeSettingsPath, createParent: false },
} });

const hasVscodeParent = async () => {
  try {
    await fs.access(path.dirname(getVscodeSettingsPath()));
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
};

const has9RouterConfig = (auth) => {
  if (!auth) return false;
  const entry = auth["openai-compatible"] || auth["9router"];
  if (!entry) return false;
  const baseUrl = entry.baseUrl || entry.baseURL || "";
  return baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1") || baseUrl.includes("9router");
};

export async function GET() {
  try {
    const installed = await checkInstalled();
    if (!installed) {
      return NextResponse.json({ installed: false, settings: null, message: "Kilo Code CLI is not installed" });
    }
    const auth = await settings.readFile("auth");
    return NextResponse.json({
      installed: true,
      settings: { auth: auth ? Object.keys(auth) : [] },
      has9Router: has9RouterConfig(auth),
      authPath: getAuthPath(),
    });
  } catch (error) {
    console.log("Error checking kilo settings:", error);
    return NextResponse.json({ error: ["CLI_CONFIG_PARSE_ERROR", "CLI_CONFIG_FOREIGN_OWNER"].includes(error?.code) ? error.message : "Failed to check kilo settings" }, { status: ["CLI_CONFIG_PARSE_ERROR", "CLI_CONFIG_FOREIGN_OWNER"].includes(error?.code) ? 409 : 500 });
  }
}

export async function POST(request) {
  try {
    const { baseUrl, apiKey, model } = await request.json();
    if (!baseUrl || !apiKey || !model) {
      return NextResponse.json({ error: "baseUrl, apiKey and model are required" }, { status: 400 });
    }

    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;

    const auth = (await settings.readFile("auth")) || {};
    auth["openai-compatible"] = {
      type: "api-key",
      apiKey,
      baseUrl: normalizedBaseUrl,
      model,
    };
    const vscode = (await settings.readFile("vscode")) || {};
    vscode["kilocode.customProvider"] = { name: "DurinDoor", baseURL: normalizedBaseUrl, apiKey };
    vscode["kilocode.defaultModel"] = model;
    const entries = [{ key: "auth", value: auth }];
    if (await hasVscodeParent()) entries.push({ key: "vscode", value: vscode, bestEffort: true });
    await settings.writeFiles(entries);

    return NextResponse.json({ success: true, message: "Kilo Code settings applied successfully!", authPath: getAuthPath() });
  } catch (error) {
    console.log("Error updating kilo settings:", error);
    return NextResponse.json({ error: ["CLI_CONFIG_PARSE_ERROR", "CLI_CONFIG_FOREIGN_OWNER"].includes(error?.code) ? error.message : "Failed to update kilo settings" }, { status: ["CLI_CONFIG_PARSE_ERROR", "CLI_CONFIG_FOREIGN_OWNER"].includes(error?.code) ? 409 : 500 });
  }
}

export async function DELETE() {
  try {
    const auth = await settings.readFile("auth");
    if (!auth) {
      return NextResponse.json({ success: true, message: "No settings file to reset" });
    }
    delete auth["openai-compatible"];
    delete auth["9router"];
    const vscode = await settings.readFile("vscode");
    const entries = [{ key: "auth", value: auth }];
    if (vscode) {
      delete vscode["kilocode.customProvider"];
      delete vscode["kilocode.defaultModel"];
      entries.push({ key: "vscode", value: vscode, bestEffort: true });
    }
    await settings.writeFiles(entries);

    return NextResponse.json({ success: true, message: "DurinDoor settings removed from Kilo Code" });
  } catch (error) {
    console.log("Error resetting kilo settings:", error);
    return NextResponse.json({ error: ["CLI_CONFIG_PARSE_ERROR", "CLI_CONFIG_FOREIGN_OWNER"].includes(error?.code) ? error.message : "Failed to reset kilo settings" }, { status: ["CLI_CONFIG_PARSE_ERROR", "CLI_CONFIG_FOREIGN_OWNER"].includes(error?.code) ? 409 : 500 });
  }
}
