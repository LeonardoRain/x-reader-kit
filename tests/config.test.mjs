import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Presets = require("../src/presets.js");
const Storage = require("../src/storage.js");
require("../src/spaceseven.js");
const Config = require("../src/config.js");

function createFakeEnv({
  storage = {},
  grantedOrigins = [],
  registeredScripts = [],
  requestGrant = true,
  localFile = null
} = {}) {
  const store = { ...storage };
  const granted = new Set(grantedOrigins);
  const scripts = [...registeredScripts];
  const requestedBatches = [];

  const env = {
    store,
    granted,
    scripts,
    requestedBatches,
    storageLocal: {
      async get(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const k of list) {
          if (k in store) out[k] = store[k];
        }
        return out;
      },
      async set(values) {
        Object.assign(store, values);
      }
    },
    permissions: {
      async contains({ origins = [] }) {
        return origins.every((o) => granted.has(o));
      },
      async request({ origins = [] }) {
        requestedBatches.push([...origins]);
        if (!requestGrant) return false;
        for (const o of origins) granted.add(o);
        return true;
      }
    },
    scripting: {
      async getRegisteredContentScripts() {
        return [...scripts];
      },
      async registerContentScripts(add) {
        scripts.push(...add);
      },
      async unregisterContentScripts({ ids }) {
        for (let i = scripts.length - 1; i >= 0; i--) {
          if (ids.includes(scripts[i].id)) scripts.splice(i, 1);
        }
      }
    },
    getURL: (p) => `chrome-extension://test/${p}`,
    fetch: async () => {
      if (localFile === null) return { ok: false, status: 404, text: async () => "" };
      return {
        ok: true,
        status: 200,
        text: async () => (typeof localFile === "string" ? localFile : JSON.stringify(localFile))
      };
    }
  };
  return env;
}

test("exportConfigJson and parseConfigJson round-trip with and without secrets", () => {
  const bundleInput = {
    settings: {
      primaryColumnWidthPercent: 180,
      translateProvider: "ai",
      aiBaseUrl: "https://api.example.com/v1",
      aiModel: "gpt-4o-mini",
      aiApiKey: "sk-secret-ai",
      notionToken: "ntn_secret_notion",
      notionTargetId: "41a83fd1f97d819b9581c3d00e7c5224"
    },
    spaceseven: {
      origin: "https://space.example.com/admin",
      token: "space-secret-token",
      sites: ["x", "xhs", "invalid-site"]
    },
    aliases: {
      "@Sama": { label: "OpenAI 掌门人", category: "ai-leaders", note: "Sam Altman" }
    }
  };

  const withSecretsJson = Config.exportConfigJson({ ...bundleInput, includeSecrets: true });
  const parsedFull = Config.parseConfigJson(withSecretsJson);
  assert.equal(parsedFull.kind, "full");
  assert.equal(parsedFull.settingsPatch.primaryColumnWidthPercent, 180);
  assert.equal(parsedFull.settingsPatch.aiApiKey, "sk-secret-ai");
  assert.equal(parsedFull.settingsPatch.notionToken, "ntn_secret_notion");
  assert.equal(parsedFull.spaceseven.origin, "https://space.example.com");
  assert.equal(parsedFull.spaceseven.token, "space-secret-token");
  assert.deepEqual(parsedFull.spaceseven.sites, ["x", "xhs"]);
  assert.equal(parsedFull.aliases.sama.label, "OpenAI 掌门人");

  const redactedJson = Config.exportConfigJson({ ...bundleInput, includeSecrets: false });
  const parsedRedacted = Config.parseConfigJson(redactedJson);
  assert.equal(parsedRedacted.settingsPatch.aiApiKey, "");
  assert.equal(parsedRedacted.settingsPatch.notionToken, "");
  assert.equal(parsedRedacted.spaceseven.token, "");
  assert.equal(parsedRedacted.spaceseven.origin, "https://space.example.com");
  assert.equal(parsedRedacted.settingsPatch.primaryColumnWidthPercent, 180);
});

