import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Presets = require("../src/presets.js");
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
