(function (root) {
  const STORAGE_KEY = "x_alias_entries_v1";
  const INIT_FLAG_KEY = "x_alias_initialized_v1";
  const MAX_LABEL_LENGTH = 40;
  const MAX_NOTE_LENGTH = 200;

  const VALID_CATEGORIES = new Set([
    "ai-leaders",
    "ai-global",
    "ai-cn",
    "solo",
    "official",
    "custom"
  ]);

  function normalizeHandle(raw) {
    if (typeof raw !== "string") return "";
    const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
    if (!/^[a-z0-9_]{1,30}$/.test(cleaned)) return "";
    return cleaned;
  }

  function sanitizeEntry(entry) {
    if (!entry || typeof entry !== "object") return null;
    const label = typeof entry.label === "string" ? entry.label.trim().slice(0, MAX_LABEL_LENGTH) : "";
    if (!label) return null;
    const category = VALID_CATEGORIES.has(entry.category) ? entry.category : "custom";
    const note = typeof entry.note === "string" ? entry.note.trim().slice(0, MAX_NOTE_LENGTH) : "";
    return { label, category, note };
  }

  function sanitizeAliasMap(rawMap) {
    const result = {};
    if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) {
      return result;
    }
    for (const [key, val] of Object.entries(rawMap)) {
      const handle = normalizeHandle(key);
      if (!handle) continue;
      const sanitized = sanitizeEntry(val);
      if (sanitized) {
        result[handle] = sanitized;
      }
    }
    return result;
  }

  function mergeAliases(baseMap, incomingMap, overwriteExisting) {
    const merged = { ...sanitizeAliasMap(baseMap) };
    const incoming = sanitizeAliasMap(incomingMap);
    for (const [handle, entry] of Object.entries(incoming)) {
      if (overwriteExisting || !merged[handle]) {
        merged[handle] = entry;
      }
    }
    return merged;
  }

  function getPresets() {
    if (root.XAliasPresets && root.XAliasPresets.PRESET_ALIASES) {
      return root.XAliasPresets.PRESET_ALIASES;
    }
    return {};
  }

  function hasChromeStorage() {
    return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  }

  async function loadAliases() {
    if (!hasChromeStorage()) {
      return sanitizeAliasMap(getPresets());
    }
    const stored = await chrome.storage.local.get([STORAGE_KEY, INIT_FLAG_KEY]);
    if (!stored[INIT_FLAG_KEY]) {
      const initial = sanitizeAliasMap(getPresets());
      await chrome.storage.local.set({
        [STORAGE_KEY]: initial,
        [INIT_FLAG_KEY]: true
      });
      return initial;
    }
    return sanitizeAliasMap(stored[STORAGE_KEY] || {});
  }

  async function saveAliases(aliasMap) {
    const clean = sanitizeAliasMap(aliasMap);
    if (hasChromeStorage()) {
      await chrome.storage.local.set({
        [STORAGE_KEY]: clean,
        [INIT_FLAG_KEY]: true
      });
    }
    return clean;
  }

  async function upsertAlias(handle, entry) {
    const norm = normalizeHandle(handle);
    if (!norm) throw new Error("无效的 X 用户名");
    const cleanEntry = sanitizeEntry(entry);
    if (!cleanEntry) throw new Error("备注标签不能为空");
    const current = await loadAliases();
    const updated = { ...current, [norm]: cleanEntry };
    return saveAliases(updated);
  }

  async function removeAlias(handle) {
    const norm = normalizeHandle(handle);
    if (!norm) return loadAliases();
    const current = await loadAliases();
    const updated = { ...current };
    delete updated[norm];
    return saveAliases(updated);
  }

  async function mergePresetsIntoStorage(overwriteExisting = false) {
    const current = await loadAliases();
    const merged = mergeAliases(current, getPresets(), overwriteExisting);
    return saveAliases(merged);
  }

  function exportAliasesJson(aliasMap) {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        aliases: sanitizeAliasMap(aliasMap)
      },
      null,
      2
    );
  }

  function parseImportedJson(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error("JSON 格式解析失败，请检查文件内容");
    }
    const rawMap = parsed && typeof parsed === "object" && parsed.aliases ? parsed.aliases : parsed;
    const clean = sanitizeAliasMap(rawMap);
    const count = Object.keys(clean).length;
    if (count === 0) {
      throw new Error("未在 JSON 中找到有效的备注条目");
    }
    return clean;
  }

  const api = {
    STORAGE_KEY,
    INIT_FLAG_KEY,
    MAX_LABEL_LENGTH,
    MAX_NOTE_LENGTH,
    normalizeHandle,
    sanitizeEntry,
    sanitizeAliasMap,
    mergeAliases,
    loadAliases,
    saveAliases,
    upsertAlias,
    removeAlias,
    mergePresetsIntoStorage,
    exportAliasesJson,
    parseImportedJson
  };

  root.XAliasStorage = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