test("parseConfigJson supports v1 / flat alias JSON and rejects invalid JSON or insecure SpaceSeven origin", () => {
  const v1 = Storage.exportAliasesJson({ sama: { label: "Sam", category: "ai-leaders", note: "" } });
  const parsedV1 = Config.parseConfigJson(v1);
  assert.equal(parsedV1.kind, "aliases");
  assert.equal(parsedV1.hasSettings, false);
  assert.equal(parsedV1.aliases.sama.label, "Sam");

  const flat = JSON.stringify({ bcherny: { label: "Claude Code", category: "ai-leaders" } });
  const parsedFlat = Config.parseConfigJson(flat);
  assert.equal(parsedFlat.kind, "aliases");
  assert.equal(parsedFlat.aliases.bcherny.label, "Claude Code");

  assert.throws(() => Config.parseConfigJson("{bad json"), /JSON 格式解析失败/);
  assert.throws(() => Config.parseConfigJson(JSON.stringify({ version: 2 })), /未在 JSON 中找到有效/);
  assert.throws(
    () =>
      Config.parseConfigJson(
        JSON.stringify({ version: 2, spaceseven: { origin: "http://insecure.example.com" } })
      ),
    /HTTPS/
  );
});

test("computeMergedState preserves secrets for same origin and never reuses SpaceSeven token across different origins", () => {
  const current = {
    settings: {
      ...Storage.DEFAULT_SETTINGS,
      aiApiKey: "existing-ai-key",
      notionToken: "existing-notion-token"
    },
    spaceOrigin: "https://old-space.example.com",
    spaceToken: "old-space-token",
    spaceSites: ["x", "youtube"],
    aliases: {}
  };

  // Same origin with redacted secrets preserves existing tokens
  const sameOriginParsed = Config.parseConfigJson(
    JSON.stringify({
      version: 2,
      settings: { primaryColumnWidthPercent: 175, aiApiKey: "", notionToken: "" },
      spaceseven: { origin: "https://old-space.example.com", token: "" }
    })
  );
  const sameMerged = Config.computeMergedState(current, sameOriginParsed, Presets.PRESET_ALIASES);
  assert.equal(sameMerged.settings.primaryColumnWidthPercent, 175);
  assert.equal(sameMerged.settings.aiApiKey, "existing-ai-key");
  assert.equal(sameMerged.settings.notionToken, "existing-notion-token");
  assert.equal(sameMerged.spaceseven.token, "old-space-token");
  assert.deepEqual(sameMerged.spaceseven.sites, ["x", "youtube"]);

  // Different origin with empty token MUST wipe token instead of leaking old token to new backend
  const diffOriginParsed = Config.parseConfigJson(
    JSON.stringify({
      version: 2,
      spaceseven: { origin: "https://new-space.example.com", token: "", sites: ["xhs"] }
    })
  );
  const diffMerged = Config.computeMergedState(current, diffOriginParsed, Presets.PRESET_ALIASES);
  assert.equal(diffMerged.spaceseven.origin, "https://new-space.example.com");
  assert.equal(diffMerged.spaceseven.token, "");
  assert.deepEqual(diffMerged.spaceseven.sites, ["xhs"]);
});

test("getRequiredOrigins collects SpaceSeven origin, non-X sites, and HTTPS AI baseUrl while excluding X and insecure URLs", () => {
  const res = Config.getRequiredOrigins(
    {
      translateProvider: "ai",
      aiApiKey: "sk-123",
      aiBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai"
    },
    {
      origin: "https://space.example.com",
      token: "tok-1",
      sites: ["x", "xhs", "bilibili"]
    }
  );
  assert.deepEqual(res.siteIds, ["xhs", "bilibili"]);
  assert.deepEqual(res.origins, [
    "https://space.example.com/*",
    "https://www.xiaohongshu.com/*",
    "https://www.bilibili.com/*",
    "https://generativelanguage.googleapis.com/*"
  ]);

  const insecureAi = Config.getRequiredOrigins(
    { translateProvider: "ai", aiApiKey: "sk-123", aiBaseUrl: "http://localhost:11434/v1" },
    { origin: "", token: "", sites: [] }
  );
  assert.deepEqual(insecureAi.origins, []);
});

