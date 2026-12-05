(function () {
  const { CATEGORIES } = globalThis.XAliasPresets;
  const Storage = globalThis.XAliasStorage;
  const Metrics = globalThis.XReaderMetrics;
  const Filter = globalThis.XReaderFilter;
  const Translate = globalThis.XReaderTranslate;

  const RESERVED_ROUTES = new Set([
    "home", "explore", "notifications", "messages", "i", "search",
    "settings", "compose", "login", "logout", "signup", "tos", "privacy"
  ]);

  let aliasMap = {};
  let profileMetaMap = {};
  let spaceEnabled = false;
  let settings = { ...Storage.DEFAULT_SETTINGS };
  let scheduled = false;
  let isMutating = false;
  let lastCapturedProfileSig = "";

  // Hover card state
  let hoverCardEl = null;
  let hoverShowTimer = null;
  let hoverHideTimer = null;

  // Profile insights state (reset when switching profiles)
  let activeProfileHandle = "";
  const profileSamples = new Map(); // tweetUrl -> { url, text, views, timestampMs }

  // Local hot-posts buffer (debounced flush to chrome.storage.local)
  const pendingHotPosts = new Map();
  let hotFlushTimer = null;

  // In-memory translation cache (tweetText -> { translated, providerLabel })
  const translationCache = new Map();
  // In-memory X Article translation cache (articleKey -> { byIndex: Map<number, string>, providerLabel, mode })
  const articleTranslationCache = new Map();
  // Active X Article translation job state keyed by articleReadView element
  const articleJobState = new WeakMap();
  // In-memory Notion clipped cache (tweetUrl -> notionPageUrl)
  const notionClippedCache = new Map();

  function isPromotedTweet(article) {
    // Check leaf spans outside tweetText/User-Name for exact X ad labels ("广告" / "Ad" / "Promoted")
    const spans = article.querySelectorAll("span");
    for (const span of spans) {
      if (span.children.length > 0) continue;
      if (span.closest('[data-testid="tweetText"], [data-testid="User-Name"], [data-x-reader-el]')) continue;
      const t = (span.textContent || "").trim();
      if (t === "广告" || t === "Ad" || t === "Promoted" || t === "推荐广告") {
        return true;
      }
    }
    return false;
  }

  function applyPrimaryColumnWidth() {
    const root = document.documentElement;
    const percent = settings.primaryColumnWidthPercent;
    root.classList.toggle("x-reader-wide-layout", percent > 100);
    root.style.setProperty("--x-reader-primary-width", `${600 * percent / 100}px`);
  }

  function applySidebarCleaning() {
    document.documentElement.classList.toggle("x-reader-clean-sidebar", !!settings.enableCleanSidebar);
    const sidebar = document.querySelector('[data-testid="sidebarColumn"]');
    if (!sidebar) return;

    // Also mark dynamic sidebar cards (Premium / Trending / Who to follow / Today's News)
    const sections = sidebar.querySelectorAll("aside, section");
    for (const sec of sections) {
      const label = (sec.getAttribute("aria-label") || "").toLowerCase();
      const text = (sec.innerText || "").slice(0, 80);
      const isClutter =
        label.includes("趋势") ||
        label.includes("trending") ||
        label.includes("推荐关注") ||
        label.includes("who to follow") ||
        label.includes("订阅") ||
        label.includes("subscribe") ||
        label.includes("premium") ||
        text.includes("订阅 Premium") ||
        text.includes("Subscribe to Premium") ||
        text.includes("有什么新鲜事") ||
        text.includes("What’s happening") ||
        text.includes("Get Grok");
      if (isClutter) {
        const card = sec.closest('[data-testid="sidebarColumn"] > div > div > div > div > div') || sec.parentElement || sec;
        card.classList.toggle("x-reader-sidebar-hidden", !!settings.enableCleanSidebar);
      }
    }
  }

  function syncThemeClass() {
    const bg = window.getComputedStyle(document.body).backgroundColor || "";
    const match = bg.match(/\d+/g);
    if (!match || match.length < 3) return;
    const luminance = (Number(match[0]) * 299 + Number(match[1]) * 587 + Number(match[2]) * 114) / 1000;
    document.documentElement.classList.toggle("x-alias-dark", luminance < 128);
  }

  function isOwnExtensionNode(node) {
    if (!node || node.nodeType !== 1) return false;
    return (
      node.hasAttribute("data-x-alias-badge") ||
      node.hasAttribute("data-x-alias-add") ||
      node.hasAttribute("data-x-alias-profile-row") ||
      node.hasAttribute("data-x-reader-el") ||
      node.classList.contains("x-alias-modal-backdrop")
    );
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
      if (span.closest("[data-x-alias-badge], [data-x-alias-add], [data-x-reader-el]")) continue;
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
    const spans = container.querySelectorAll("span");
    for (const span of spans) {
      if (span.closest("[data-x-alias-badge], [data-x-alias-add], [data-x-reader-el]")) continue;
      if (span.children.length === 0 && /^@[A-Za-z0-9_]{1,30}$/.test((span.textContent || "").trim())) {
        return span;
      }
    }
    return null;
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

  function getCategoryColor(categoryId) {
    const cat = CATEGORIES[categoryId] || CATEGORIES.custom;
    return cat.color || "teal";
  }

  function hideHoverCard() {
    if (hoverShowTimer) {
      window.clearTimeout(hoverShowTimer);
      hoverShowTimer = null;
    }
    if (hoverCardEl) {
      hoverCardEl.remove();
      hoverCardEl = null;
    }
  }

  function scheduleHideHoverCard() {
    if (hoverHideTimer) window.clearTimeout(hoverHideTimer);
    hoverHideTimer = window.setTimeout(hideHoverCard, 180);
  }

  function showHoverCard(badgeEl, handle, entry) {
    if (hoverHideTimer) {
      window.clearTimeout(hoverHideTimer);
      hoverHideTimer = null;
    }
    hideHoverCard();

    const meta = profileMetaMap[handle] || {};
    const cat = CATEGORIES[entry.category] || CATEGORIES.custom;

    const card = document.createElement("div");
    card.className = "x-reader-hover-card";
    card.dataset.xReaderEl = "hover-card";

    // Top row: @handle + category pill
    const header = document.createElement("div");
    header.className = "x-reader-hc-header";
    const hSpan = document.createElement("span");
    hSpan.className = "x-reader-hc-handle";
    hSpan.textContent = `@${handle}`;
    const cSpan = document.createElement("span");
    cSpan.className = `x-alias-badge x-alias-cat-${cat.color}`;
    cSpan.style.marginLeft = "0";
    cSpan.style.cursor = "default";
    cSpan.textContent = cat.name;
    header.appendChild(hSpan);
    header.appendChild(cSpan);
    card.appendChild(header);

    // Alias title
    const title = document.createElement("div");
    title.className = "x-reader-hc-label";
    title.textContent = entry.label;
    card.appendChild(title);

    // Metrics row: followers / following / median views / joined
    const statItems = [];
    if (meta.followers) statItems.push(`👥 ${meta.followers} 粉丝`);
    if (meta.following) statItems.push(`关注 ${meta.following}`);
    if (meta.medianViews && meta.medianViews >= 100) {
      statItems.push(`📊 中位浏览 ${Metrics.formatCompactNumber(meta.medianViews)}`);
    }
    if (meta.joined) statItems.push(`📅 ${meta.joined}`);

    if (statItems.length > 0) {
      const statsRow = document.createElement("div");
      statsRow.className = "x-reader-hc-stats";
      for (const s of statItems) {
        const chip = document.createElement("span");
        chip.className = "x-reader-hc-chip";
        chip.textContent = s;
        statsRow.appendChild(chip);
      }
      card.appendChild(statsRow);
    }

    // Note / bio
    const descText = entry.note || meta.bio || "";
    if (descText) {
      const desc = document.createElement("div");
      desc.className = "x-reader-hc-desc";
      desc.textContent = descText;
      card.appendChild(desc);
    }

    const footer = document.createElement("div");
    footer.className = "x-reader-hc-footer";
    footer.textContent = meta.followers
      ? "点击标签编辑备注"
      : "点击标签编辑 · 访问该博主主页后自动补全粉丝数";
    card.appendChild(footer);

    card.addEventListener("mouseenter", () => {
      if (hoverHideTimer) {
        window.clearTimeout(hoverHideTimer);
        hoverHideTimer = null;
      }
    });
    card.addEventListener("mouseleave", scheduleHideHoverCard);

    document.body.appendChild(card);
    hoverCardEl = card;

    // Smart positioning (avoid viewport clipping)
    const rect = badgeEl.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    let top = rect.bottom + 6;
    if (top + cardRect.height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - cardRect.height - 6);
    }
    let left = rect.left;
    if (left + cardRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - cardRect.width - 12);
    }
    card.style.top = `${top}px`;
    card.style.left = `${left}px`;
  }

  function createBadgeElement(handle, entry) {
    const badge = document.createElement("span");
    badge.className = `x-alias-badge x-alias-cat-${getCategoryColor(entry.category)}`;
    badge.dataset.xAliasBadge = handle;
    badge.textContent = entry.label;
    badge.addEventListener("mouseenter", () => {
      if (hoverHideTimer) {
        window.clearTimeout(hoverHideTimer);
        hoverHideTimer = null;
      }
      hoverShowTimer = window.setTimeout(() => {
        showHoverCard(badge, handle, entry);
      }, 160);
    });
    badge.addEventListener("mouseleave", scheduleHideHoverCard);
    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideHoverCard();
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

  function renderAliasContainer(container, mode) {
    const existingBadge = container.querySelector("[data-x-alias-badge]");
    const existingAdd = container.querySelector("[data-x-alias-add]");
    const existingRow = container.querySelector("[data-x-alias-profile-row]");

    if (!settings.enableAliasBadges) {
      if (existingBadge) existingBadge.remove();
      if (existingAdd) existingAdd.remove();
      if (existingRow) existingRow.remove();
      return;
    }

    const handle = extractHandleFromContainer(container);
    if (!handle) return;

    const entry = aliasMap[handle];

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
        // Insert before any velocity/viral pill so alias stays right after time
        const metricEl = container.querySelector("[data-x-reader-el='metric']");
        if (metricEl) {
          container.insertBefore(badge, metricEl);
        } else {
          container.appendChild(badge);
        }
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

  // --- Route helpers ---
  function getProfileHandleFromPath(pathname) {
    const match = (pathname || "").match(/^\/([A-Za-z0-9_]{1,30})(?:\/(?:with_replies|highlights|media))?\/?$/);
    if (!match) return "";
    const handle = Storage.normalizeHandle(match[1]);
    if (!handle || RESERVED_ROUTES.has(handle)) return "";
    return handle;
  }

  function getStatusIdFromPath(pathname) {
    const match = (pathname || "").match(/^\/[A-Za-z0-9_]{1,30}\/status\/(\d+)/);
    return match ? match[1] : "";
  }

  // --- Tweet data extraction ---
  function extractTweetMetrics(article) {
    const timeEl = article.querySelector("time[datetime]");
    if (!timeEl) return null;
    const timestampMs = Date.parse(timeEl.getAttribute("datetime") || "");
    if (!Number.isFinite(timestampMs)) return null;

    const statusAnchor = timeEl.closest('a[href*="/status/"]');
    const statusPath = statusAnchor ? statusAnchor.getAttribute("href") : "";
    const statusIdMatch = (statusPath || "").match(/\/status\/(\d+)/);
    const statusId = statusIdMatch ? statusIdMatch[1] : "";
    const url = statusPath ? new URL(statusPath, "https://x.com").href : "";

    // Views link points to /status/<id>/analytics
    let views = null;
    const analyticsLink = article.querySelector('a[href$="/analytics"]');
    if (analyticsLink) {
      const text = (analyticsLink.innerText || "").trim();
      views = Metrics.parseCompactNumber(text);
    }

    const userNameEl = article.querySelector('[data-testid="User-Name"]');
    const handle = userNameEl ? extractHandleFromContainer(userNameEl) : "";
    const authorName = userNameEl ? ((userNameEl.innerText || "").split("\n")[0] || "").trim() : "";
    const textEl = article.querySelector('[data-testid="tweetText"]');
    const text = textEl ? (textEl.innerText || "").replace(/\s+/g, " ").trim() : "";

    return { url, statusId, handle, authorName, text, views, timestampMs, userNameEl };
  }

  function queueHotPost(tweet, velocity) {
    if (!settings.enableHotPostCapture || !tweet.url) return;
    if (velocity.level !== "warm" && velocity.level !== "hot") return;

    pendingHotPosts.set(tweet.url, {
      url: tweet.url,
      handle: tweet.handle,
      authorName: tweet.authorName,
      text: tweet.text,
      views: tweet.views,
      perHour: velocity.perHour,
      level: velocity.level,
      seenAt: Date.now()
    });

    if (!hotFlushTimer) {
      hotFlushTimer = window.setTimeout(async () => {
        hotFlushTimer = null;
        if (pendingHotPosts.size === 0) return;
        const batch = Array.from(pendingHotPosts.values());
        pendingHotPosts.clear();
        try {
          const existing = await Storage.loadHotPosts();
          const merged = Storage.mergeHotPosts(existing, batch);
          await Storage.saveHotPosts(merged);
        } catch {
          // Non-critical cache failure; ignore silently
        }
      }, 2500);
    }
  }

  function extractTweetImages(article) {
    const imgs = article.querySelectorAll('img[src*="pbs.twimg.com/media/"]');
    const urls = [];
    const seen = new Set();
    for (const img of imgs) {
      const src = img.getAttribute("src") || "";
      if (src && !seen.has(src)) {
        seen.add(src);
        urls.push(src);
      }
    }
    return urls;
  }

  function findDirectChildTransNode(el) {
    const children = el ? el.children : [];
    for (let i = 0; i < children.length; i++) {
      if (children[i].dataset && children[i].dataset.xReaderEl === "article-trans") {
        return children[i];
      }
    }
    return null;
  }

  function renderBlockTranslation(block, translatedText) {
    if (!block || !block.element || !translatedText) return;
    isMutating = true;
    try {
      let transNode = null;
      if (block.kind === "title") {
        const next = block.element.nextElementSibling;
        if (next && next.dataset && next.dataset.xReaderEl === "article-trans") {
          transNode = next;
        } else if (block.element.parentElement) {
          transNode = document.createElement("div");
          transNode.className = "x-reader-article-trans x-reader-article-trans-title";
          transNode.dataset.xReaderEl = "article-trans";
          block.element.parentElement.insertBefore(transNode, block.element.nextSibling);
        }
        block.element.dataset.xReaderTitleTranslated = "true";
      } else {
        transNode = findDirectChildTransNode(block.element);
        if (!transNode) {
          transNode = document.createElement("div");
          transNode.className = `x-reader-article-trans x-reader-article-trans-${block.kind}`;
          transNode.dataset.xReaderEl = "article-trans";
          block.element.appendChild(transNode);
        }
        block.element.dataset.xReaderTranslated = "true";
      }
      if (transNode) {
        transNode.textContent = translatedText;
      }
    } finally {
      isMutating = false;
    }
  }

  function applyArticleVisibility(articleReadView, mode) {
    if (!articleReadView) return;
    isMutating = true;
    try {
      const nodes = articleReadView.querySelectorAll('[data-x-reader-el="article-trans"]');
      for (const node of nodes) {
        node.hidden = mode === "hidden";
      }
      articleReadView.classList.toggle("x-reader-article-zh-only", mode === "zh-only");
    } finally {
      isMutating = false;
    }
  }

  function sendTranslateBatch(items) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: "X_READER_TRANSLATE_BATCH", items },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: "扩展后台未响应，请刷新页面后重试" });
            return;
          }
          resolve(response || { ok: false, error: "未知错误" });
        }
      );
    });
  }

  function syncCachedArticleBlocks(articleReadView, blocks, cache) {
    if (!articleReadView || !cache || cache.byIndex.size === 0) return;
    for (const block of blocks) {
      const translated = cache.byIndex.get(block.index);
      if (translated) {
        renderBlockTranslation(block, translated);
      }
    }
    applyArticleVisibility(articleReadView, cache.mode);
  }

  function renderArticleTranslationControls({
    wrap,
    btnRow,
    statusTip,
    articleReadView,
    articleData,
    articleKey
  }) {
    let cache = articleTranslationCache.get(articleKey);
    if (!cache) {
      cache = { byIndex: new Map(), providerLabel: "", mode: "bilingual" };
      articleTranslationCache.set(articleKey, cache);
    }

    let job = articleJobState.get(articleReadView);
    if (!job) {
      job = { running: false, cancelled: false, completedBatches: 0, totalBatches: 0, lastError: "" };
      articleJobState.set(articleReadView, job);
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "x-reader-translate-btn";

    const modeBtn = document.createElement("button");
    modeBtn.type = "button";
    modeBtn.className = "x-reader-translate-btn x-reader-translate-sub-btn";

    const stopBtn = document.createElement("button");
    stopBtn.type = "button";
    stopBtn.className = "x-reader-translate-btn x-reader-translate-stop-btn";
    stopBtn.textContent = "停止";

    const syncControlsUI = () => {
      const totalBlocks = (Translate.extractArticleBlocks(articleReadView).blocks || articleData.blocks).length;
      const translatedCount = cache.byIndex.size;
      const hasAny = translatedCount > 0;
      const allDone = totalBlocks > 0 && translatedCount >= totalBlocks;

      if (job.running) {
        btn.disabled = true;
        btn.textContent = `翻译中 (${job.completedBatches}/${job.totalBatches})...`;
        stopBtn.hidden = false;
        stopBtn.disabled = false;
        modeBtn.hidden = !hasAny || cache.mode === "hidden";
      } else {
        btn.disabled = false;
        stopBtn.hidden = true;
        if (!hasAny) {
          btn.textContent = job.lastError ? "重试翻译" : "译 · 翻译全文";
          modeBtn.hidden = true;
        } else if (!allDone && (job.lastError || job.cancelled)) {
          btn.textContent = cache.mode === "hidden" ? "译 · 展开译文" : "重试未译段落";
          modeBtn.hidden = cache.mode === "hidden";
        } else {
          btn.textContent = cache.mode === "hidden" ? "译 · 展开译文" : "收起译文";
          modeBtn.hidden = cache.mode === "hidden";
        }
      }

      if (!modeBtn.hidden) {
        modeBtn.textContent = cache.mode === "zh-only" ? "双语对照" : "仅看译文";
        if (cache.providerLabel) {
          modeBtn.title = `当前译文来源：${cache.providerLabel}`;
        }
      }

      if (job.lastError && !job.running) {
        statusTip.textContent = `部分段落翻译失败：${job.lastError}`;
        statusTip.classList.add("error");
        statusTip.hidden = false;
      } else if (!job.lastError) {
        statusTip.hidden = true;
        statusTip.classList.remove("error");
      }
    };

    const runArticleTranslation = async () => {
      if (job.running) return;
      const latest = Translate.extractArticleBlocks(articleReadView);
      const allBlocks = latest.blocks.length > 0 ? latest.blocks : articleData.blocks;
      const pending = allBlocks.filter((b) => !cache.byIndex.has(b.index));

      if (pending.length === 0) {
        if (cache.mode === "hidden") cache.mode = "bilingual";
        syncCachedArticleBlocks(articleReadView, allBlocks, cache);
        syncControlsUI();
        return;
      }

      const useAI = settings.translateProvider === "ai" && Boolean((settings.aiApiKey || "").trim());
      const batchOpts = useAI ? { maxChars: 2200, maxItems: 20 } : { maxChars: 900, maxItems: 10 };
      const batches = Translate.batchBlocks(pending, batchOpts);

      job.running = true;
      job.cancelled = false;
      job.completedBatches = 0;
      job.totalBatches = batches.length;
      job.lastError = "";
      wrap.dataset.xReaderBusy = "true";
      if (cache.mode === "hidden") {
        cache.mode = "bilingual";
      }
      syncCachedArticleBlocks(articleReadView, allBlocks, cache);
      syncControlsUI();

      let cursor = 0;
      const worker = async () => {
        while (cursor < batches.length && !job.cancelled) {
          const batchIdx = cursor++;
          const batch = batches[batchIdx];
          const res = await sendTranslateBatch(batch.map((b) => ({ text: b.text })));
          if (job.cancelled) break;

          if (res && res.ok && Array.isArray(res.translations)) {
            if (res.providerLabel) cache.providerLabel = res.providerLabel;
            for (let j = 0; j < batch.length; j++) {
              const t = res.translations[j];
              if (typeof t === "string" && t.trim()) {
                cache.byIndex.set(batch[j].index, t.trim());
                renderBlockTranslation(batch[j], t.trim());
              }
            }
            applyArticleVisibility(articleReadView, cache.mode);
          } else if (!job.lastError) {
            job.lastError = (res && res.error) || "未知错误";
          }

          job.completedBatches++;
          syncControlsUI();
        }
      };

      try {
        const concurrency = Math.min(2, batches.length);
        await Promise.all(Array.from({ length: concurrency }, () => worker()));
      } finally {
        job.running = false;
        delete wrap.dataset.xReaderBusy;
        syncControlsUI();
      }
    };

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (job.running) return;

      const latest = Translate.extractArticleBlocks(articleReadView);
      const allBlocks = latest.blocks.length > 0 ? latest.blocks : articleData.blocks;
      const hasAny = cache.byIndex.size > 0;
      const allDone = allBlocks.length > 0 && cache.byIndex.size >= allBlocks.length;

      if (hasAny && cache.mode === "hidden") {
        cache.mode = "bilingual";
        syncCachedArticleBlocks(articleReadView, allBlocks, cache);
        syncControlsUI();
        return;
      }

      if (hasAny && allDone && !job.lastError) {
        cache.mode = "hidden";
        applyArticleVisibility(articleReadView, "hidden");
        syncControlsUI();
        return;
      }

      if (hasAny && !allDone && !job.lastError && !job.cancelled) {
        cache.mode = "hidden";
        applyArticleVisibility(articleReadView, "hidden");
        syncControlsUI();
        return;
      }

      runArticleTranslation();
    });

    modeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      cache.mode = cache.mode === "zh-only" ? "bilingual" : "zh-only";
      applyArticleVisibility(articleReadView, cache.mode);
      syncControlsUI();
    });

    stopBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!job.running) return;
      job.cancelled = true;
      stopBtn.disabled = true;
      stopBtn.textContent = "已停止";
    });

    btnRow.appendChild(btn);
    btnRow.appendChild(modeBtn);
    btnRow.appendChild(stopBtn);

    if (cache.byIndex.size > 0) {
      syncCachedArticleBlocks(articleReadView, articleData.blocks, cache);
    }
    syncControlsUI();
  }

  function renderTweetActions(article, tweetTextEl, rawText, data, articleInfo = null) {
    const existingWrap = article.querySelector("[data-x-reader-el='translate-wrap']");
    if (existingWrap && existingWrap.dataset.xReaderBusy === "true") {
      return;
    }

    const articleReadView = articleInfo?.articleReadView || null;
    const articleData = articleInfo?.articleData || null;
    const isArticle = Boolean(articleReadView && articleData && articleData.blocks.length > 0);
    const articleKey = data?.url || (articleData?.titleText || "").slice(0, 80);
    const sourceTextForDetect = isArticle ? articleData.fullText : rawText;

    const showTranslate = Boolean(
      settings.enableTranslate &&
        (isArticle || tweetTextEl) &&
        Translate &&
        Translate.needsTranslation(sourceTextForDetect)
    );
    const showNotion = Boolean(
      settings.enableNotionClip &&
        data &&
        data.url &&
        (sourceTextForDetect || article.querySelector('img[src*="pbs.twimg.com/media/"]'))
    );

    const showSpace = spaceEnabled && data?.url;
    if (!showSpace && !showTranslate && !showNotion) {
      if (existingWrap) existingWrap.remove();
      return;
    }

    const sig = `${isArticle ? 1 : 0}|${showSpace ? 1 : 0}|${showTranslate ? 1 : 0}|${showNotion ? 1 : 0}|${isArticle ? articleData.blocks.length : rawText.length}|${data.url || ""}`;
    if (existingWrap && existingWrap.dataset.xReaderSig === sig) {
      if (isArticle && showTranslate) {
        const cache = articleTranslationCache.get(articleKey);
        const job = articleJobState.get(articleReadView);
        if (cache && cache.byIndex.size > 0 && !job?.running) {
          syncCachedArticleBlocks(articleReadView, articleData.blocks, cache);
        }
      }
      return;
    }
    if (existingWrap) existingWrap.remove();

    const wrap = document.createElement("div");
    wrap.className = "x-reader-translate-wrap";
    wrap.dataset.xReaderEl = "translate-wrap";
    wrap.dataset.xReaderSig = sig;

    const btnRow = document.createElement("div");
    btnRow.className = "x-reader-action-row";

    const resultBox = document.createElement("div");
    resultBox.className = "x-reader-translate-box";
    resultBox.hidden = true;

    const statusTip = document.createElement("div");
    statusTip.className = "x-reader-clip-tip";
    statusTip.hidden = true;

    if (showTranslate && isArticle) {
      renderArticleTranslationControls({
        wrap,
        btnRow,
        statusTip,
        articleReadView,
        articleData,
        articleKey
      });
    } else if (showTranslate) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "x-reader-translate-btn";
      btn.textContent = "译 · 翻译";

      let expanded = false;
      let loading = false;

      const showResult = (translated, providerLabel) => {
        resultBox.textContent = "";
        const head = document.createElement("div");
        head.className = "x-reader-translate-meta";
        head.textContent = providerLabel || "译文";
        const body = document.createElement("div");
        body.className = "x-reader-translate-text";
        body.textContent = translated;
        resultBox.appendChild(head);
        resultBox.appendChild(body);
        resultBox.hidden = false;
        expanded = true;
        btn.textContent = "收起译文";
      };

      const showError = (msg) => {
        resultBox.textContent = "";
        const err = document.createElement("div");
        err.className = "x-reader-translate-error";
        err.textContent = `翻译失败：${msg}`;
        resultBox.appendChild(err);
        resultBox.hidden = false;
        expanded = true;
        btn.textContent = "重试翻译";
      };

      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (loading) return;

        if (expanded && !resultBox.querySelector(".x-reader-translate-error")) {
          resultBox.hidden = true;
          expanded = false;
          btn.textContent = "译 · 展开译文";
          return;
        }

        const cached = translationCache.get(rawText);
        if (cached) {
          showResult(cached.translated, cached.providerLabel);
          return;
        }

        loading = true;
        btn.textContent = "翻译中...";
        btn.disabled = true;

        chrome.runtime.sendMessage(
          { type: "X_READER_TRANSLATE", text: rawText },
          (response) => {
            loading = false;
            btn.disabled = false;
            if (chrome.runtime.lastError) {
              showError("扩展后台未响应，请刷新页面后重试");
              return;
            }
            if (!response || !response.ok) {
              showError((response && response.error) || "未知错误");
              return;
            }
            translationCache.set(rawText, {
              translated: response.translated,
              providerLabel: response.providerLabel
            });
            showResult(response.translated, response.providerLabel);
          }
        );
      });

      btnRow.appendChild(btn);
    }

    if (showNotion) {
      const clipBtn = document.createElement("button");
      clipBtn.type = "button";
      clipBtn.className = "x-reader-clip-btn";

      const cachedNotionUrl = notionClippedCache.get(data.url);
      if (cachedNotionUrl) {
        clipBtn.classList.add("saved");
        clipBtn.textContent = "✓ 已存 Notion ↗";
      } else {
        clipBtn.textContent = "📥 存 Notion";
      }

      let clipping = false;
      clipBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        const existingUrl = notionClippedCache.get(data.url);
        if (existingUrl) {
          window.open(existingUrl, "_blank", "noopener,noreferrer");
          return;
        }
        if (clipping) return;

        clipping = true;
        clipBtn.disabled = true;
        clipBtn.textContent = "保存中...";
        statusTip.hidden = true;

        const aliasEntry = aliasMap[data.handle];
        let clipTranslated = "";
        if (isArticle) {
          const artCache = articleTranslationCache.get(articleKey);
          if (artCache && artCache.byIndex.size > 0) {
            clipTranslated = articleData.blocks
              .map((b) => artCache.byIndex.get(b.index))
              .filter(Boolean)
              .join("\n\n");
          }
        } else {
          const cachedTrans = translationCache.get(rawText);
          clipTranslated = cachedTrans ? cachedTrans.translated : "";
        }
        const clipPayload = {
          url: data.url,
          handle: data.handle,
          authorName: data.authorName,
          aliasLabel: aliasEntry ? aliasEntry.label : "",
          text: isArticle ? articleData.fullText : rawText,
          translated: clipTranslated,
          publishedAt: data.timestampMs ? new Date(data.timestampMs).toLocaleString("zh-CN") : "",
          viewsText: data.views ? Metrics.formatCompactNumber(data.views) : "",
          images: extractTweetImages(article)
        };

        chrome.runtime.sendMessage(
          { type: "X_READER_CLIP_NOTION", clip: clipPayload },
          (response) => {
            clipping = false;
            clipBtn.disabled = false;
            if (chrome.runtime.lastError) {
              clipBtn.textContent = "📥 重试 Notion";
              statusTip.textContent = "扩展后台未响应，请刷新页面后重试";
              statusTip.classList.add("error");
              statusTip.hidden = false;
              return;
            }
            if (!response || !response.ok) {
              clipBtn.textContent = "📥 存 Notion";
              statusTip.textContent = (response && response.error) || "保存失败";
              statusTip.classList.add("error");
              statusTip.hidden = false;
              return;
            }
            if (response.pageUrl) {
              notionClippedCache.set(data.url, response.pageUrl);
            }
            clipBtn.classList.add("saved");
            clipBtn.textContent = response.pageUrl ? "✓ 已存 Notion ↗" : "✓ 已存 Notion";
            statusTip.hidden = true;
          }
        );
      });

      btnRow.appendChild(clipBtn);
    }

    if (showSpace) {
      btnRow.appendChild(XReaderSpace.button(() =>
        XReaderClipThread(article, new URL(location.href), extractTweetMetrics, extractTweetImages)
      ));
    }

    wrap.appendChild(btnRow);
    wrap.appendChild(statusTip);
    wrap.appendChild(resultBox);

    const anchorEl = tweetTextEl || article.querySelector('[data-testid="User-Name"]');
    if (anchorEl && anchorEl.parentElement) {
      anchorEl.parentElement.insertBefore(wrap, anchorEl.nextSibling);
    }
  }

  function renderTweetEnhancements(article, profileHandle, profileMedian, currentStatusId) {
    // -1. Promoted ad filter
    const cell = article.closest('[data-testid="cellInnerDiv"]');
    if (settings.enableAdFilter && isPromotedTweet(article)) {
      if (cell) cell.classList.add("x-reader-ad-hidden");
      else article.classList.add("x-reader-ad-hidden");
      return;
    } else {
      if (cell) cell.classList.remove("x-reader-ad-hidden");
      article.classList.remove("x-reader-ad-hidden");
    }

    const data = extractTweetMetrics(article);
    if (!data || !data.userNameEl) return;

    // 0. Inline translation & Clip-to-Notion action bar (normal tweets + X Articles)
    const tweetTextEl = article.querySelector('[data-testid="tweetText"]');
    const rawTweetText = tweetTextEl ? (tweetTextEl.innerText || "").trim() : "";
    const articleReadView = article.querySelector('[data-testid="twitterArticleReadView"]');
    const articleData =
      articleReadView && Translate && typeof Translate.extractArticleBlocks === "function"
        ? Translate.extractArticleBlocks(articleReadView)
        : null;
    renderTweetActions(article, tweetTextEl, rawTweetText, data, { articleReadView, articleData });

    // 1. Velocity & Viral Multiple badges
    const existingMetric = data.userNameEl.querySelector("[data-x-reader-el='metric']");
    const parts = [];

    if (settings.enableVelocity && data.views) {
      const vel = Metrics.computeVelocity(data.views, data.timestampMs);
      if (vel) {
        parts.push({ type: "vel", text: vel.level === "normal" ? vel.label : `🔥 ${vel.label}`, level: vel.level, title: `每小时浏览流速：约 ${vel.perHour.toLocaleString()} 次/小时` });
        queueHotPost(data, vel);
      }
    }

    if (settings.enableProfileInsights && profileHandle && data.handle === profileHandle && data.views) {
      if (data.url && !profileSamples.has(data.url)) {
        profileSamples.set(data.url, {
          url: data.url,
          text: data.text,
          views: data.views,
          timestampMs: data.timestampMs
        });
      }
      if (profileMedian >= 100) {
        const vm = Metrics.computeViralMultiple(data.views, profileMedian);
        if (vm && vm.isViral) {
          parts.push({ type: "viral", text: `⭐ ${vm.label}`, level: "viral", title: `高于该博主中位浏览（${Metrics.formatCompactNumber(profileMedian)}）的 ${vm.label}` });
        }
      }
    }

    const sig = parts.map((p) => `${p.type}:${p.text}`).join("|");
    if (parts.length === 0) {
      if (existingMetric) existingMetric.remove();
    } else if (!existingMetric || existingMetric.dataset.xReaderSig !== sig) {
      if (existingMetric) existingMetric.remove();
      const wrap = document.createElement("span");
      wrap.className = "x-reader-metric-wrap";
      wrap.dataset.xReaderEl = "metric";
      wrap.dataset.xReaderSig = sig;

      for (const p of parts) {
        const pill = document.createElement("span");
        pill.className = `x-reader-pill x-reader-pill-${p.level}`;
        pill.textContent = p.text;
        pill.title = p.title;
        wrap.appendChild(pill);
      }
      data.userNameEl.appendChild(wrap);
    }

    // 2. Local spam/noise filter (replies on status detail + unaliased spam tweets on timeline)
    const existingBanner = article.querySelector("[data-x-reader-el='noise-banner']");
    const isReplyMode = Boolean(currentStatusId && data.statusId !== currentStatusId);
    const shouldCheckReply = settings.enableCommentFilter && isReplyMode;
    const shouldCheckFeedSpam = settings.enableAdFilter && !currentStatusId && !aliasMap[data.handle];

    if (!shouldCheckReply && !shouldCheckFeedSpam) {
      if (existingBanner) existingBanner.remove();
      article.classList.remove("x-reader-noise-collapsed");
      return;
    }

    // Don't re-collapse if user already manually expanded this reply
    if (article.dataset.xReaderNoiseExpanded === "true") return;

    const check = Filter.evaluateCommentNoise(data.text, data.authorName);
    if (check.flagged) {
      if (!existingBanner) {
        const banner = document.createElement("div");
        banner.className = "x-reader-noise-banner";
        banner.dataset.xReaderEl = "noise-banner";

        const label = document.createElement("span");
        label.textContent = `⚠️ ${check.reason}（@${data.handle || "unknown"}）`;
        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "x-reader-noise-toggle";
        toggleBtn.textContent = "查看原文";
        toggleBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const isCollapsed = article.classList.toggle("x-reader-noise-collapsed");
          article.dataset.xReaderNoiseExpanded = isCollapsed ? "false" : "true";
          toggleBtn.textContent = isCollapsed ? "查看原文" : "收起";
        });

        banner.appendChild(label);
        banner.appendChild(toggleBtn);
        article.classList.add("x-reader-noise-collapsed");
        article.insertBefore(banner, article.firstChild);
      }
    }
  }

  function captureCurrentProfileMeta(profileHandle, medianViews) {
    if (!profileHandle) return;
    const followersEl = document.querySelector('a[href$="/verified_followers"], a[href$="/followers"]');
    const followingEl = document.querySelector('a[href$="/following"]');
    const joinedEl = document.querySelector('[data-testid="UserJoinDate"]');
    const bioEl = document.querySelector('[data-testid="UserDescription"]');

    const followers = followersEl ? (followersEl.innerText || "").replace(/关注者|Followers/gi, "").trim() : "";
    const following = followingEl ? (followingEl.innerText || "").replace(/正在关注|Following/gi, "").trim() : "";
    const joined = joinedEl ? (joinedEl.innerText || "").trim() : "";
    const bio = bioEl ? (bioEl.innerText || "").replace(/\s+/g, " ").trim() : "";

    if (!followers && !bio && !medianViews) return;
    const sig = `${profileHandle}|${followers}|${following}|${medianViews || 0}`;
    if (sig === lastCapturedProfileSig) return;
    lastCapturedProfileSig = sig;

    Storage.upsertProfileMeta(profileHandle, { followers, following, joined, bio, medianViews })
      .then((updated) => { profileMetaMap = updated; })
      .catch(() => {});
  }

  function renderProfileInsightBar(profileHandle) {
    const profileHeader = document.querySelector('[data-testid="UserName"]');
    if (!profileHeader) return;

    const existingBar = profileHeader.querySelector("[data-x-reader-el='profile-insight']");
    if (!settings.enableProfileInsights || !profileHandle) {
      if (existingBar) existingBar.remove();
      return;
    }

    const samples = Array.from(profileSamples.values());
    if (samples.length < 3) {
      if (existingBar) existingBar.remove();
      return;
    }

    const median = Metrics.computeMedian(samples.map((s) => s.views));
    const viralCount = samples.filter((s) => median >= 100 && s.views >= median * 3).length;
    const viralRate = Math.round((viralCount / samples.length) * 100);
    const sig = `${profileHandle}:${samples.length}:${median}:${viralCount}`;

    if (existingBar && existingBar.dataset.xReaderSig === sig) return;
    if (existingBar) existingBar.remove();

    const bar = document.createElement("div");
    bar.className = "x-reader-insight-bar";
    bar.dataset.xReaderEl = "profile-insight";
    bar.dataset.xReaderSig = sig;

    const stats = document.createElement("span");
    stats.className = "x-reader-insight-stats";
    stats.textContent = `📊 已采样 ${samples.length} 帖 · 中位浏览 ${Metrics.formatCompactNumber(median)} · 3×爆款 ${viralCount} 条 (${viralRate}%)`;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "x-reader-insight-btn";
    copyBtn.textContent = "复制 Top 10 给 AI";
    copyBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const top10 = [...samples].sort((a, b) => b.views - a.views).slice(0, 10);
      const md = [
        `# @${profileHandle} 高浏览推文 Top ${top10.length}（已采样 ${samples.length} 帖，中位浏览 ${Metrics.formatCompactNumber(median)}）`,
        "",
        ...top10.map((item, idx) => {
          const vm = median >= 100 ? ` (${(item.views / median).toFixed(1)}×)` : "";
          return `${idx + 1}. [${Metrics.formatCompactNumber(item.views)} 浏览${vm}] ${item.text}\n   链接：${item.url}`;
        })
      ].join("\n");
      try {
        await navigator.clipboard.writeText(md);
        copyBtn.textContent = "✓ 已复制";
        window.setTimeout(() => {
          copyBtn.textContent = "复制 Top 10 给 AI";
        }, 1800);
      } catch {
        copyBtn.textContent = "复制失败";
      }
    });

    bar.appendChild(stats);
    bar.appendChild(copyBtn);
    profileHeader.appendChild(bar);
  }

  function renderAll() {
    scheduled = false;
    isMutating = true;
    try {
      syncThemeClass();
      applySidebarCleaning();

      const profileHandle = getProfileHandleFromPath(window.location.pathname);
      if (profileHandle !== activeProfileHandle) {
        activeProfileHandle = profileHandle;
        profileSamples.clear();
      }
      const currentStatusId = getStatusIdFromPath(window.location.pathname);

      // 1. Alias badges
      const tweetNames = document.querySelectorAll('[data-testid="User-Name"]');
      for (const el of tweetNames) {
        renderAliasContainer(el, "tweet");
      }

      const profileNames = document.querySelectorAll('[data-testid="UserName"]');
      for (const el of profileNames) {
        renderAliasContainer(el, "profile");
      }

      const userCells = document.querySelectorAll('[data-testid="UserCell"]');
      for (const el of userCells) {
        renderAliasContainer(el, "cell");
      }

      // 2. Tweet velocity, viral multiple & comment noise filter
      const currentMedian = profileSamples.size >= 3
        ? Metrics.computeMedian(Array.from(profileSamples.values()).map((s) => s.views))
        : 0;

      const articles = document.querySelectorAll('article[data-testid="tweet"]');
      for (const article of articles) {
        renderTweetEnhancements(article, profileHandle, currentMedian, currentStatusId);
      }

      // 3. Profile summary insight bar + passive local profile meta capture
      renderProfileInsightBar(profileHandle);
      captureCurrentProfileMeta(profileHandle, currentMedian);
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
    spaceEnabled = ((await chrome.storage.local.get("spaceSites")).spaceSites || []).includes("x");
    [aliasMap, settings, profileMetaMap] = await Promise.all([
      Storage.loadAliases(),
      Storage.loadSettings(),
      Storage.loadProfileMeta()
    ]);
    applyPrimaryColumnWidth();
    scheduleRender();

    const observer = new MutationObserver((mutations) => {
      if (isMutating) return;
      const hasExternalChange = mutations.some((m) => {
        const nodes = [...m.addedNodes, ...m.removedNodes];
        return nodes.some((n) => !isOwnExtensionNode(n));
      });
      if (hasExternalChange) {
        scheduleRender();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;
        if (changes.spaceSites) { spaceEnabled = (changes.spaceSites.newValue || []).includes("x"); scheduleRender(); }
        if (changes[Storage.STORAGE_KEY]) {
          aliasMap = Storage.sanitizeAliasMap(changes[Storage.STORAGE_KEY].newValue || {});
          scheduleRender();
        }
        if (changes[Storage.SETTINGS_KEY]) {
          settings = Storage.sanitizeSettings(changes[Storage.SETTINGS_KEY].newValue);
          applyPrimaryColumnWidth();
          scheduleRender();
        }
      });
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { extractHandleFromContainer, findInsertAnchor, getProfileHandleFromPath, getStatusIdFromPath };
  }

  if (typeof document !== "undefined" && document.body) {
    init();
  }
})();
