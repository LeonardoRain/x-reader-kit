(function () {
  const { CATEGORIES } = globalThis.XAliasPresets;
  const Storage = globalThis.XAliasStorage;
  const Metrics = globalThis.XReaderMetrics;
  const Config = globalThis.XReaderConfig;

  const els = {
    totalCount: document.getElementById("totalCount"),
    hotCount: document.getElementById("hotCount"),
    permissionBanner: document.getElementById("permissionBanner"),
    permissionBannerTitle: document.getElementById("permissionBannerTitle"),
    permissionBannerDesc: document.getElementById("permissionBannerDesc"),
    permissionBannerStatus: document.getElementById("permissionBannerStatus"),
    btnAuthorizeAll: document.getElementById("btnAuthorizeAll"),
    inputHandle: document.getElementById("inputHandle"),
    inputLabel: document.getElementById("inputLabel"),
    selectCategory: document.getElementById("selectCategory"),
    inputNote: document.getElementById("inputNote"),
    btnSave: document.getElementById("btnSave"),
    statusMsg: document.getElementById("statusMsg"),
    inputSearch: document.getElementById("inputSearch"),
    filterCategory: document.getElementById("filterCategory"),
    aliasList: document.getElementById("aliasList"),
    btnExport: document.getElementById("btnExport"),
    btnImport: document.getElementById("btnImport"),
    btnMergePresets: document.getElementById("btnMergePresets"),
    fileImport: document.getElementById("fileImport"),
    hotSort: document.getElementById("hotSort"),
    btnClearHot: document.getElementById("btnClearHot"),
    hotList: document.getElementById("hotList"),
    primaryColumnWidthForm: document.getElementById("primaryColumnWidthForm"),
    inputPrimaryColumnWidth: document.getElementById("inputPrimaryColumnWidth"),
    primaryColumnWidthStatus: document.getElementById("primaryColumnWidthStatus"),
    toggleAliasBadges: document.getElementById("toggleAliasBadges"),
    toggleTranslate: document.getElementById("toggleTranslate"),
    toggleCleanSidebar: document.getElementById("toggleCleanSidebar"),
    toggleAdFilter: document.getElementById("toggleAdFilter"),
    toggleNotionClip: document.getElementById("toggleNotionClip"),
    toggleVelocity: document.getElementById("toggleVelocity"),
    toggleProfileInsights: document.getElementById("toggleProfileInsights"),
    toggleCommentFilter: document.getElementById("toggleCommentFilter"),
    toggleHotPostCapture: document.getElementById("toggleHotPostCapture"),
    selectTranslateProvider: document.getElementById("selectTranslateProvider"),
    aiConfigFields: document.getElementById("aiConfigFields"),
    inputAiBaseUrl: document.getElementById("inputAiBaseUrl"),
    inputAiModel: document.getElementById("inputAiModel"),
    inputAiApiKey: document.getElementById("inputAiApiKey"),
    btnSaveTranslateConfig: document.getElementById("btnSaveTranslateConfig"),
    translateConfigStatus: document.getElementById("translateConfigStatus"),
    selectNotionParentType: document.getElementById("selectNotionParentType"),
    notionDbFields: document.getElementById("notionDbFields"),
    inputNotionToken: document.getElementById("inputNotionToken"),
    inputNotionTargetId: document.getElementById("inputNotionTargetId"),
    inputNotionTitleProp: document.getElementById("inputNotionTitleProp"),
    inputNotionSummaryProp: document.getElementById("inputNotionSummaryProp"),
    inputNotionUrlProp: document.getElementById("inputNotionUrlProp"),
    btnSaveNotionConfig: document.getElementById("btnSaveNotionConfig"),
    notionConfigStatus: document.getElementById("notionConfigStatus"),
    chkExportSecrets: document.getElementById("chkExportSecrets"),
    btnExportFullConfig: document.getElementById("btnExportFullConfig"),
    btnImportFullConfig: document.getElementById("btnImportFullConfig"),
    btnReloadLocalConfig: document.getElementById("btnReloadLocalConfig"),
    configSyncStatus: document.getElementById("configSyncStatus")
  };

  const AI_TRANSLATE_PRESETS = {
    gemini: {
      name: "Gemini 免费",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.5-flash-lite"
    },
    zhipu: {
      name: "智谱免费",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4-flash"
    },
    groq: {
      name: "Groq 免费",
      baseUrl: "https://api.groq.com/openai/v1",
      model: "llama-3.3-70b-versatile"
    }
  };

  let aliasMap = {};
  let hotPosts = [];
  let settings = { ...Storage.DEFAULT_SETTINGS };
  let bannerHideTimer = null;

  function setStatusText(el, msg, isError = false) {
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("error", isError);
  }

  function showStatus(msg, isError = false) {
    setStatusText(els.statusMsg, msg, isError);
    if (msg) {
      window.setTimeout(() => {
        if (els.statusMsg.textContent === msg) {
          els.statusMsg.textContent = "";
          els.statusMsg.classList.remove("error");
        }
      }, 3000);
    }
  }

  async function refreshPermissionBanner() {
    if (!Config || !els.permissionBanner) return;
    if (bannerHideTimer) {
      window.clearTimeout(bannerHideTimer);
      bannerHideTimer = null;
    }
    const status = await Config.getAuthorizationStatus();
    if (!status.needsAction) {
      els.permissionBanner.hidden = true;
      setStatusText(els.permissionBannerStatus, "");
      return;
    }

    const parts = [];
    if (status.missingOrigins.length > 0) {
      parts.push(`${status.missingOrigins.length} 项网站权限`);
    }
    if (status.missingScripts.length > 0) {
      parts.push(`${status.missingScripts.length} 个平台取材脚本`);
    }
    els.permissionBannerTitle.textContent = "已同步配置，待一键授权启用";
    els.permissionBannerDesc.textContent = `需要启用 ${parts.join("和")}，点击右侧按钮一次生效。`;
    els.btnAuthorizeAll.disabled = false;
    els.btnAuthorizeAll.hidden = false;
    setStatusText(els.permissionBannerStatus, "");
    els.permissionBanner.hidden = false;
  }

  async function handleAuthorizeAll() {
    if (!Config) return;
    els.btnAuthorizeAll.disabled = true;
    try {
      const res = await Config.authorizeConfiguredPermissions();
      if (!res.ok) {
        setStatusText(els.permissionBannerStatus, res.error || "授权未完成，请重试", true);
        els.btnAuthorizeAll.disabled = false;
        return;
      }
      els.permissionBannerTitle.textContent = "✓ 已完成授权并启用脚本";
      els.permissionBannerDesc.textContent = "刷新已打开的对应网站页面即可使用。";
      els.btnAuthorizeAll.hidden = true;
      setStatusText(els.permissionBannerStatus, "");
      setStatusText(els.configSyncStatus, "✓ 已完成网站授权与脚本注册");
      bannerHideTimer = window.setTimeout(() => {
        refreshPermissionBanner().catch(() => {});
      }, 1800);
    } catch (err) {
      setStatusText(els.permissionBannerStatus, err.message || "授权失败", true);
      els.btnAuthorizeAll.disabled = false;
    }
  }

  function initTabs() {
    const buttons = document.querySelectorAll(".tab-btn");
    const panels = document.querySelectorAll(".tab-panel");
    for (const btn of buttons) {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        for (const b of buttons) b.classList.toggle("active", b === btn);
        for (const p of panels) p.classList.toggle("active", p.id === `panel-${target}`);
      });
    }
  }

  function populateCategorySelects() {
    for (const cat of Object.values(CATEGORIES)) {
      const opt1 = document.createElement("option");
      opt1.value = cat.id;
      opt1.textContent = cat.name;
      els.selectCategory.appendChild(opt1);

      const opt2 = document.createElement("option");
      opt2.value = cat.id;
      opt2.textContent = cat.name;
      els.filterCategory.appendChild(opt2);
    }
    els.selectCategory.value = "custom";
  }

  function renderAliasList() {
    const query = els.inputSearch.value.trim().toLowerCase();
    const catFilter = els.filterCategory.value;

    const entries = Object.entries(aliasMap);
    els.totalCount.textContent = `${entries.length} 条备注`;

    const filtered = entries.filter(([handle, item]) => {
      if (catFilter !== "all" && item.category !== catFilter) return false;
      if (!query) return true;
      return (
        handle.includes(query) ||
        item.label.toLowerCase().includes(query) ||
        (item.note || "").toLowerCase().includes(query)
      );
    });

    filtered.sort((a, b) => a[0].localeCompare(b[0]));
    els.aliasList.textContent = "";

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "没有匹配的备注条目";
      els.aliasList.appendChild(empty);
      return;
    }

    for (const [handle, item] of filtered) {
      const card = document.createElement("div");
      card.className = "alias-item";

      const main = document.createElement("div");
      main.className = "alias-main";

      const top = document.createElement("div");
      top.className = "alias-top";

      const handleLink = document.createElement("a");
      handleLink.className = "alias-handle";
      handleLink.href = `https://x.com/${handle}`;
      handleLink.target = "_blank";
      handleLink.rel = "noopener noreferrer";
      handleLink.textContent = `@${handle}`;

      const color = (CATEGORIES[item.category] || CATEGORIES.custom).color;
      const pill = document.createElement("span");
      pill.className = `alias-pill pill-${color}`;
      pill.textContent = item.label;

      top.appendChild(handleLink);
      top.appendChild(pill);
      main.appendChild(top);

      if (item.note) {
        const note = document.createElement("div");
        note.className = "alias-note";
        note.textContent = item.note;
        main.appendChild(note);
      }

      const ops = document.createElement("div");
      ops.className = "alias-ops";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "mini-btn";
      editBtn.textContent = "编辑";
      editBtn.addEventListener("click", () => {
        els.inputHandle.value = `@${handle}`;
        els.inputLabel.value = item.label;
        els.selectCategory.value = item.category;
        els.inputNote.value = item.note || "";
        els.inputLabel.focus();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "mini-btn danger";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", async () => {
        aliasMap = await Storage.removeAlias(handle);
        renderAliasList();
        showStatus(`已删除 @${handle} 的备注`);
      });

      ops.appendChild(editBtn);
      ops.appendChild(delBtn);

      card.appendChild(main);
      card.appendChild(ops);
      els.aliasList.appendChild(card);
    }
  }

  function renderHotList() {
    els.hotCount.textContent = String(hotPosts.length);
    els.hotList.textContent = "";

    if (hotPosts.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "暂未采集到高流速热帖（刷 X 时遇到 ≥1K/h 的帖子会自动记在这里）";
      els.hotList.appendChild(empty);
      return;
    }

    const sortKey = els.hotSort.value;
    const sorted = [...hotPosts].sort((a, b) => (b[sortKey] || 0) - (a[sortKey] || 0));

    for (const post of sorted) {
      const card = document.createElement("a");
      card.className = "hot-item";
      card.href = post.url;
      card.target = "_blank";
      card.rel = "noopener noreferrer";

      const meta = document.createElement("div");
      meta.className = "hot-meta";

      const author = document.createElement("span");
      author.className = "hot-author";
      const alias = aliasMap[post.handle];
      author.textContent = alias
        ? `@${post.handle} · ${alias.label}`
        : `${post.authorName || `@${post.handle}`}`;

      const badges = document.createElement("span");
      badges.className = "hot-badges";

      const vel = document.createElement("span");
      vel.className = `hot-vel ${post.level === "hot" ? "hot" : ""}`;
      vel.textContent = `🔥 ${Metrics.formatCompactNumber(post.perHour)}/h`;

      const views = document.createElement("span");
      views.className = "hot-views";
      views.textContent = `${Metrics.formatCompactNumber(post.views)} 浏览`;

      badges.appendChild(vel);
      badges.appendChild(views);
      meta.appendChild(author);
      meta.appendChild(badges);

      const text = document.createElement("div");
      text.className = "hot-text";
      text.textContent = post.text || "(无文字内容)";

      card.appendChild(meta);
      card.appendChild(text);
      els.hotList.appendChild(card);
    }
  }

  function renderSettings() {
    els.inputPrimaryColumnWidth.value = settings.primaryColumnWidthPercent;
    els.toggleAliasBadges.checked = settings.enableAliasBadges;
    els.toggleTranslate.checked = settings.enableTranslate;
    els.toggleCleanSidebar.checked = settings.enableCleanSidebar;
    els.toggleAdFilter.checked = settings.enableAdFilter;
    els.toggleNotionClip.checked = settings.enableNotionClip;
    els.toggleVelocity.checked = settings.enableVelocity;
    els.toggleProfileInsights.checked = settings.enableProfileInsights;
    els.toggleCommentFilter.checked = settings.enableCommentFilter;
    els.toggleHotPostCapture.checked = settings.enableHotPostCapture;

    els.selectTranslateProvider.value = settings.translateProvider || "google";
    els.inputAiBaseUrl.value = settings.aiBaseUrl || "https://api.openai.com/v1";
    els.inputAiModel.value = settings.aiModel || "gpt-4o-mini";
    els.inputAiApiKey.value = settings.aiApiKey || "";
    els.aiConfigFields.hidden = els.selectTranslateProvider.value !== "ai";

    els.selectNotionParentType.value = settings.notionParentType || "page";
    els.inputNotionToken.value = settings.notionToken || "";
    els.inputNotionTargetId.value = settings.notionTargetId || "";
    els.inputNotionTitleProp.value = settings.notionTitleProp || "Name";
    els.inputNotionSummaryProp.value = settings.notionSummaryProp || "";
    els.inputNotionUrlProp.value = settings.notionUrlProp || "";
    els.notionDbFields.hidden = els.selectNotionParentType.value !== "database";
  }

  async function bindSettingToggle(el, key) {
    el.addEventListener("change", async () => {
      settings = await Storage.saveSettings({ [key]: el.checked });
    });
  }

  async function handleSave() {
    try {
      const handle = Storage.normalizeHandle(els.inputHandle.value);
      if (!handle) {
        showStatus("请输入合法的 X 用户名（如 sama 或 @sama）", true);
        els.inputHandle.focus();
        return;
      }
      const label = els.inputLabel.value.trim();
      if (!label) {
        showStatus("请输入备注标签", true);
        els.inputLabel.focus();
        return;
      }
      aliasMap = await Storage.upsertAlias(handle, {
        label,
        category: els.selectCategory.value,
        note: els.inputNote.value.trim()
      });
      els.inputHandle.value = "";
      els.inputLabel.value = "";
      els.inputNote.value = "";
      renderAliasList();
      renderHotList();
      showStatus(`已保存 @${handle} → ${label}`);
    } catch (err) {
      showStatus(err.message || "保存失败", true);
    }
  }

  function downloadJsonFile(filename, json) {
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExport() {
    const json = Storage.exportAliasesJson(aliasMap);
    downloadJsonFile(`x-reader-kit-aliases-${new Date().toISOString().slice(0, 10)}.json`, json);
    showStatus("已导出备注 JSON 备份（不含令牌）");
  }

  async function handleExportFullConfig() {
    if (!Config) return;
    try {
      const includeSecrets = Boolean(els.chkExportSecrets?.checked);
      let space = { origin: "", token: "", sites: [] };
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        const stored = await chrome.storage.local.get(["spaceOrigin", "spaceToken", "spaceSites"]);
        space = {
          origin: stored.spaceOrigin || "",
          token: stored.spaceToken || "",
          sites: stored.spaceSites || []
        };
      }
      const json = Config.exportConfigJson({
        settings,
        spaceseven: space,
        aliases: aliasMap,
        includeSecrets
      });
      const filename = includeSecrets
        ? "local.config.json"
        : `x-reader-kit-config-no-secrets-${new Date().toISOString().slice(0, 10)}.json`;
      downloadJsonFile(filename, json);
      setStatusText(
        els.configSyncStatus,
        includeSecrets
          ? "已导出 local.config.json，放到项目根目录即可跨浏览器自动初始化"
          : "已导出脱敏配置 JSON（不含令牌与 API Key）"
      );
    } catch (err) {
      setStatusText(els.configSyncStatus, err.message || "导出配置失败", true);
    }
  }

  async function reloadAllViews() {
    [aliasMap, hotPosts, settings] = await Promise.all([
      Storage.loadAliases(),
      Storage.loadHotPosts(),
      Storage.loadSettings()
    ]);
    renderAliasList();
    renderHotList();
    renderSettings();
    await globalThis.XReaderSpacePopup?.reload?.();
    await refreshPermissionBanner();
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      if (!Config) {
        const incoming = Storage.parseImportedJson(text);
        const merged = Storage.mergeAliases(aliasMap, incoming, true);
        aliasMap = await Storage.saveAliases(merged);
        renderAliasList();
        showStatus(`成功导入 ${Object.keys(incoming).length} 条备注`);
        return;
      }

      const parsed = Config.parseConfigJson(text);
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        await Config.applyParsedConfig(parsed);
        await reloadAllViews();
      } else {
        const merged = Config.computeMergedState(
          { settings, aliases: aliasMap },
          parsed
        );
        settings = merged.settings;
        if (merged.aliases) aliasMap = merged.aliases;
        renderAliasList();
        renderSettings();
      }

      if (parsed.kind === "aliases") {
        const msg = `成功导入 ${Object.keys(parsed.aliases).length} 条备注`;
        showStatus(msg);
        setStatusText(els.configSyncStatus, msg);
      } else {
        const importedParts = [];
        if (parsed.hasSettings) importedParts.push("功能设置");
        if (parsed.hasSpaceSeven) importedParts.push("SpaceSeven");
        if (parsed.hasAliases && parsed.aliases && Object.keys(parsed.aliases).length > 0) {
          importedParts.push(`${Object.keys(parsed.aliases).length} 条备注`);
        }
        const msg = `已导入配置（${importedParts.join(" / ") || "已更新"}）`;
        showStatus(msg);
        setStatusText(els.configSyncStatus, msg);
      }
    } catch (err) {
      const msg = err.message || "导入失败";
      showStatus(msg, true);
      setStatusText(els.configSyncStatus, msg, true);
    } finally {
      els.fileImport.value = "";
    }
  }

  async function handleReloadLocalConfig() {
    if (!Config) return;
    try {
      const res = await Config.bootstrapLocalConfig({ force: true });
      if (res.status === "missing") {
        setStatusText(els.configSyncStatus, "未在扩展根目录找到 local.config.json", true);
        return;
      }
      if (res.status === "invalid") {
        setStatusText(els.configSyncStatus, `local.config.json 格式错误：${res.error}`, true);
        return;
      }
      if (res.status === "applied") {
        await reloadAllViews();
        setStatusText(els.configSyncStatus, "✓ 已从 local.config.json 重载配置");
        return;
      }
      setStatusText(els.configSyncStatus, "当前环境不支持读取本地配置文件", true);
    } catch (err) {
      setStatusText(els.configSyncStatus, err.message || "重载本地配置失败", true);
    }
  }

  async function init() {
    globalThis.XReaderPopup = { refreshPermissionBanner };
    initTabs();
    populateCategorySelects();

    const bootResult = Config ? await Config.bootstrapLocalConfig().catch(() => null) : null;

    [aliasMap, hotPosts, settings] = await Promise.all([
      Storage.loadAliases(),
      Storage.loadHotPosts(),
      Storage.loadSettings()
    ]);

    renderAliasList();
    renderHotList();
    renderSettings();
    if (bootResult?.status === "applied") {
      await globalThis.XReaderSpacePopup?.reload?.();
      setStatusText(els.configSyncStatus, "✓ 已自动加载 local.config.json");
    } else if (bootResult?.status === "invalid") {
      setStatusText(els.configSyncStatus, `local.config.json 解析失败：${bootResult.error}`, true);
    }
    await refreshPermissionBanner();

    els.btnSave.addEventListener("click", handleSave);
    els.inputLabel.addEventListener("keydown", (e) => { if (e.key === "Enter") handleSave(); });
    els.inputNote.addEventListener("keydown", (e) => { if (e.key === "Enter") handleSave(); });
    els.inputSearch.addEventListener("input", renderAliasList);
    els.filterCategory.addEventListener("change", renderAliasList);
    els.btnExport.addEventListener("click", handleExport);
    els.btnImport.addEventListener("click", () => els.fileImport.click());
    els.fileImport.addEventListener("change", (e) => handleImportFile(e.target.files[0]));
    els.btnAuthorizeAll?.addEventListener("click", handleAuthorizeAll);
    els.btnExportFullConfig?.addEventListener("click", handleExportFullConfig);
    els.btnImportFullConfig?.addEventListener("click", () => els.fileImport.click());
    els.btnReloadLocalConfig?.addEventListener("click", handleReloadLocalConfig);
    els.btnMergePresets.addEventListener("click", async () => {
      aliasMap = await Storage.mergePresetsIntoStorage(false);
      renderAliasList();
      showStatus("已补全内置预置备注（已保留你的自定义修改）");
    });

    els.hotSort.addEventListener("change", renderHotList);
    els.btnClearHot.addEventListener("click", async () => {
      hotPosts = await Storage.clearHotPosts();
      renderHotList();
    });

    els.primaryColumnWidthForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.submitter;
      button.disabled = true;
      try {
        settings = await Storage.saveSettings({ primaryColumnWidthPercent: els.inputPrimaryColumnWidth.valueAsNumber });
        els.primaryColumnWidthStatus.textContent = `已保存 ${settings.primaryColumnWidthPercent}%`;
        els.primaryColumnWidthStatus.classList.remove("error");
      } catch {
        els.primaryColumnWidthStatus.textContent = "保存失败，请重试";
        els.primaryColumnWidthStatus.classList.add("error");
      } finally {
        button.disabled = false;
      }
    });

    bindSettingToggle(els.toggleAliasBadges, "enableAliasBadges");
    bindSettingToggle(els.toggleTranslate, "enableTranslate");
    bindSettingToggle(els.toggleCleanSidebar, "enableCleanSidebar");
    bindSettingToggle(els.toggleAdFilter, "enableAdFilter");
    bindSettingToggle(els.toggleNotionClip, "enableNotionClip");
    bindSettingToggle(els.toggleVelocity, "enableVelocity");
    bindSettingToggle(els.toggleProfileInsights, "enableProfileInsights");
    bindSettingToggle(els.toggleCommentFilter, "enableCommentFilter");
    bindSettingToggle(els.toggleHotPostCapture, "enableHotPostCapture");

    els.selectNotionParentType.addEventListener("change", () => {
      els.notionDbFields.hidden = els.selectNotionParentType.value !== "database";
    });

    els.btnSaveNotionConfig.addEventListener("click", async () => {
      const notionParentType = els.selectNotionParentType.value;
      const notionToken = els.inputNotionToken.value.trim();
      const notionTargetId = els.inputNotionTargetId.value.trim();
      const notionTitleProp = els.inputNotionTitleProp.value.trim() || "Name";
      const notionSummaryProp = els.inputNotionSummaryProp.value.trim();
      const notionUrlProp = els.inputNotionUrlProp.value.trim();

      if (!notionToken || !notionTargetId) {
        els.notionConfigStatus.textContent = "请同时填写 Token 和目标页面/数据库链接";
        els.notionConfigStatus.classList.add("error");
        return;
      }

      settings = await Storage.saveSettings({
        notionParentType,
        notionToken,
        notionTargetId,
        notionTitleProp,
        notionSummaryProp,
        notionUrlProp
      });
      els.notionConfigStatus.classList.remove("error");
      els.notionConfigStatus.textContent = "✓ Notion 配置已保存";
    });

    els.selectTranslateProvider.addEventListener("change", () => {
      els.aiConfigFields.hidden = els.selectTranslateProvider.value !== "ai";
    });

    for (const btn of document.querySelectorAll("[data-ai-preset]")) {
      btn.addEventListener("click", () => {
        const preset = AI_TRANSLATE_PRESETS[btn.dataset.aiPreset];
        if (!preset) return;
        els.selectTranslateProvider.value = "ai";
        els.aiConfigFields.hidden = false;
        els.inputAiBaseUrl.value = preset.baseUrl;
        els.inputAiModel.value = preset.model;
        els.translateConfigStatus.classList.remove("error");
        els.translateConfigStatus.textContent = `已填入 ${preset.name} 配置，粘贴 API Key 后点保存即可`;
        els.inputAiApiKey.focus();
      });
    }

    els.btnSaveTranslateConfig.addEventListener("click", async () => {
      const provider = els.selectTranslateProvider.value;
      const aiBaseUrl = els.inputAiBaseUrl.value.trim() || "https://api.openai.com/v1";
      const aiModel = els.inputAiModel.value.trim() || "gpt-4o-mini";
      const aiApiKey = els.inputAiApiKey.value.trim();

      if (provider === "ai" && !aiApiKey) {
        els.translateConfigStatus.textContent = "请先填写 API Key，或切回默认 Google 翻译";
        els.translateConfigStatus.classList.add("error");
        return;
      }

      if (provider === "ai" && typeof chrome !== "undefined" && chrome.permissions) {
        try {
          const origin = new URL(aiBaseUrl).origin + "/*";
          await chrome.permissions.request({ origins: [origin] });
        } catch {
          // Ignore invalid URL origin request; background fetch will report clearly
        }
      }

      settings = await Storage.saveSettings({
        translateProvider: provider,
        aiBaseUrl,
        aiModel,
        aiApiKey
      });
      els.translateConfigStatus.classList.remove("error");
      els.translateConfigStatus.textContent =
        provider === "ai" ? `已切换为 AI 精翻 (${aiModel})` : "已保存（默认 Google 免费翻译）";
      refreshPermissionBanner().catch(() => {});
    });
  }

  init();
})();
