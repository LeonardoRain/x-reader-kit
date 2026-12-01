import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Presets = require("../src/presets.js");
const Metrics = require("../src/metrics.js");
const Filter = require("../src/filter.js");
const Translate = require("../src/translate.js");
const Notion = require("../src/notion.js");
const Storage = require("../src/storage.js");

test("presets contain all 67 expected accounts with valid categories and non-empty labels", () => {
  const entries = Object.entries(Presets.PRESET_ALIASES);
  assert.equal(entries.length, 67);

  for (const [handle, item] of entries) {
    assert.equal(Storage.normalizeHandle(handle), handle, `handle ${handle} must be normalized`);
    assert.ok(item.label && item.label.length <= Storage.MAX_LABEL_LENGTH, `label valid for ${handle}`);
    assert.ok(Presets.CATEGORIES[item.category], `category valid for ${handle}`);
  }
});

test("normalizeHandle strips @, whitespace, and lowercases valid handles", () => {
  assert.equal(Storage.normalizeHandle("  @Sama "), "sama");
  assert.equal(Storage.normalizeHandle("@@OfficialLoganK"), "officiallogank");
  assert.equal(Storage.normalizeHandle("bad handle!"), "");
  assert.equal(Storage.normalizeHandle(""), "");
  assert.equal(Storage.normalizeHandle(null), "");
});

test("sanitizeEntry enforces length bounds and falls back to custom category", () => {
  const entry = Storage.sanitizeEntry({
    label: "A".repeat(100),
    category: "unknown-cat",
    note: "B".repeat(300)
  });
  assert.equal(entry.label.length, Storage.MAX_LABEL_LENGTH);
  assert.equal(entry.note.length, Storage.MAX_NOTE_LENGTH);
  assert.equal(entry.category, "custom");
  assert.equal(Storage.sanitizeEntry({ label: "   " }), null);
});

test("mergeAliases respects overwriteExisting flag", () => {
  const base = { sama: { label: "我的自定义备注", category: "custom", note: "" } };
  const incoming = {
    sama: { label: "OpenAI 掌门人", category: "ai-leaders", note: "" },
    bcherny: { label: "Claude Code 创造者", category: "ai-leaders", note: "" }
  };

  const keepExisting = Storage.mergeAliases(base, incoming, false);
  assert.equal(keepExisting.sama.label, "我的自定义备注");
  assert.equal(keepExisting.bcherny.label, "Claude Code 创造者");

  const overwrite = Storage.mergeAliases(base, incoming, true);
  assert.equal(overwrite.sama.label, "OpenAI 掌门人");
});

test("exportAliasesJson and parseImportedJson round-trip cleanly", () => {
  const sample = {
    sama: { label: "OpenAI 掌门人", category: "ai-leaders", note: "Sam Altman" }
  };
  const json = Storage.exportAliasesJson(sample);
  const parsed = Storage.parseImportedJson(json);
  assert.deepEqual(parsed, sample);
});

test("parseImportedJson rejects invalid JSON and empty payloads", () => {
  assert.throws(() => Storage.parseImportedJson("{invalid"), /JSON 格式解析失败/);
  assert.throws(() => Storage.parseImportedJson("{}"), /未在 JSON 中找到有效/);
});

test("regression: ASCII-prefixed badge text next to @handle never corrupts handle extraction", () => {
  const { extractHandleFromContainer } = require("../src/content.js");

  // Simulate X tweet header with @MarkBaii and injected badge "AI 订阅与实测笔记"
  const fakeAnchor = {
    getAttribute(attr) {
      return attr === "href" ? "/MarkBaii" : null;
    }
  };
  const fakeContainerWithLink = {
    innerText: "MarkBai｜鲸鱼娘的人类运营\n@MarkBaiiAI 订阅与实测笔记\n· 11月26日",
    querySelectorAll(sel) {
      if (sel === 'a[href^="/"]') return [fakeAnchor];
      return [];
    }
  };
  assert.equal(extractHandleFromContainer(fakeContainerWithLink), "markbaii");

  // Simulate X profile header without <a> link, with leaf @handle span + injected badge span
  const handleSpan = {
    children: [],
    textContent: "@MarkBaii",
    closest() { return null; }
  };
  const badgeSpan = {
    children: [],
    textContent: "AI 订阅与实测笔记",
    closest(sel) { return sel.includes("data-x-alias-badge") ? this : null; }
  };
  const fakeProfileHeader = {
    innerText: "MarkBai\n@MarkBaiiAI 订阅与实测笔记",
    querySelectorAll(sel) {
      if (sel === 'a[href^="/"]') return [];
      if (sel === "span") return [badgeSpan, handleSpan];
      return [];
    }
  };
  assert.equal(extractHandleFromContainer(fakeProfileHeader), "markbaii");
});

