importScripts("presets.js", "storage.js", "translate.js", "notion.js", "spaceseven.js", "config.js");

const Storage = globalThis.XAliasStorage;
const Translate = globalThis.XReaderTranslate;
const Notion = globalThis.XReaderNotion;

for (const event of [chrome.runtime.onInstalled, chrome.runtime.onStartup]) {
  if (event && typeof event.addListener === "function") {
    event.addListener(() => {
      globalThis.XReaderConfig?.bootstrapLocalConfig?.().catch(() => {});
    });
  }
}

const TWEET_TRANSLATE_SYSTEM_PROMPT =
  "你是一位精通 AI 与软件工程的专业译者。请将用户的 X (Twitter) 推文自然准确地翻译为简体中文，保留专业术语、代码标识符和 @提及，不要添加额外解释。";

const ARTICLE_BATCH_SYSTEM_PROMPT =
  "你是一位精通科技、商业与软件工程的专业译者。输入包含多个以 <<<SEG_编号>>> 标记分隔的英文长文章段落。\n" +
  "请严格按原编号顺序逐段翻译为自然流畅、信达雅的简体中文，并遵守：\n" +
  "1. 保留每个 <<<SEG_i>>> 标记独占一行，紧跟该段译文，不得合并、拆分、遗漏或改写标记；\n" +
  "2. 保留专有名词、产品名、代码标识符、URL 和 @提及；\n" +
  "3. 保留段落内部原有的换行结构，不要添加任何多余前言、注释或 Markdown 代码围栏。";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function translateViaGoogle(text, targetLang = "zh-CN") {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto" +
    `&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;

  const res = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) {
    throw new Error(`Google 翻译请求失败 (HTTP ${res.status})`);
  }
  const data = await res.json();
  return {
    translated: Translate.parseGoogleTranslateResponse(data),
    providerLabel: "Google 翻译"
  };
}

async function translateViaGoogleChunked(text, targetLang = "zh-CN") {
  const chunks = Translate.chunkTextByLength(text, 1200);
  if (chunks.length <= 1) {
    return translateViaGoogle(chunks[0] || text, targetLang);
  }
  const translatedParts = [];
  for (const chunk of chunks) {
    const res = await translateViaGoogle(chunk, targetLang);
    translatedParts.push(res.translated);
  }
  return {
    translated: translatedParts.join("\n\n"),
    providerLabel: "Google 翻译"
  };
}

async function callAIChatCompletion(messages, config, { retryOn429 = false, timeoutMs = 45000 } = {}) {
  const baseUrl = (config.aiBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = config.aiModel || "gpt-4o-mini";
  const apiKey = (config.aiApiKey || "").trim();
  if (!apiKey) {
    throw new Error("未配置 AI API Key，请先在扩展设置中填写或切换回免费翻译");
  }

  const doRequest = () =>
    fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages
      })
    });

  let res = await doRequest();
  if (res.status === 429 && retryOn429) {
    await sleep(1500);
    res = await doRequest();
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(`AI API Key 无效或无权限 (HTTP ${res.status})`);
    }
    if (res.status === 429) {
      throw new Error("AI 接口触发频率限制 (HTTP 429)，请稍后重试未译段落");
    }
    throw new Error(`AI 翻译接口请求失败 (HTTP ${res.status})`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("AI 接口未返回有效译文");
  }
  return { content, model };
}

async function translateViaAI(text, config) {
  const { content, model } = await callAIChatCompletion(
    [
      { role: "system", content: TWEET_TRANSLATE_SYSTEM_PROMPT },
      { role: "user", content: text }
    ],
    config,
    { retryOn429: true }
  );
  return {
    translated: content,
    providerLabel: `AI 精翻 (${model})`
  };
}

async function translateViaAIChunked(text, config) {
  const chunks = Translate.chunkTextByLength(text, 2500);
  if (chunks.length <= 1) {
    return translateViaAI(chunks[0] || text, config);
  }
  const translatedParts = [];
  let providerLabel = `AI 精翻 (${config.aiModel || "gpt-4o-mini"})`;
  for (const chunk of chunks) {
    const res = await translateViaAI(chunk, config);
    providerLabel = res.providerLabel;
    translatedParts.push(res.translated);
  }
  return {
    translated: translatedParts.join("\n\n"),
    providerLabel
  };
}

async function translateBatchViaAI(items, config) {
  const prompt = Translate.formatBatchPrompt(items);
  const { content, model } = await callAIChatCompletion(
    [
      { role: "system", content: ARTICLE_BATCH_SYSTEM_PROMPT },
      { role: "user", content: prompt }
    ],
    config,
    { retryOn429: true, timeoutMs: 45000 }
  );

  const translations = Translate.parseBatchTranslation(content, items.length);
  for (let i = 0; i < items.length; i++) {
    if (!translations[i]) {
      const single = await translateViaAIChunked(items[i].text, config);
      translations[i] = single.translated;
    }
  }

  return {
    translations,
    providerLabel: `AI 精翻 (${model})`,
    provider: "ai"
  };
}

async function mapWithConcurrency(list, limit, worker) {
  const results = new Array(list.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < list.length) {
      const idx = cursor++;
      results[idx] = await worker(list[idx], idx);
    }
  };
  const workers = Array.from({ length: Math.min(limit, list.length) }, () => run());
  await Promise.all(workers);
  return results;
}

async function translateBatchViaGoogle(items, targetLang = "zh-CN") {
  const noInternalNewlines = items.every((item) => !item.text.includes("\n"));
  const joined = items.map((item) => item.text).join("\n\n");

  if (noInternalNewlines && joined.length <= 1000) {
    try {
      const single = await translateViaGoogle(joined, targetLang);
      const parts = single.translated.split(/\n{2,}/).map((s) => s.trim());
      if (parts.length === items.length && parts.every(Boolean)) {
        return {
          translations: parts,
          providerLabel: "Google 翻译",
          provider: "google"
        };
      }
    } catch {
      // Fall back to per-item translation below
    }
  }

  const translations = await mapWithConcurrency(items, 3, async (item) => {
    const res = await translateViaGoogleChunked(item.text, targetLang);
    return res.translated;
  });

  return {
    translations,
    providerLabel: "Google 翻译",
    provider: "google"
  };
}

const dbSchemaCache = new Map();

async function fetchDatabaseSchema(databaseId, token) {
  if (dbSchemaCache.has(databaseId)) return dbSchemaCache.get(databaseId);
  const res = await fetch(`https://api.notion.com/v1/databases/${databaseId}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": "2022-06-28"
    }
  });
  if (!res.ok) return null;
  const schema = await res.json().catch(() => null);
  if (schema && schema.properties) {
    dbSchemaCache.set(databaseId, schema);
  }
  return schema;
}

