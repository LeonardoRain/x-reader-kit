importScripts("presets.js", "storage.js", "translate.js");

const Storage = globalThis.XAliasStorage;
const Translate = globalThis.XReaderTranslate;

async function translateViaGoogle(text, targetLang = "zh-CN") {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto" +
    `&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;

  const res = await fetch(url, { method: "GET" });
  if (!res.ok) {
    throw new Error(`Google 翻译请求失败 (HTTP ${res.status})`);
  }
  const data = await res.json();
  return {
    translated: Translate.parseGoogleTranslateResponse(data),
    providerLabel: "Google 翻译"
  };
}

async function translateViaAI(text, config) {
  const baseUrl = (config.aiBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = config.aiModel || "gpt-4o-mini";
  const apiKey = (config.aiApiKey || "").trim();
  if (!apiKey) {
    throw new Error("未配置 AI API Key，请先在扩展设置中填写或切换回免费翻译");
  }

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
          content:
            "你是一位精通 AI 与软件工程的专业译者。请将用户的 X (Twitter) 推文自然准确地翻译为简体中文，保留专业术语、代码标识符和 @提及，不要添加额外解释。"
        },
        { role: "user", content: text }
      ]
    })
  });

  if (!res.ok) {
    throw new Error(`AI 翻译接口请求失败 (HTTP ${res.status})`);
  }
  const data = await res.json();
  const translated = data?.choices?.[0]?.message?.content?.trim();
  if (!translated) {
    throw new Error("AI 接口未返回有效译文");
  }
  return {
    translated,
    providerLabel: `AI 精翻 (${model})`
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "X_READER_TRANSLATE") return false;

  (async () => {
    try {
      const text = typeof message.text === "string" ? message.text.trim().slice(0, 4000) : "";
      if (!text) {
        sendResponse({ ok: false, error: "待翻译文本为空" });
        return;
      }
      const settings = await Storage.loadSettings();
      let result;
      if (settings.translateProvider === "ai" && settings.aiApiKey) {
        result = await translateViaAI(text, settings);
      } else {
        result = await translateViaGoogle(text, "zh-CN");
      }
      sendResponse({ ok: true, ...result });
    } catch (err) {
      sendResponse({ ok: false, error: err.message || "翻译失败" });
    }
  })();

  return true; // keep message channel open for async response
});