test("metrics: parseCompactNumber parses Chinese & English counts", () => {
  assert.equal(Metrics.parseCompactNumber("7.3万"), 73000);
  assert.equal(Metrics.parseCompactNumber("12.5K"), 12500);
  assert.equal(Metrics.parseCompactNumber("1.2M"), 1200000);
  assert.equal(Metrics.parseCompactNumber("3,420"), 3420);
  assert.equal(Metrics.parseCompactNumber("invalid"), null);
});

test("metrics: computeVelocity classifies normal, warm, and hot levels", () => {
  const now = 1700000000000;
  const twoHoursAgo = now - 2 * 3600000;

  const normal = Metrics.computeVelocity(800, twoHoursAgo, now);
  assert.equal(normal.level, "normal");
  assert.equal(normal.label, "400/h");

  const warm = Metrics.computeVelocity(4000, twoHoursAgo, now);
  assert.equal(warm.level, "warm");
  assert.equal(warm.label, "2K/h");

  const hot = Metrics.computeVelocity(30000, twoHoursAgo, now);
  assert.equal(hot.level, "hot");
  assert.equal(hot.label, "15K/h");
});

test("metrics: computeMedian and computeViralMultiple detect 3x+ viral posts", () => {
  const median = Metrics.computeMedian([500, 1200, 1000, 15000, 900]);
  assert.equal(median, 1000);

  const viral = Metrics.computeViralMultiple(4200, median);
  assert.equal(viral.isViral, true);
  assert.equal(viral.label, "4.2×");

  const nonViral = Metrics.computeViralMultiple(1800, median);
  assert.equal(nonViral.isViral, false);
});

test("filter: flags spam replies without false positives on AI/tech comments", () => {
  assert.equal(Filter.evaluateCommentNoise("同城约炮上门服务点击主页看完整").flagged, true);
  assert.equal(Filter.evaluateCommentNoise("加微信 abc12345 免费领课程").flagged, true);
  assert.equal(Filter.evaluateCommentNoise("🔞💦🍑🔥").flagged, true);

  assert.equal(Filter.evaluateCommentNoise("Claude Code 和 Codex 的 MCP 架构对比写得很清楚！").flagged, false);
  assert.equal(Filter.evaluateCommentNoise("Great breakdown of transformer attention scaling.").flagged, false);
});

test("storage: sanitizeSettings and mergeHotPosts work cleanly", () => {
  const s = Storage.sanitizeSettings({ enableVelocity: false, unknownFlag: true });
  assert.equal(s.enableVelocity, false);
  assert.equal(s.enableAliasBadges, true);
  assert.equal("unknownFlag" in s, false);

  const merged = Storage.mergeHotPosts(
    [{ url: "https://x.com/a/status/1", handle: "a", views: 2000, perHour: 1200, seenAt: 100 }],
    [
      { url: "https://x.com/a/status/1", handle: "a", views: 5000, perHour: 2500, seenAt: 200 },
      { url: "https://x.com/b/status/2", handle: "b", views: 9000, perHour: 3000, seenAt: 300 }
    ]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].url, "https://x.com/b/status/2");
  assert.equal(merged[1].views, 5000);
});

test("storage: X column width defaults for old settings and accepts only whole percentages from 100 to 200", () => {
  assert.equal(Storage.sanitizeSettings({ enableCleanSidebar: false }).primaryColumnWidthPercent, 150);
  for (const width of [100, 125, 200]) {
    assert.equal(Storage.sanitizeSettings({ primaryColumnWidthPercent: width }).primaryColumnWidthPercent, width);
  }
  for (const width of [99, 201, 150.5, "175", NaN]) {
    assert.equal(Storage.sanitizeSettings({ primaryColumnWidthPercent: width }).primaryColumnWidthPercent, 150);
  }
});