test("bootstrapLocalConfig seeds empty storage once, does not lock when file is missing, and supports force reload", async () => {
  // Missing file must not set seeded flag
  const missingEnv = createFakeEnv({ localFile: null });
  const missingRes = await Config.bootstrapLocalConfig({}, missingEnv);
  assert.equal(missingRes.status, "missing");
  assert.equal(missingEnv.store[Config.LOCAL_CONFIG_SEEDED_KEY], undefined);

  // Invalid file returns invalid without writing storage
  const invalidEnv = createFakeEnv({ localFile: "{not-valid" });
  const invalidRes = await Config.bootstrapLocalConfig({}, invalidEnv);
  assert.equal(invalidRes.status, "invalid");
  assert.equal(invalidEnv.store[Config.LOCAL_CONFIG_SEEDED_KEY], undefined);

  // Valid file seeds empty storage and merges with built-in 67 presets
  const validConfig = {
    version: 2,
    settings: { primaryColumnWidthPercent: 165, notionToken: "ntn_123" },
    spaceseven: { origin: "https://space.example.com", token: "sp_tok", sites: ["x", "xhs"] },
    aliases: { myfriend: { label: "朋友", category: "custom", note: "note" } }
  };
  const freshEnv = createFakeEnv({ localFile: validConfig });
  const applied = await Config.bootstrapLocalConfig({}, freshEnv);
  assert.equal(applied.status, "applied");
  assert.equal(freshEnv.store[Config.LOCAL_CONFIG_SEEDED_KEY], true);
  assert.equal(freshEnv.store[Storage.SETTINGS_KEY].primaryColumnWidthPercent, 165);
  assert.equal(freshEnv.store.spaceOrigin, "https://space.example.com");
  assert.equal(freshEnv.store.spaceToken, "sp_tok");
  assert.ok(freshEnv.store[Storage.STORAGE_KEY].sama);
  assert.equal(freshEnv.store[Storage.STORAGE_KEY].myfriend.label, "朋友");
  assert.equal(freshEnv.scripts.length, 0);

  // Subsequent non-forced call skips even if file changes
  freshEnv.store[Storage.SETTINGS_KEY].primaryColumnWidthPercent = 140;
  const skipped = await Config.bootstrapLocalConfig({}, freshEnv);
  assert.equal(skipped.status, "skipped");
  assert.equal(freshEnv.store[Storage.SETTINGS_KEY].primaryColumnWidthPercent, 140);

  // Forced reload re-applies local.config.json
  const forced = await Config.bootstrapLocalConfig({ force: true }, freshEnv);
  assert.equal(forced.status, "applied");
  assert.equal(freshEnv.store[Storage.SETTINGS_KEY].primaryColumnWidthPercent, 165);
});

test("authorizeConfiguredPermissions requests only missing origins and registers site scripts upon grant", async () => {
  const storage = {
    [Storage.SETTINGS_KEY]: {
      ...Storage.DEFAULT_SETTINGS,
      translateProvider: "ai",
      aiBaseUrl: "https://api.openai.com/v1",
      aiApiKey: "sk-test"
    },
    spaceOrigin: "https://space.example.com",
    spaceToken: "sp_tok",
    spaceSites: ["x", "xhs", "douyin"]
  };

  // Denied permission must not register scripts
  const deniedEnv = createFakeEnv({
    storage,
    grantedOrigins: ["https://www.xiaohongshu.com/*"],
    requestGrant: false
  });
  const before = await Config.getAuthorizationStatus(deniedEnv);
  assert.equal(before.needsAction, true);
  assert.deepEqual(before.missingOrigins, [
    "https://space.example.com/*",
    "https://www.douyin.com/*",
    "https://api.openai.com/*"
  ]);

  const deniedRes = await Config.authorizeConfiguredPermissions(deniedEnv);
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedEnv.scripts.length, 0);

  // Granted permission requests only missing origins and registers xhs + douyin scripts
  const grantedEnv = createFakeEnv({
    storage,
    grantedOrigins: ["https://www.xiaohongshu.com/*"],
    requestGrant: true
  });
  const okRes = await Config.authorizeConfiguredPermissions(grantedEnv);
  assert.equal(okRes.ok, true);
  assert.deepEqual(grantedEnv.requestedBatches, [
    [
      "https://space.example.com/*",
      "https://www.douyin.com/*",
      "https://api.openai.com/*"
    ]
  ]);
  assert.deepEqual(
    grantedEnv.scripts.map((s) => s.id),
    ["space-xhs", "space-douyin"]
  );

  const after = await Config.getAuthorizationStatus(grantedEnv);
  assert.equal(after.needsAction, false);
});
