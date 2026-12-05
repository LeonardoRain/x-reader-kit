import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseHTML } from "linkedom";

const require = createRequire(import.meta.url);
const Translate = require("../src/translate.js");

const source = (name) => readFileSync(new URL("../src/" + name, import.meta.url), "utf8");

function createBackgroundHarness(initialSettings, fetchImpl) {
  const requests = [];
  const storage = {
    x_reader_settings_v1: { ...initialSettings }
  };
  let handler;

  const chrome = {
    runtime: {
      id: "fixture-ext",
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: {
        addListener: (fn) => {
          handler = fn;
        }
      }
    },
    storage: {
      local: {
        async get(keys) {
          return Object.fromEntries([].concat(keys).map((k) => [k, storage[k]]));
        }
      }
    }
  };

  const sandbox = vm.createContext({
    URL,
    AbortSignal,
    Response,
    setTimeout,
    clearTimeout,
    chrome,
    fetch: async (url, init) => {
      requests.push({ url, init });
      return fetchImpl(url, init, requests.length);
    }
  });
  sandbox.importScripts = (...names) =>
    names.forEach((name) => vm.runInContext(source(name), sandbox));
  vm.runInContext(source("background.js"), sandbox);

  const send = (message, id = "fixture-ext", url = "https://x.com/thedankoe/status/1") =>
    new Promise((resolve) => handler(message, { id, url }, resolve));

  return { requests, send, storage };
}

test("isTranslatableBlockText keeps short foreign lines and skips non-translatable blocks", () => {
  assert.equal(Translate.isTranslatableBlockText("Go to school."), true);
  assert.equal(Translate.isTranslatableBlockText("Why?"), true);
  assert.equal(Translate.isTranslatableBlockText("I – The 3 ingredients"), true);

  assert.equal(Translate.isTranslatableBlockText(""), false);
  assert.equal(Translate.isTranslatableBlockText("   "), false);
  assert.equal(Translate.isTranslatableBlockText("https://x.com/thedankoe"), false);
  assert.equal(Translate.isTranslatableBlockText("@thedankoe #writing"), false);
  assert.equal(Translate.isTranslatableBlockText("12345 — 67890"), false);
  assert.equal(Translate.isTranslatableBlockText("这是一段中文说明，包含 AI 词汇"), false);
});

test("chunkTextByLength splits long text without losing content", () => {
  const paras = Array.from({ length: 12 }, (_, i) => `Paragraph ${i}: ` + "word ".repeat(80).trim());
  const full = paras.join("\n\n");
  const chunks = Translate.chunkTextByLength(full, 1200);
  assert.ok(chunks.length >= 4);
  for (const c of chunks) {
    assert.ok(c.length <= 1200, `chunk length ${c.length} exceeded 1200`);
  }
  assert.equal(chunks.join("\n\n"), full);

  const hugeToken = "A".repeat(2500);
  const sliced = Translate.chunkTextByLength(hugeToken, 1000);
  assert.deepEqual(sliced.map((s) => s.length), [1000, 1000, 500]);
  assert.equal(sliced.join(""), hugeToken);
});

test("batchBlocks respects maxChars, maxItems, and keeps oversized single blocks", () => {
  const items = [
    { index: 0, text: "a".repeat(600) },
    { index: 1, text: "b".repeat(600) },
    { index: 2, text: "c".repeat(3000) },
    { index: 3, text: "d".repeat(100) },
    { index: 4, text: "e".repeat(100) }
  ];
  const batches = Translate.batchBlocks(items, { maxChars: 1500, maxItems: 2 });
  assert.equal(batches.length, 3);
  assert.deepEqual(batches[0].map((x) => x.index), [0, 1]);
  assert.deepEqual(batches[1].map((x) => x.index), [2]);
  assert.deepEqual(batches[2].map((x) => x.index), [3, 4]);
});