test("translate: needsTranslation distinguishes English posts from Chinese posts with tech terms", () => {
  assert.equal(
    Translate.needsTranslation("It feels almost inevitable to me that there are a few more big steps in AI progress."),
    true
  );
  assert.equal(
    Translate.needsTranslation("今天研究了一下 Claude Code 和 Codex 的 MCP 架构对比，太强了！"),
    false
  );
  assert.equal(Translate.needsTranslation("https://example.com @sama #AI"), false);
  assert.equal(Translate.needsTranslation("Yes!"), false);
});

test("translate: parseGoogleTranslateResponse joins translated segments cleanly", () => {
  const sample = [
    [
      ["对我来说这几乎是不可避免的，", "It feels almost inevitable to me,", null, null, 1],
      ["AI 在推理方面还有几大步要走。", "AI has a few big steps in reasoning.", null, null, 1]
    ],
    null,
    "en"
  ];
  assert.equal(
    Translate.parseGoogleTranslateResponse(sample),
    "对我来说这几乎是不可避免的，AI 在推理方面还有几大步要走。"
  );
});

test("notion: extractNotionId parses URLs, raw 32-hex IDs, and dashed UUIDs", () => {
  assert.equal(
    Notion.extractNotionId("https://www.notion.so/X-Notes-41a83fd1f97d819b9581c3d00e7c5224?pvs=4"),
    "41a83fd1-f97d-819b-9581-c3d00e7c5224"
  );
  assert.equal(
    Notion.extractNotionId("41a83fd1f97d819b9581c3d00e7c5224"),
    "41a83fd1-f97d-819b-9581-c3d00e7c5224"
  );
  assert.equal(Notion.extractNotionId("not-an-id"), "");
});

test("notion: buildNotionPagePayload creates valid page and database payloads with translation and images", () => {
  const payload = Notion.buildNotionPagePayload(
    {
      handle: "sama",
      authorName: "Sam Altman",
      aliasLabel: "OpenAI 掌门人",
      url: "https://x.com/sama/status/123",
      text: "Hello AGI world",
      translated: "你好 AGI 世界",
      publishedAt: "2026/11/28 22:00",
      viewsText: "12万",
      images: ["https://pbs.twimg.com/media/abc.jpg"]
    },
    {
      notionParentType: "page",
      notionTargetId: "https://www.notion.so/My-Hub-41a83fd1f97d819b9581c3d00e7c5224"
    }
  );
  assert.equal(payload.parent.page_id, "41a83fd1-f97d-819b-9581-c3d00e7c5224");
  assert.ok(payload.properties.title.title[0].text.content.includes("@sama"));
  assert.ok(payload.children.some((b) => b.type === "callout"));
  assert.ok(payload.children.some((b) => b.type === "image"));
  // Regression guard: Notion API rejects non-emoji Unicode symbols like 𝕏 in icon.emoji
  const emojiRe = /\p{Extended_Pictographic}/u;
  assert.match(payload.icon.emoji, emojiRe);
  const calloutBlock = payload.children.find((b) => b.type === "callout");
  assert.match(calloutBlock.callout.icon.emoji, emojiRe);

  const dbPayload = Notion.buildNotionPagePayload(
    {
      handle: "dotey",
      text: "测试数据库归档正文内容",
      summary: "一句话总结：测试数据库归档",
      url: "https://x.com/dotey/status/456"
    },
    {
      notionParentType: "database",
      notionTargetId: "42683fd1f97d80a08c86fdc009039710",
      notionTitleProp: "帖子链接",
      notionSummaryProp: "概览"
    },
    {
      properties: {
        "帖子链接": { type: "title" },
        "概览": { type: "rich_text" }
      }
    }
  );
  assert.equal(dbPayload.parent.database_id, "42683fd1-f97d-80a0-8c86-fdc009039710");
  assert.equal(dbPayload.properties["帖子链接"].title[0].text.content, "https://x.com/dotey/status/456");
  assert.equal(dbPayload.properties["帖子链接"].title[0].text.link.url, "https://x.com/dotey/status/456");
  assert.equal(dbPayload.properties["概览"].rich_text[0].text.content, "一句话总结：测试数据库归档");
});
