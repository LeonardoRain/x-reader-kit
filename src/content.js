(function () {
  const { CATEGORIES } = globalThis.XAliasPresets;
  const Storage = globalThis.XAliasStorage;

  let aliasMap = {};
  let scheduled = false;
  let isMutating = false;

  function syncThemeClass() {
    const bg = window.getComputedStyle(document.body).backgroundColor || "";
    const match = bg.match(/\d+/g);
    if (!match || match.length < 3) return;
    const luminance = (Number(match[0]) * 299 + Number(match[1]) * 587 + Number(match[2]) * 114) / 1000;
    document.documentElement.classList.toggle("x-alias-dark", luminance < 128);
  }

  function extractHandleFromContainer(container) {
    // 1. Prefer profile anchor href="/handle" — immune to badge text and CSS ellipsis truncation
    const links = container.querySelectorAll('a[href^="/"]');
    for (const a of links) {
      const href = a.getAttribute("href") || "";
      if (/^\/[A-Za-z0-9_]{1,30}$/.test(href)) {
        return Storage.normalizeHandle(href.slice(1));
      }
    }
    // 2. Fallback (e.g. profile header [data-testid="UserName"] without anchor):
    //    only inspect leaf spans that do NOT belong to our own injected elements
    const spans = container.querySelectorAll("span");
    for (const span of spans) {
      if (span.closest("[data-x-alias-badge], [data-x-alias-add]")) continue;
      if (span.children.length === 0) {
        const text = (span.textContent || "").trim();
        if (/^@[A-Za-z0-9_]{1,30}$/.test(text)) {
          return Storage.normalizeHandle(text.slice(1));
        }
      }
    }
    return "";
  }

  function findInsertAnchor(container) {
    // Prefer attaching right after the leaf @handle span (excluding our own injected nodes)
    const spans = container.querySelectorAll("span");
    for (const span of spans) {
      if (span.closest("[data-x-alias-badge], [data-x-alias-add]")) continue;
      if (span.children.length === 0 && /^@[A-Za-z0-9_]{1,30}$/.test((span.textContent || "").trim())) {
        return span;
      }
    }
    return null;
  }

  function getCategoryColor(categoryId) {
    const cat = CATEGORIES[categoryId] || CATEGORIES.custom;
    return cat.color || "teal";
  }

  function createBadgeElement(handle, entry) {
    const badge = document.createElement("span");
    badge.className = `x-alias-badge x-alias-cat-${getCategoryColor(entry.category)}`;
    badge.dataset.xAliasBadge = handle;
    badge.textContent = entry.label;
    badge.title = entry.note ? `${entry.label} — ${entry.note}（点击编辑）` : `${entry.label}（点击编辑）`;
    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openEditorModal(handle);
    });
    return badge;
  }

  function createAddButton(handle) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "x-alias-add-btn";
    btn.dataset.xAliasAdd = handle;
    btn.textContent = "+ 备注";
    btn.title = `为 @${handle} 添加自定义身份标签`;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openEditorModal(handle);
    });
    return btn;
  }

  function findRowContainer(anchor, boundary) {
    let node = anchor ? anchor.parentElement : null;
    while (node && node !== boundary) {
      const cs = window.getComputedStyle(node);
      if (cs.display.includes("flex") && cs.flexDirection === "row") {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function renderContainer(container, mode) {
    const handle = extractHandleFromContainer(container);
    if (!handle) return;

    const entry = aliasMap[handle];
    const existingBadge = container.querySelector("[data-x-alias-badge]");
    const existingAdd = container.querySelector("[data-x-alias-add]");
    const existingRow = container.querySelector("[data-x-alias-profile-row]");

    if (entry) {
      if (existingAdd) existingAdd.remove();
      const expectedClass = `x-alias-badge x-alias-cat-${getCategoryColor(entry.category)}`;
      if (
        existingBadge &&
        existingBadge.dataset.xAliasBadge === handle &&
        existingBadge.textContent === entry.label &&
        existingBadge.className === expectedClass
      ) {
        return;
      }
      if (existingBadge) existingBadge.remove();
      if (existingRow) existingRow.remove();

      const badge = createBadgeElement(handle, entry);
      if (mode === "tweet") {
        // [data-testid="User-Name"] is already a flex-row (align-items: center)
        container.appendChild(badge);
      } else if (mode === "profile") {
        const row = document.createElement("div");
        row.className = "x-alias-profile-row";
        row.dataset.xAliasProfileRow = handle;
        badge.style.marginLeft = "0";
        row.appendChild(badge);
        container.appendChild(row);
      } else {
        const anchor = findInsertAnchor(container);
        const rowContainer = findRowContainer(anchor, container);
        if (rowContainer) {
          rowContainer.appendChild(badge);
        } else {
          container.appendChild(badge);
        }
      }
    } else {
      if (existingBadge) existingBadge.remove();
      if (existingRow && !existingAdd) existingRow.remove();
      if (mode === "profile") {
        if (existingAdd && existingAdd.dataset.xAliasAdd === handle) return;
        if (existingAdd) existingAdd.remove();
        if (existingRow) existingRow.remove();
        const row = document.createElement("div");
        row.className = "x-alias-profile-row";
        row.dataset.xAliasProfileRow = handle;
        const addBtn = createAddButton(handle);
        addBtn.style.marginLeft = "0";
        row.appendChild(addBtn);
        container.appendChild(row);
      } else if (existingAdd) {
        existingAdd.remove();
      }
    }
  }

  function renderAll() {
    scheduled = false;
    isMutating = true;
    try {
      syncThemeClass();

      // Tweet author headers
      const tweetNames = document.querySelectorAll('[data-testid="User-Name"]');
      for (const el of tweetNames) {
        renderContainer(el, "tweet");
      }

      // Profile page header
      const profileNames = document.querySelectorAll('[data-testid="UserName"]');
      for (const el of profileNames) {
        renderContainer(el, "profile");
      }

      // Following / search / suggestion user cells
      const userCells = document.querySelectorAll('[data-testid="UserCell"]');
      for (const el of userCells) {
        renderContainer(el, "cell");
      }
    } finally {
      isMutating = false;
    }
  }

  function scheduleRender() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(renderAll);
  }

  function openEditorModal(handle) {
    const existing = document.querySelector(".x-alias-modal-backdrop");
    if (existing) existing.remove();

    syncThemeClass();
    const current = aliasMap[handle] || { label: "", category: "custom", note: "" };

    const backdrop = document.createElement("div");
    backdrop.className = "x-alias-modal-backdrop";

    const modal = document.createElement("div");
    modal.className = "x-alias-modal";

    // Header
    const title = document.createElement("div");
    title.className = "x-alias-modal-title";
    const titleText = document.createElement("span");
    titleText.textContent = "编辑用户备注";
    const handleSpan = document.createElement("span");
    handleSpan.className = "x-alias-modal-handle";
    handleSpan.textContent = `@${handle}`;
    title.appendChild(titleText);
    title.appendChild(handleSpan);
    modal.appendChild(title);

    // Label input
    const labelField = document.createElement("div");
    labelField.className = "x-alias-field";
    const labelLbl = document.createElement("label");
    labelLbl.textContent = "显示标签（如：OpenAI 掌门人）";
    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.maxLength = Storage.MAX_LABEL_LENGTH;
    labelInput.placeholder = "输入简短中文标签...";
    labelInput.value = current.label;
    labelField.appendChild(labelLbl);
    labelField.appendChild(labelInput);
    modal.appendChild(labelField);

    // Category select
    const catField = document.createElement("div");
    catField.className = "x-alias-field";
    const catLbl = document.createElement("label");
    catLbl.textContent = "标签配色分类";
    const catSelect = document.createElement("select");
    for (const cat of Object.values(CATEGORIES)) {
      const opt = document.createElement("option");
      opt.value = cat.id;
      opt.textContent = cat.name;
      if (cat.id === current.category) opt.selected = true;
      catSelect.appendChild(opt);
    }
    catField.appendChild(catLbl);
    catField.appendChild(catSelect);
    modal.appendChild(catField);

    // Note textarea
    const noteField = document.createElement("div");
    noteField.className = "x-alias-field";
    const noteLbl = document.createElement("label");
    noteLbl.textContent = "详细备注（悬停标签时显示，可选）";
    const noteInput = document.createElement("textarea");
    noteInput.rows = 2;
    noteInput.maxLength = Storage.MAX_NOTE_LENGTH;
    noteInput.placeholder = "补充身份背景、代表作品或关注原因...";
    noteInput.value = current.note || "";
    noteField.appendChild(noteLbl);
    noteField.appendChild(noteInput);
    modal.appendChild(noteField);

    // Actions
    const actions = document.createElement("div");
    actions.className = "x-alias-modal-actions";

    if (aliasMap[handle]) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "x-alias-btn x-alias-btn-danger";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", async () => {
        aliasMap = await Storage.removeAlias(handle);
        backdrop.remove();
        scheduleRender();
      });
      actions.appendChild(delBtn);
    }

    const rightGroup = document.createElement("div");
    rightGroup.className = "x-alias-btn-group";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "x-alias-btn x-alias-btn-ghost";
    cancelBtn.textContent = "取消";
    cancelBtn.addEventListener("click", () => backdrop.remove());

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "x-alias-btn x-alias-btn-primary";
    saveBtn.textContent = "保存";
    saveBtn.addEventListener("click", async () => {
      const label = labelInput.value.trim();
      if (!label) {
        labelInput.focus();
        return;
      }
      aliasMap = await Storage.upsertAlias(handle, {
        label,
        category: catSelect.value,
        note: noteInput.value.trim()
      });
      backdrop.remove();
      scheduleRender();
    });

    rightGroup.appendChild(cancelBtn);
    rightGroup.appendChild(saveBtn);
    actions.appendChild(rightGroup);
    modal.appendChild(actions);

    backdrop.appendChild(modal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.remove();
    });

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        backdrop.remove();
        document.removeEventListener("keydown", onKeyDown);
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || document.activeElement === labelInput)) {
        e.preventDefault();
        saveBtn.click();
        document.removeEventListener("keydown", onKeyDown);
      }
    };
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(backdrop);
    labelInput.focus();
    labelInput.select();
  }

  async function init() {
    aliasMap = await Storage.loadAliases();
    scheduleRender();

    const observer = new MutationObserver((mutations) => {
      if (isMutating) return;
      // Ignore mutations that only touch our own injected badges/buttons/modals
      const hasExternalChange = mutations.some((m) => {
        const nodes = [...m.addedNodes, ...m.removedNodes];
        return nodes.some((n) => {
          if (n.nodeType !== 1) return true;
          return (
            !n.hasAttribute("data-x-alias-badge") &&
            !n.hasAttribute("data-x-alias-add") &&
            !n.hasAttribute("data-x-alias-profile-row") &&
            !n.classList.contains("x-alias-modal-backdrop")
          );
        });
      });
      if (hasExternalChange) {
        scheduleRender();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "local" && changes[Storage.STORAGE_KEY]) {
          aliasMap = Storage.sanitizeAliasMap(changes[Storage.STORAGE_KEY].newValue || {});
          scheduleRender();
        }
      });
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { extractHandleFromContainer, findInsertAnchor };
  }

  if (typeof document !== "undefined" && document.body) {
    init();
  }
})();
