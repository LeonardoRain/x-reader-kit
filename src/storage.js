(function (root) {
  const STORAGE_KEY = "x_alias_entries_v1";
  const INIT_FLAG_KEY = "x_alias_initialized_v1";
  const SETTINGS_KEY = "x_reader_settings_v1";
  const HOT_POSTS_KEY = "x_reader_hot_posts_v1";
  const PROFILE_META_KEY = "x_reader_profile_meta_v1";
  const MAX_LABEL_LENGTH = 40;
  const MAX_NOTE_LENGTH = 200;
  const MAX_HOT_POSTS = 60;

  const DEFAULT_SETTINGS = {
    enableAliasBadges: true,
    enableTranslate: true,
    enableNotionClip: true,
    enableCleanSidebar: true,
    enableAdFilter: true,
    enableVelocity: true,
    enableProfileInsights: true,
    enableCommentFilter: true,
    enableHotPostCapture: true,
    primaryColumnWidthPercent: 150,
    translateProvider: "google",
    aiBaseUrl: "https://api.openai.com/v1",
    aiModel: "gpt-4o-mini",
    aiApiKey: "",
    notionToken: "",
    notionTargetId: "",
    notionParentType: "page",
    notionTitleProp: "Name",
    notionSummaryProp: "",
    notionUrlProp: ""
  };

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

  function sanitizeSettings(raw) {
    const res = { ...DEFAULT_SETTINGS };
    if (!raw || typeof raw !== "object") return res;
    const boolKeys = [
      "enableAliasBadges",
      "enableTranslate",
      "enableNotionClip",
      "enableCleanSidebar",
      "enableAdFilter",
      "enableVelocity",
      "enableProfileInsights",
      "enableCommentFilter",
      "enableHotPostCapture"
    ];
    for (const key of boolKeys) {
      if (typeof raw[key] === "boolean") {
        res[key] = raw[key];
      }
    }
    const width = raw.primaryColumnWidthPercent;
    if (Number.isInteger(width) && width >= 100 && width <= 200) {
      res.primaryColumnWidthPercent = width;
    }
    if (raw.translateProvider === "google" || raw.translateProvider === "ai") {
      res.translateProvider = raw.translateProvider;
    }
    if (typeof raw.aiBaseUrl === "string" && raw.aiBaseUrl.trim()) {
      res.aiBaseUrl = raw.aiBaseUrl.trim().slice(0, 200);
    }
    if (typeof raw.aiModel === "string" && raw.aiModel.trim()) {
      res.aiModel = raw.aiModel.trim().slice(0, 80);
    }
    if (typeof raw.aiApiKey === "string") {
      res.aiApiKey = raw.aiApiKey.trim().slice(0, 256);
    }
    if (typeof raw.notionToken === "string") {
      res.notionToken = raw.notionToken.trim().slice(0, 256);
    }
    if (typeof raw.notionTargetId === "string") {
      res.notionTargetId = raw.notionTargetId.trim().slice(0, 256);
    }
    if (raw.notionParentType === "page" || raw.notionParentType === "database") {
      res.notionParentType = raw.notionParentType;
    }
    if (typeof raw.notionTitleProp === "string" && raw.notionTitleProp.trim()) {
      res.notionTitleProp = raw.notionTitleProp.trim().slice(0, 60);
    }
    if (typeof raw.notionSummaryProp === "string") {
      res.notionSummaryProp = raw.notionSummaryProp.trim().slice(0, 60);
    }
    if (typeof raw.notionUrlProp === "string") {
      res.notionUrlProp = raw.notionUrlProp.trim().slice(0, 60);
    }
    return res;
  }

  async function loadSettings() {
    if (!hasChromeStorage()) return { ...DEFAULT_SETTINGS };
    const stored = await chrome.storage.local.get([SETTINGS_KEY]);
    return sanitizeSettings(stored[SETTINGS_KEY]);
  }

  async function saveSettings(partial) {
    const current = await loadSettings();
    const next = sanitizeSettings({ ...current, ...partial });
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    }
    return next;
  }

  function mergeHotPosts(existingList, incomingPosts, maxItems = MAX_HOT_POSTS) {
    const byUrl = new Map();
    for (const item of Array.isArray(existingList) ? existingList : []) {
      if (item && item.url) byUrl.set(item.url, item);
    }
    for (const post of Array.isArray(incomingPosts) ? incomingPosts : []) {
      if (!post || !post.url || !Number.isFinite(post.perHour)) continue;
      const prev = byUrl.get(post.url);
      if (!prev || post.views >= prev.views || post.perHour > prev.perHour) {
        byUrl.set(post.url, {
          url: String(post.url),
          handle: normalizeHandle(post.handle || ""),
          authorName: String(post.authorName || "").slice(0, 60),
          text: String(post.text || "").slice(0, 180),
          views: Math.round(post.views || 0),
          perHour: Math.round(post.perHour || 0),
          level: post.level || "warm",
          seenAt: post.seenAt || Date.now()
        });
      }
    }
    return Array.from(byUrl.values())
      .sort((a, b) => b.seenAt - a.seenAt)
      .slice(0, maxItems);
  }

  async function loadHotPosts() {
    if (!hasChromeStorage()) return [];
    const stored = await chrome.storage.local.get([HOT_POSTS_KEY]);
    return Array.isArray(stored[HOT_POSTS_KEY]) ? stored[HOT_POSTS_KEY] : [];
  }

  async function saveHotPosts(posts) {
    const clean = mergeHotPosts([], posts, MAX_HOT_POSTS);
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [HOT_POSTS_KEY]: clean });
    }
    return clean;
  }

  async function clearHotPosts() {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [HOT_POSTS_KEY]: [] });
    }
    return [];
  }

  function getPresetMeta() {
    if (root.XAliasPresets && root.XAliasPresets.PRESET_META) {
      return root.XAliasPresets.PRESET_META;
    }
    return {};
  }

  async function loadProfileMeta() {
    const base = { ...getPresetMeta() };
    if (!hasChromeStorage()) return base;
    const stored = await chrome.storage.local.get([PROFILE_META_KEY]);
    const saved = stored[PROFILE_META_KEY] && typeof stored[PROFILE_META_KEY] === "object"
      ? stored[PROFILE_META_KEY]
      : {};
    return { ...base, ...saved };
  }

  async function upsertProfileMeta(handle, meta) {
    const norm = normalizeHandle(handle);
    if (!norm || !meta || typeof meta !== "object") return loadProfileMeta();
    const current = await loadProfileMeta();
    const prev = current[norm] || {};
    const nextEntry = {
      followers: meta.followers || prev.followers || "",
      following: meta.following || prev.following || "",
      joined: meta.joined || prev.joined || "",
      bio: typeof meta.bio === "string" && meta.bio ? meta.bio.slice(0, 160) : (prev.bio || ""),
      medianViews: Number.isFinite(meta.medianViews) && meta.medianViews > 0 ? meta.medianViews : (prev.medianViews || 0),
      updatedAt: Date.now()
    };
    const updated = { ...current, [norm]: nextEntry };
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [PROFILE_META_KEY]: updated });
    }
    return updated;
  }

  const api = {
    STORAGE_KEY,
    INIT_FLAG_KEY,
    SETTINGS_KEY,
    HOT_POSTS_KEY,
    PROFILE_META_KEY,
    DEFAULT_SETTINGS,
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
    parseImportedJson,
    sanitizeSettings,
    loadSettings,
    saveSettings,
    mergeHotPosts,
    loadHotPosts,
    saveHotPosts,
    clearHotPosts,
    loadProfileMeta,
    upsertProfileMeta
  };

  root.XAliasStorage = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