async function summarizeViaAI(text, settings) {
  const baseUrl = (settings.aiBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = settings.aiModel || "gemini-3.5-flash-lite";
  const apiKey = (settings.aiApiKey || "").trim();
  if (!apiKey || !text) return "";

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: "用一句简洁的简体中文（30~60字）概括这条 X 推文的核心观点或信息，不要加引号、前缀或多余解释。"
        },
        { role: "user", content: text.slice(0, 2000) }
      ]
    })
  });
  if (!res.ok) return "";
  const data = await res.json().catch(() => ({}));
  return data?.choices?.[0]?.message?.content?.trim() || "";
}

async function clipToNotion(clip, settings) {
  const token = (settings.notionToken || "").trim();
  if (!token) {
    throw new Error("请先在扩展「功能开关」中配置 Notion Token 和目标页面链接");
  }

  const enrichedClip = { ...clip };
  // If user configured a summary column and has an AI API key, generate a concise AI summary
  if (settings.notionSummaryProp && settings.aiApiKey && (clip.translated || clip.text)) {
    try {
      const aiSummary = await summarizeViaAI(clip.translated || clip.text, settings);
      if (aiSummary) enrichedClip.summary = aiSummary;
    } catch {
      // Fallback to text snippet automatically
    }
  }

  let dbSchema = null;
  if (settings.notionParentType === "database") {
    const dbId = Notion.extractNotionId(settings.notionTargetId || "");
    if (dbId) {
      dbSchema = await fetchDatabaseSchema(dbId, token).catch(() => null);
    }
  }

  const payload = Notion.buildNotionPagePayload(enrichedClip, settings, dbSchema);

  const res = await fetch("https://api.notion.com/v1/pages", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Notion-Version": "2022-06-28"
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawDetail = String(data.message || `HTTP ${res.status}`);
    const detail = rawDetail.length > 160 ? `${rawDetail.slice(0, 160)}...` : rawDetail;
    if (res.status === 401) {
      throw new Error("Notion Token 无效或已过期，请检查配置");
    }
    if (res.status === 404) {
      throw new Error("找不到目标 Notion 页面，请确认已将该页面「连接（Connections）」授权给你的 Integration");
    }
    throw new Error(`Notion 写入失败：${detail}`);
  }
  return { pageUrl: data.url || "", pageId: data.id || "" };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;

  if (["X_READER_CLIP_SPACESEVEN", "X_READER_SPACE_TEST", "X_READER_SPACE_SUPPLEMENT"].includes(message.type)) {
    (async () => {
      if (_sender.id !== chrome.runtime.id) throw new Error("无效的收藏请求");
      const test = message.type === "X_READER_SPACE_TEST";
      const { spaceOrigin, spaceToken, spaceSites = [] } = await chrome.storage.local.get(["spaceOrigin", "spaceToken", "spaceSites"]);
      if (!spaceOrigin || !spaceToken) throw new Error("请先配置 SpaceSeven 后台地址和收录令牌");
      const base = XReaderSpace.origin(spaceOrigin);
      if (test) {
        if (_sender.url !== chrome.runtime.getURL("src/popup.html")) throw new Error("请从扩展设置测试连接");
      } else {
        const platform = message.clip?.platform;
        const allowed = XReaderSpace.sites[platform];
        const validPage = (value) => {
          const url = new URL(value);
          return url.protocol === "https:" && !url.username && !url.password && !url.port && allowed?.includes(url.hostname);
        };
        if (!spaceSites.includes(platform) || !validPage(_sender.url) || !validPage(message.clip.sourceUrl)) {
          throw new Error("此平台未启用收藏");
        }
      }
      const target = message.type === "X_READER_CLIP_SPACESEVEN" ? (await chrome.storage.session.get("spaceTarget")).spaceTarget : null;
      if (target && target.origin !== base) throw new Error("请重新指定当前后台的收录单");
      const endpoint = test ? "/api/v1/thinking/intake-check" : target
        ? "/api/v1/thinking/intake/" + encodeURIComponent(XReaderSpace.targetId(target.id, base)) + "/material"
        : "/api/v1/thinking/intake";
      const res = await fetch(base + endpoint, {
        method: test ? "GET" : "POST", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(20000),
        headers: { Authorization: "Bearer " + spaceToken, "Content-Type": "application/json" },
        ...(!test && { body: JSON.stringify(message.clip) })
      });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error?.message || "提交失败，请检查后台地址");
      if (!test && typeof body.data?.id !== "string") throw new Error("后台未返回收录单编号");
      if (target) await chrome.storage.session.remove("spaceTarget");
      if (message.type === "X_READER_SPACE_SUPPLEMENT") {
        if (!body.data.waitingMaterial) throw new Error("收录单暂未等待素材，可打开收录单查看");
        const ticket = crypto.randomUUID();
        await chrome.storage.session.set({ ["upload-" + ticket]: { platform: message.clip.platform, sourceUrl: message.clip.sourceUrl, origin: base, intakeId: body.data.id } });
        await chrome.tabs.create({ url: chrome.runtime.getURL("src/intake-upload.html") + "#" + ticket });
        return { ok: true };
      }
      return test ? { ok: true } : { ok: true, waitingMaterial: Boolean(body.data.waitingMaterial), url: base + "/thinking/intake?id=" + encodeURIComponent(body.data.id) };
    })().then(sendResponse, (err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (message.type === "X_READER_TRANSLATE") {
    (async () => {
      try {
        const text = typeof message.text === "string" ? message.text.trim().slice(0, 60000) : "";
        if (!text) {
          sendResponse({ ok: false, error: "待翻译文本为空" });
          return;
        }
        const settings = await Storage.loadSettings();
        let result;
        if (settings.translateProvider === "ai" && settings.aiApiKey) {
          result = await translateViaAIChunked(text, settings);
        } else {
          result = await translateViaGoogleChunked(text, "zh-CN");
        }
        sendResponse({ ok: true, ...result });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || "翻译失败" });
      }
    })();
    return true;
  }

  if (message.type === "X_READER_TRANSLATE_BATCH") {
    (async () => {
      try {
        if (chrome.runtime?.id && _sender?.id !== chrome.runtime.id) {
          throw new Error("无效的翻译请求");
        }
        const rawItems = Array.isArray(message.items) ? message.items : [];
        if (rawItems.length === 0 || rawItems.length > 30) {
          throw new Error("批量翻译段落数量无效（需 1-30 段）");
        }
        const items = rawItems
          .map((item) => ({
            text: String(item?.text || "").trim().slice(0, 8000)
          }))
          .filter((item) => item.text.length > 0);
        if (items.length !== rawItems.length) {
          throw new Error("批量翻译中包含空段落");
        }
        const settings = await Storage.loadSettings();
        const result =
          settings.translateProvider === "ai" && settings.aiApiKey
            ? await translateBatchViaAI(items, settings)
            : await translateBatchViaGoogle(items, "zh-CN");
        sendResponse({ ok: true, ...result });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || "批量翻译失败" });
      }
    })();
    return true;
  }

  if (message.type === "X_READER_CLIP_NOTION") {
    (async () => {
      try {
        const settings = await Storage.loadSettings();
        const result = await clipToNotion(message.clip || {}, settings);
        sendResponse({ ok: true, ...result });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || "剪藏失败" });
      }
    })();
    return true;
  }

  return false;
});
