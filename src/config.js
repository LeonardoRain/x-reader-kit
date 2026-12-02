(function (root) {
  const CONFIG_VERSION = 2;
  const LOCAL_CONFIG_PATH = "local.config.json";
  const LOCAL_CONFIG_SEEDED_KEY = "x_reader_local_config_seeded_v1";
  const LOCAL_CONFIG_META_KEY = "x_reader_local_config_meta_v1";
  const MAX_TOKEN_LENGTH = 512;

  function getStorage() {
    if (root.XAliasStorage) return root.XAliasStorage;
    if (typeof require === "function") return require("./storage.js");
    throw new Error("XAliasStorage is not loaded");
  }

  function getSpace() {
    if (root.XReaderSpace) return root.XReaderSpace;
    if (typeof require === "function") return require("./spaceseven.js");
    throw new Error("XReaderSpace is not loaded");
  }

  function getPresets() {
    if (root.XAliasPresets && root.XAliasPresets.PRESET_ALIASES) {
      return root.XAliasPresets.PRESET_ALIASES;
    }
    if (typeof require === "function") {
      return require("./presets.js").PRESET_ALIASES || {};
    }
    return {};
  }

  function sanitizeSpaceSevenConfig(raw, { strict = false } = {}) {
    const Space = getSpace();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { origin: "", token: "", sites: [] };
    }

    let origin = "";
    const rawOrigin = typeof raw.origin === "string" ? raw.origin.trim() : "";
    if (rawOrigin) {
      try {
        origin = Space.origin(rawOrigin);
      } catch (err) {
        if (strict) throw err;
        origin = "";
      }
    }

    const token = typeof raw.token === "string" ? raw.token.trim().slice(0, MAX_TOKEN_LENGTH) : "";
    const sites = [];
    const seen = new Set();
    if (Array.isArray(raw.sites)) {
      for (const site of raw.sites) {
        if (typeof site === "string" && Object.prototype.hasOwnProperty.call(Space.sites, site) && !seen.has(site)) {
          seen.add(site);
          sites.push(site);
        }
      }
    }
    return { origin, token, sites };
  }

  function buildConfigBundle({ settings, spaceseven, aliases, includeSecrets = true } = {}) {
    const Storage = getStorage();
    const cleanSettings = Storage.sanitizeSettings(settings);
    const cleanSpace = sanitizeSpaceSevenConfig(spaceseven, { strict: false });
    const cleanAliases = Storage.sanitizeAliasMap(aliases || {});

    if (!includeSecrets) {
      cleanSettings.aiApiKey = "";
      cleanSettings.notionToken = "";
      cleanSpace.token = "";
    }

    return {
      version: CONFIG_VERSION,
      exportedAt: new Date().toISOString(),
      includeSecrets: Boolean(includeSecrets),
      settings: cleanSettings,
      spaceseven: cleanSpace,
      aliases: cleanAliases
    };
  }

  function exportConfigJson(input) {
    return JSON.stringify(buildConfigBundle(input), null, 2);
  }

  function sanitizeSettingsPatch(rawSettings) {
    const Storage = getStorage();
    const knownKeys = Object.keys(Storage.DEFAULT_SETTINGS);
    const presentKeys = knownKeys.filter((k) => Object.prototype.hasOwnProperty.call(rawSettings, k));
    const merged = Storage.sanitizeSettings({ ...Storage.DEFAULT_SETTINGS, ...rawSettings });
    const patch = {};
    for (const key of presentKeys) {
      patch[key] = merged[key];
    }
    return patch;
  }

  function parseConfigJson(jsonText) {
    const Storage = getStorage();
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error("JSON 格式解析失败，请检查文件内容");
    }

    const isObject = Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
    const hasSettingsObj = isObject && parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings);
    const hasSpaceObj = isObject && parsed.spaceseven && typeof parsed.spaceseven === "object" && !Array.isArray(parsed.spaceseven);
    const isV2 = isObject && Number(parsed.version) >= CONFIG_VERSION;

    if (hasSettingsObj || hasSpaceObj || isV2) {
      const settingsPatch = hasSettingsObj ? sanitizeSettingsPatch(parsed.settings) : null;
      const hasSettings = Boolean(settingsPatch && Object.keys(settingsPatch).length > 0);
      const hasSpaceSeven = Boolean(hasSpaceObj);
      const hasSpaceSites = Boolean(hasSpaceSeven && Array.isArray(parsed.spaceseven.sites));
      const spaceseven = hasSpaceSeven ? sanitizeSpaceSevenConfig(parsed.spaceseven, { strict: true }) : null;
      const hasAliases = Boolean(
        isObject && parsed.aliases && typeof parsed.aliases === "object" && !Array.isArray(parsed.aliases)
      );
      const aliases = hasAliases ? Storage.sanitizeAliasMap(parsed.aliases) : null;

      if (!hasSettings && !hasSpaceSeven && !(hasAliases && Object.keys(aliases).length > 0)) {
        throw new Error("未在 JSON 中找到有效的配置或备注");
      }

      return {
        kind: "full",
        hasSettings,
        settingsPatch,
        hasSpaceSeven,
        spaceseven,
        hasSpaceSites,
        hasAliases,
        aliases
      };
    }

    const aliases = Storage.parseImportedJson(jsonText);
    return {
      kind: "aliases",
      hasSettings: false,
      settingsPatch: null,
      hasSpaceSeven: false,
      spaceseven: null,
      hasSpaceSites: false,
      hasAliases: true,
      aliases
    };
  }

  function computeMergedState(current = {}, parsed, presets = getPresets()) {
    const Storage = getStorage();
    const curSettings = Storage.sanitizeSettings(current.settings);

    let nextSettings = curSettings;
    if (parsed && parsed.hasSettings && parsed.settingsPatch) {
      const merged = { ...curSettings, ...parsed.settingsPatch };
      if (!parsed.settingsPatch.aiApiKey && curSettings.aiApiKey) {
        merged.aiApiKey = curSettings.aiApiKey;
      }
      if (!parsed.settingsPatch.notionToken && curSettings.notionToken) {
        merged.notionToken = curSettings.notionToken;
      }
      nextSettings = Storage.sanitizeSettings(merged);
    }

    const curSpace = sanitizeSpaceSevenConfig(
      {
        origin: current.spaceOrigin || "",
        token: current.spaceToken || "",
        sites: current.spaceSites || []
      },
      { strict: false }
    );

    let nextSpace = curSpace;
    if (parsed && parsed.hasSpaceSeven && parsed.spaceseven) {
      const nextOrigin = parsed.spaceseven.origin || curSpace.origin;
      let nextToken = "";
      if (parsed.spaceseven.token) {
        nextToken = parsed.spaceseven.token;
      } else if (nextOrigin && nextOrigin === curSpace.origin) {
        // Security boundary: never carry an old SpaceSeven token across to a different origin.
        nextToken = curSpace.token;
      }
      const nextSites = parsed.hasSpaceSites ? parsed.spaceseven.sites : curSpace.sites;
      nextSpace = { origin: nextOrigin, token: nextToken, sites: nextSites };
    }

    let nextAliases = null;
    if (parsed && parsed.hasAliases && parsed.aliases && Object.keys(parsed.aliases).length > 0) {
      const hasCurrentAliases = current.aliases && Object.keys(current.aliases).length > 0;
      const baseAliases = hasCurrentAliases ? current.aliases : presets || {};
      nextAliases = Storage.mergeAliases(baseAliases, parsed.aliases, true);
    }

    return {
      settings: nextSettings,
      spaceseven: nextSpace,
      aliases: nextAliases
    };
  }

  function getRequiredOrigins(settings, space) {
    const Storage = getStorage();
    const Space = getSpace();
    const cleanSettings = Storage.sanitizeSettings(settings);
    const cleanSpace = sanitizeSpaceSevenConfig(space, { strict: false });

    const origins = [];
    const seen = new Set();
    const addOrigin = (pattern) => {
      if (pattern && !seen.has(pattern)) {
        seen.add(pattern);
        origins.push(pattern);
      }
    };

    const siteIds = cleanSpace.sites.filter((site) => site !== "x");
    if (cleanSpace.origin && (cleanSpace.token || cleanSpace.sites.length > 0)) {
      addOrigin(cleanSpace.origin + "/*");
      for (const site of siteIds) {
        for (const pattern of Space.patterns(site)) {
          addOrigin(pattern);
        }
      }
    }

    if (cleanSettings.translateProvider === "ai" && cleanSettings.aiApiKey && cleanSettings.aiBaseUrl) {
      try {
        const parsedUrl = new URL(cleanSettings.aiBaseUrl);
        if (parsedUrl.protocol === "https:" && !parsedUrl.username && !parsedUrl.password) {
          addOrigin(parsedUrl.origin + "/*");
        }
      } catch {
        // Ignore invalid URL here; background translation will report it clearly.
      }
    }

    return { origins, siteIds };
  }

  function resolveEnv(env = {}) {
    const c = typeof chrome !== "undefined" ? chrome : {};
    return {
      storageLocal: env.storageLocal || (c.storage && c.storage.local) || null,
      permissions: env.permissions || c.permissions || null,
      scripting: env.scripting || c.scripting || null,
      getURL: env.getURL || (c.runtime && typeof c.runtime.getURL === "function" ? (p) => c.runtime.getURL(p) : null),
      fetch: env.fetch || (typeof fetch === "function" ? fetch : null)
    };
  }

  async function readLocalConfigFile(env = {}) {
    const resolved = resolveEnv(env);
    if (!resolved.getURL || !resolved.fetch) {
      return { status: "missing" };
    }
    let res;
    try {
      res = await resolved.fetch(resolved.getURL(LOCAL_CONFIG_PATH));
    } catch {
      return { status: "missing" };
    }
    if (!res || !res.ok) {
      return { status: "missing" };
    }
    const text = await res.text();
    try {
      const parsed = parseConfigJson(text);
      return { status: "ok", parsed };
    } catch (err) {
      return { status: "invalid", error: err.message || "local.config.json 解析失败" };
    }
  }

  async function hasAllPermissions(permissionsApi, origins) {
    if (!origins.length) return true;
    if (!permissionsApi || typeof permissionsApi.contains !== "function") return false;
    for (const originPattern of origins) {
      const granted = await permissionsApi.contains({ origins: [originPattern] });
      if (!granted) return false;
    }
    return true;
  }

  async function applyParsedConfig(parsed, env = {}) {
    const Storage = getStorage();
    const Space = getSpace();
    const resolved = resolveEnv(env);
    if (!resolved.storageLocal) {
      throw new Error("chrome.storage.local 不可用");
    }

    const stored = await resolved.storageLocal.get([
      Storage.STORAGE_KEY,
      Storage.INIT_FLAG_KEY,
      Storage.SETTINGS_KEY,
      "spaceOrigin",
      "spaceToken",
      "spaceSites"
    ]);

    const currentAliases = stored[Storage.INIT_FLAG_KEY]
      ? Storage.sanitizeAliasMap(stored[Storage.STORAGE_KEY] || {})
      : Storage.sanitizeAliasMap(getPresets());

    const merged = computeMergedState(
      {
        settings: stored[Storage.SETTINGS_KEY],
        spaceOrigin: stored.spaceOrigin,
        spaceToken: stored.spaceToken,
        spaceSites: stored.spaceSites,
        aliases: currentAliases
      },
      parsed,
      getPresets()
    );

    const payload = {};
    if (parsed.hasSettings) {
      payload[Storage.SETTINGS_KEY] = merged.settings;
    }
    if (parsed.hasSpaceSeven) {
      payload.spaceOrigin = merged.spaceseven.origin;
      payload.spaceToken = merged.spaceseven.token;
      payload.spaceSites = merged.spaceseven.sites;
    }
    if (merged.aliases) {
      payload[Storage.STORAGE_KEY] = merged.aliases;
      payload[Storage.INIT_FLAG_KEY] = true;
    }

    if (Object.keys(payload).length > 0 && typeof resolved.storageLocal.set === "function") {
      await resolved.storageLocal.set(payload);
    }

    if (parsed.hasSpaceSeven && resolved.scripting) {
      const required = getRequiredOrigins(merged.settings, merged.spaceseven);
      const canSync = await hasAllPermissions(resolved.permissions, required.origins);
      if (canSync) {
        await Space.syncSiteScripts(resolved.scripting, merged.spaceseven.sites);
      }
    }

    return {
      appliedSettings: Boolean(parsed.hasSettings),
      appliedSpaceSeven: Boolean(parsed.hasSpaceSeven),
      appliedAliasesCount: parsed.hasAliases && parsed.aliases ? Object.keys(parsed.aliases).length : 0,
      state: merged
    };
  }

  async function bootstrapLocalConfig({ force = false } = {}, env = {}) {
    const Storage = getStorage();
    const resolved = resolveEnv(env);
    if (!resolved.storageLocal) {
      return { status: "skipped", reason: "no-storage" };
    }

    if (!force) {
      const existing = await resolved.storageLocal.get([
        LOCAL_CONFIG_SEEDED_KEY,
        Storage.SETTINGS_KEY,
        "spaceOrigin",
        "spaceToken"
      ]);
      if (
        existing[LOCAL_CONFIG_SEEDED_KEY] ||
        existing[Storage.SETTINGS_KEY] !== undefined ||
        existing.spaceOrigin ||
        existing.spaceToken
      ) {
        return { status: "skipped" };
      }
    }

    const fileResult = await readLocalConfigFile(resolved);
    if (fileResult.status !== "ok") {
      return fileResult;
    }

    const applied = await applyParsedConfig(fileResult.parsed, resolved);
    if (typeof resolved.storageLocal.set === "function") {
      await resolved.storageLocal.set({
        [LOCAL_CONFIG_SEEDED_KEY]: true,
        [LOCAL_CONFIG_META_KEY]: {
          seededAt: new Date().toISOString(),
          source: LOCAL_CONFIG_PATH
        }
      });
    }

    return { status: "applied", ...applied };
  }

  async function getAuthorizationStatus(env = {}) {
    const Storage = getStorage();
    const resolved = resolveEnv(env);
    if (!resolved.storageLocal) {
      return { origins: [], missingOrigins: [], siteIds: [], missingScripts: [], needsAction: false };
    }

    const stored = await resolved.storageLocal.get([
      Storage.SETTINGS_KEY,
      "spaceOrigin",
      "spaceToken",
      "spaceSites"
    ]);
    const required = getRequiredOrigins(stored[Storage.SETTINGS_KEY], {
      origin: stored.spaceOrigin,
      token: stored.spaceToken,
      sites: stored.spaceSites
    });

    const missingOrigins = [];
    if (required.origins.length > 0) {
      if (resolved.permissions && typeof resolved.permissions.contains === "function") {
        for (const originPattern of required.origins) {
          const granted = await resolved.permissions.contains({ origins: [originPattern] });
          if (!granted) missingOrigins.push(originPattern);
        }
      } else {
        missingOrigins.push(...required.origins);
      }
    }

    const missingScripts = [];
    if (required.siteIds.length > 0 && resolved.scripting && typeof resolved.scripting.getRegisteredContentScripts === "function") {
      const registered = await resolved.scripting.getRegisteredContentScripts();
      const registeredIds = new Set(registered.map((s) => s.id));
      for (const siteId of required.siteIds) {
        if (!registeredIds.has("space-" + siteId)) {
          missingScripts.push(siteId);
        }
      }
    }

    return {
      origins: required.origins,
      missingOrigins,
      siteIds: required.siteIds,
      missingScripts,
      needsAction: missingOrigins.length > 0 || missingScripts.length > 0
    };
  }

  async function authorizeConfiguredPermissions(env = {}) {
    const Storage = getStorage();
    const Space = getSpace();
    const resolved = resolveEnv(env);
    if (!resolved.storageLocal) {
      return { ok: false, error: "chrome.storage.local 不可用" };
    }

    const stored = await resolved.storageLocal.get([
      Storage.SETTINGS_KEY,
      "spaceOrigin",
      "spaceToken",
      "spaceSites"
    ]);
    const spaceConfig = sanitizeSpaceSevenConfig({
      origin: stored.spaceOrigin,
      token: stored.spaceToken,
      sites: stored.spaceSites
    });
    const status = await getAuthorizationStatus(resolved);

    if (status.missingOrigins.length > 0) {
      if (!resolved.permissions || typeof resolved.permissions.request !== "function") {
        return { ok: false, error: "当前环境不支持申请网站权限" };
      }
      const granted = await resolved.permissions.request({ origins: status.missingOrigins });
      if (!granted) {
        return { ok: false, error: "未获得所选网站的权限" };
      }
    }

    if (resolved.scripting && typeof resolved.scripting.getRegisteredContentScripts === "function") {
      await Space.syncSiteScripts(resolved.scripting, spaceConfig.sites);
    }

    return {
      ok: true,
      grantedOrigins: status.missingOrigins,
      registeredSites: status.siteIds
    };
  }

  const api = {
    CONFIG_VERSION,
    LOCAL_CONFIG_PATH,
    LOCAL_CONFIG_SEEDED_KEY,
    LOCAL_CONFIG_META_KEY,
    sanitizeSpaceSevenConfig,
    buildConfigBundle,
    exportConfigJson,
    parseConfigJson,
    computeMergedState,
    getRequiredOrigins,
    readLocalConfigFile,
    applyParsedConfig,
    bootstrapLocalConfig,
    getAuthorizationStatus,
    authorizeConfiguredPermissions
  };

  root.XReaderConfig = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
