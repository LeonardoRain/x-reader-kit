(function () {
  const { CATEGORIES } = globalThis.XAliasPresets;
  const Storage = globalThis.XAliasStorage;

  const els = {
    totalCount: document.getElementById("totalCount"),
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
    fileImport: document.getElementById("fileImport")
  };

  let aliasMap = {};

  function showStatus(msg, isError = false) {
    els.statusMsg.textContent = msg;
    els.statusMsg.classList.toggle("error", isError);
    if (msg) {
      window.setTimeout(() => {
        if (els.statusMsg.textContent === msg) {
          els.statusMsg.textContent = "";
          els.statusMsg.classList.remove("error");
        }
      }, 3000);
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

  function renderList() {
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
        renderList();
        showStatus(`已删除 @${handle} 的备注`);
      });

      ops.appendChild(editBtn);
      ops.appendChild(delBtn);

      card.appendChild(main);
      card.appendChild(ops);
      els.aliasList.appendChild(card);
    }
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
      renderList();
      showStatus(`已保存 @${handle} → ${label}`);
    } catch (err) {
      showStatus(err.message || "保存失败", true);
    }
  }

  function handleExport() {
    const json = Storage.exportAliasesJson(aliasMap);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `x-reader-kit-aliases-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus("已导出 JSON 备份文件");
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const incoming = Storage.parseImportedJson(text);
      const merged = Storage.mergeAliases(aliasMap, incoming, true);
      aliasMap = await Storage.saveAliases(merged);
      renderList();
      showStatus(`成功导入 ${Object.keys(incoming).length} 条备注`);
    } catch (err) {
      showStatus(err.message || "导入失败", true);
    } finally {
      els.fileImport.value = "";
    }
  }

  async function init() {
    populateCategorySelects();
    aliasMap = await Storage.loadAliases();
    renderList();

    els.btnSave.addEventListener("click", handleSave);
    els.inputLabel.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleSave();
    });
    els.inputNote.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleSave();
    });
    els.inputSearch.addEventListener("input", renderList);
    els.filterCategory.addEventListener("change", renderList);
    els.btnExport.addEventListener("click", handleExport);
    els.btnImport.addEventListener("click", () => els.fileImport.click());
    els.fileImport.addEventListener("change", (e) => handleImportFile(e.target.files[0]));
    els.btnMergePresets.addEventListener("click", async () => {
      aliasMap = await Storage.mergePresetsIntoStorage(false);
      renderList();
      showStatus("已补全内置预置备注（已保留你的自定义修改）");
    });
  }

  init();
})();