test("formatBatchPrompt and parseBatchTranslation handle multiline blocks, code fences, and missing slots", () => {
  const items = [
    { text: "Title line" },
    { text: "Quote line 1\n\nQuote line 2" },
    { text: "Closing line" }
  ];
  const prompt = Translate.formatBatchPrompt(items);
  assert.match(prompt, /<<<SEG_0>>>\nTitle line/);
  assert.match(prompt, /<<<SEG_1>>>\nQuote line 1\n\nQuote line 2/);

  const wrappedOutput = [
    "```text",
    "<<<SEG_0>>>",
    "标题行",
    "<<<SEG_1>>>",
    "引文第一段\n\n引文第二段",
    "<<<SEG_2>>>",
    "结束行",
    "```"
  ].join("\n");
  assert.deepEqual(Translate.parseBatchTranslation(wrappedOutput, 3), [
    "标题行",
    "引文第一段\n\n引文第二段",
    "结束行"
  ]);

  const missingMiddle = "<<<SEG_0>>>\n标题\n<<<SEG_2>>>\n结尾";
  assert.deepEqual(Translate.parseBatchTranslation(missingMiddle, 3), [
    "标题",
    null,
    "结尾"
  ]);

  assert.deepEqual(Translate.parseBatchTranslation("单独一行译文", 1), ["单独一行译文"]);
});

test("extractArticleBlocks extracts X Article title/body blocks cleanly and ignores dividers, images, code, and injected translations", () => {
  const html = `
    <article data-testid="tweet">
      <div data-testid="twitterArticleReadView">
        <div data-testid="twitter-article-title">If you have multiple interests</div>
        <div data-testid="twitterArticleRichTextView">
          <div data-testid="longformRichTextComponent">
            <div data-contents="true">
              <div class="longform-unstyled" data-block="true"><span>Go to school.</span></div>
              <div>
                <h2 class="longform-header-two" data-block="true"><span>I – The 3 ingredients</span></h2>
              </div>
              <blockquote class="longform-blockquote" data-block="true">
                <span>First line<br/>Second line</span>
                <div class="x-reader-article-trans" data-x-reader-el="article-trans">已注入的译文应被忽略</div>
              </blockquote>
              <ul class="public-DraftStyleDefault-ul">
                <li class="longform-unordered-list-item" data-block="true"><span>List item one</span></li>
              </ul>
              <section data-block="true" contenteditable="false"><div role="separator"></div></section>
              <section data-block="true" contenteditable="false"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/x.jpg"/></div></section>
              <pre data-block="true"><code>const x = 1;</code></pre>
            </div>
          </div>
        </div>
      </div>
    </article>
  `;
  const { document } = parseHTML(html);
  const readView = document.querySelector('[data-testid="twitterArticleReadView"]');
  const res = Translate.extractArticleBlocks(readView);

  assert.equal(res.titleText, "If you have multiple interests");
  assert.equal(res.blocks.length, 5);
  assert.deepEqual(
    res.blocks.map((b) => ({ index: b.index, kind: b.kind, text: b.text })),
    [
      { index: 0, kind: "title", text: "If you have multiple interests" },
      { index: 1, kind: "paragraph", text: "Go to school." },
      { index: 2, kind: "heading", text: "I – The 3 ingredients" },
      { index: 3, kind: "blockquote", text: "First line\nSecond line" },
      { index: 4, kind: "list-item", text: "List item one" }
    ]
  );
  assert.equal(res.fullText.includes("已注入的译文应被忽略"), false);
  assert.equal(res.fullText.includes("const x = 1"), false);
});

test("background X_READER_TRANSLATE translates >4000 char posts without truncation for AI and Google", async () => {
  const longText = Array.from({ length: 6 }, (_, i) => `Section ${i}: ` + "hello ".repeat(150).trim()).join("\n\n");
  assert.ok(longText.length > 5000);

  const aiHarness = createBackgroundHarness(
    {
      translateProvider: "ai",
      aiBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      aiModel: "gemini-3.5-flash-lite",
      aiApiKey: "fixture-ai-key"
    },
    async (url, init) => {
      assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
      assert.equal(init.headers.Authorization, "Bearer fixture-ai-key");
      const body = JSON.parse(init.body);
      assert.equal(body.model, "gemini-3.5-flash-lite");
      const content = body.messages[1].content;
      const tags = content.match(/Section \d+/g) || [];
      return Response.json({
        choices: [{ message: { content: `ZH(${tags.join(",")})` } }]
      });
    }
  );

  const aiRes = await aiHarness.send({ type: "X_READER_TRANSLATE", text: longText });
  assert.equal(aiRes.ok, true);
  assert.ok(aiHarness.requests.length >= 2);
  assert.match(aiRes.translated, /Section 0/);
  assert.match(aiRes.translated, /Section 5/);

  const googleHarness = createBackgroundHarness(
    { translateProvider: "google" },
    async (url) => {
      const q = new URL(url).searchParams.get("q") || "";
      assert.ok(q.length <= 1200);
      return Response.json([[["译:" + q.slice(0, 10), q]]]);
    }
  );
  const gRes = await googleHarness.send({ type: "X_READER_TRANSLATE", text: longText });
  assert.equal(gRes.ok, true);
  assert.ok(googleHarness.requests.length >= 4);
  assert.match(gRes.translated, /译:Section 0/);
});

test("background X_READER_TRANSLATE_BATCH reuses AI key, fills missing markers, retries 429, and falls back to Google", async () => {
  // 1. Missing marker fallback + HTTP 429 retry once
  let callCount = 0;
  const aiHarness = createBackgroundHarness(
    {
      translateProvider: "ai",
      aiBaseUrl: "https://api.example.test/v1/",
      aiModel: "gemini-3.5-flash-lite",
      aiApiKey: "fixture-ai-key"
    },
    async (_url, init) => {
      callCount++;
      const body = JSON.parse(init.body);
      if (callCount === 1) {
        return new Response("rate limited", { status: 429 });
      }
      if (callCount === 2) {
        // Deliberately omit <<<SEG_1>>> to verify per-slot fallback
        return Response.json({
          choices: [{ message: { content: "<<<SEG_0>>>\n第一段\n<<<SEG_2>>>\n第三段" } }]
        });
      }
      // Single-item retry for missing SEG_1
      assert.equal(body.messages[1].content, "Second block");
      return Response.json({
        choices: [{ message: { content: "第二段补全" } }]
      });
    }
  );

  const batchRes = await aiHarness.send({
    type: "X_READER_TRANSLATE_BATCH",
    items: [{ text: "First block" }, { text: "Second block" }, { text: "Third block" }]
  });
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.provider, "ai");
  assert.deepEqual([...batchRes.translations], ["第一段", "第二段补全", "第三段"]);
  assert.equal(callCount, 3);

  // 2. Google fallback
  const googleHarness = createBackgroundHarness(
    { translateProvider: "google" },
    async (url) => {
      const q = new URL(url).searchParams.get("q");
      assert.equal(q, "Alpha\n\nBeta");
      return Response.json([[["甲\n\n乙", q]]]);
    }
  );
  const gBatch = await googleHarness.send({
    type: "X_READER_TRANSLATE_BATCH",
    items: [{ text: "Alpha" }, { text: "Beta" }]
  });
  assert.equal(gBatch.ok, true);
  assert.equal(gBatch.provider, "google");
  assert.deepEqual([...gBatch.translations], ["甲", "乙"]);

  // 3. Rejects unauthorized sender and invalid item counts
  const badSender = await aiHarness.send(
    { type: "X_READER_TRANSLATE_BATCH", items: [{ text: "Hi" }] },
    "other-extension"
  );
  assert.equal(badSender.ok, false);
  const emptyItems = await aiHarness.send({ type: "X_READER_TRANSLATE_BATCH", items: [] });
  assert.equal(emptyItems.ok, false);
});
