(function (root) {
  /**
   * Determine whether a tweet text is primarily non-Chinese and worth offering a translate button.
   * Strips URLs, @mentions, hashtags, and punctuation so Chinese tweets containing English tech
   * terms (like "Claude Code", "MCP", "Agent") are NOT misclassified as foreign posts.
   */
  function needsTranslation(rawText) {
    if (typeof rawText !== "string") return false;
    const stripped = rawText
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/@[A-Za-z0-9_]+/g, " ")
      .replace(/#[\w\u4e00-\u9fff]+/g, " ")
      .replace(/[\d\s\p{P}\p{S}]+/gu, "")
      .trim();

    if (stripped.length < 8) return false;

    const cjkMatches = stripped.match(/[\u4e00-\u9fff]/g) || [];
    const cjkRatio = cjkMatches.length / stripped.length;
    if (cjkRatio >= 0.2) return false;

    // Must contain some non-CJK letters (Latin, Japanese kana, Korean Hangul, Cyrillic, etc.)
    return /[A-Za-z\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff]/.test(stripped);
  }

  /**
   * Parse Google Translate gtx JSON response array into plain translated string.
   */
  function parseGoogleTranslateResponse(data) {
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error("翻译服务返回格式异常");
    }
    const text = data[0]
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
      .join("")
      .trim();
    if (!text) {
      throw new Error("未获取到有效译文");
    }
    return text;
  }

  /**
   * Determine whether an individual block inside a foreign-language article should be translated.
   * More permissive than needsTranslation() so short lines like "Go to school." or "Why?" are kept.
   */
  function isTranslatableBlockText(rawText) {
    if (typeof rawText !== "string") return false;
    const stripped = rawText
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/@[A-Za-z0-9_]+/g, " ")
      .replace(/#[\w\u4e00-\u9fff]+/g, " ")
      .replace(/[\d\s\p{P}\p{S}]+/gu, "")
      .trim();

    if (stripped.length < 1) return false;

    const cjkMatches = stripped.match(/[\u4e00-\u9fff]/g) || [];
    const cjkRatio = cjkMatches.length / stripped.length;
    if (cjkRatio >= 0.5) return false;

    return /[A-Za-z\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff]/.test(stripped);
  }

  function splitSegmentByLimit(segment, maxChars, regex) {
    const pieces = regex ? segment.split(regex) : [];
    if (pieces.length <= 1) return null;
    const joiner = regex.source.includes("\\n") ? "\n" : " ";
    const out = [];
    let current = "";
    for (const part of pieces) {
      const candidate = current ? `${current}${joiner}${part}` : part;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) out.push(current);
        current = part;
      }
    }
    if (current) out.push(current);
    return out;
  }

  function hardSliceText(text, maxChars) {
    const out = [];
    for (let i = 0; i < text.length; i += maxChars) {
      out.push(text.slice(i, i + maxChars));
    }
    return out;
  }

  /**
   * Split plain text into chunks each <= maxChars, preferring paragraph, line, and sentence boundaries.
   */
  function chunkTextByLength(text, maxChars = 2200) {
    const clean = typeof text === "string" ? text.trim() : "";
    if (!clean) return [];
    if (clean.length <= maxChars) return [clean];

    const paragraphs = clean.split(/\n{2,}/);
    const units = [];

    for (const para of paragraphs) {
      if (para.length <= maxChars) {
        units.push(para);
        continue;
      }
      const lineParts = splitSegmentByLimit(para, maxChars, /\n/) || [para];
      for (const linePart of lineParts) {
        if (linePart.length <= maxChars) {
          units.push(linePart);
          continue;
        }
        const sentenceParts =
          splitSegmentByLimit(linePart, maxChars, /(?<=[.!?。！？])\s+/) || [linePart];
        for (const sentPart of sentenceParts) {
          if (sentPart.length <= maxChars) {
            units.push(sentPart);
          } else {
            units.push(...hardSliceText(sentPart, maxChars));
          }
        }
      }
    }

    const chunks = [];
    let current = "";
    for (const unit of units) {
      if (!unit) continue;
      const candidate = current ? `${current}\n\n${unit}` : unit;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        current = unit;
      }
    }
    if (current) chunks.push(current);
    return chunks;
  }

  /**
   * Group consecutive { text, ... } items into batches respecting both maxChars and maxItems.
   * Oversized single items are emitted as a 1-item batch and never dropped.
   */
  function batchBlocks(items, { maxChars = 2200, maxItems = 20 } = {}) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const batches = [];
    let current = [];
    let currentChars = 0;

    for (const item of items) {
      const len = typeof item?.text === "string" ? item.text.length : 0;
      const wouldExceed =
        current.length > 0 &&
        (current.length >= maxItems || currentChars + len > maxChars);
      if (wouldExceed) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }
      current.push(item);
      currentChars += len;
      if (currentChars >= maxChars || current.length >= maxItems) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }
    }
    if (current.length > 0) {
      batches.push(current);
    }
    return batches;
  }

  /**
   * Format items into an unambiguous delimited prompt that preserves internal newlines and quotes.
   */
  function formatBatchPrompt(items) {
    return (Array.isArray(items) ? items : [])
      .map((item, idx) => `<<<SEG_${idx}>>>\n${item?.text || ""}`)
      .join("\n");
  }

  /**
   * Parse delimited <<<SEG_i>>> AI output into an array of length expectedCount.
   * Missing or empty segments stay null so callers can retry only the missing slots.
   */
  function parseBatchTranslation(rawOutput, expectedCount) {
    const count = Number.isInteger(expectedCount) && expectedCount > 0 ? expectedCount : 0;
    if (count === 0) return [];
    const results = new Array(count).fill(null);
    if (typeof rawOutput !== "string") return results;

    let cleaned = rawOutput.trim();
    const fenceMatch = cleaned.match(/^```(?:[a-zA-Z0-9_-]+)?\s*\n([\s\S]*?)\n?```\s*$/);
    if (fenceMatch) {
      cleaned = fenceMatch[1].trim();
    }

    const markerRe = /<<<SEG_(\d+)>>>\s*([\s\S]*?)(?=<<<SEG_\d+>>>|$)/g;
    let foundMarker = false;
    let match;
    while ((match = markerRe.exec(cleaned)) !== null) {
      foundMarker = true;
      const idx = Number(match[1]);
      if (Number.isInteger(idx) && idx >= 0 && idx < count) {
        const val = match[2].trim();
        results[idx] = val || null;
      }
    }

    if (!foundMarker && count === 1) {
      results[0] = cleaned || null;
    }

    return results;
  }

  /**
   * Extract clean text from a DOM node while ignoring extension-injected nodes ([data-x-reader-el]).
   * Uses childNodes traversal rather than innerText so it works identically in Chrome and linkedom.
   */
  function getCleanBlockText(el) {
    if (!el) return "";
    const parts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        parts.push(node.nodeValue || "");
        return;
      }
      if (node.nodeType !== 1) return;
      if (typeof node.hasAttribute === "function" && node.hasAttribute("data-x-reader-el")) {
        return;
      }
      const tag = (node.tagName || "").toUpperCase();
      if (tag === "BR") {
        parts.push("\n");
        return;
      }
      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i]);
      }
    };
    walk(el);
    return parts.join("").replace(/\r\n?/g, "\n").trim();
  }

  function classifyArticleBlockKind(el) {
    const tag = (el.tagName || "").toUpperCase();
    const cls = typeof el.className === "string" ? el.className : "";
    if (/^H[1-4]$/.test(tag) || /longform-header/.test(cls)) return "heading";
    if (tag === "BLOCKQUOTE" || /longform-blockquote/.test(cls)) return "blockquote";
    if (tag === "LI" || /list-item/.test(cls)) return "list-item";
    return "paragraph";
  }

  function shouldSkipArticleBlock(el, bodyRoot) {
    if (!el) return true;
    const tag = (el.tagName || "").toUpperCase();
    const cls = typeof el.className === "string" ? el.className : "";
    if (
      tag === "SECTION" ||
      tag === "PRE" ||
      tag === "CODE" ||
      tag === "FIGURE" ||
      (typeof el.getAttribute === "function" && el.getAttribute("contenteditable") === "false") ||
      /code-block/i.test(cls)
    ) {
      return true;
    }

    let parent = el.parentElement;
    while (parent && parent !== bodyRoot) {
      const pTag = (parent.tagName || "").toUpperCase();
      const pTestId = typeof parent.getAttribute === "function" ? parent.getAttribute("data-testid") : "";
      const pEditable = typeof parent.getAttribute === "function" ? parent.getAttribute("contenteditable") : "";
      const pBlock = typeof parent.getAttribute === "function" ? parent.getAttribute("data-block") : "";
      if (
        pBlock === "true" ||
        (pTag === "SECTION" && pEditable === "false") ||
        pTestId === "quoteTweet" ||
        pTestId === "tweetPhoto" ||
        pTag === "PRE" ||
        pTag === "CODE" ||
        (typeof parent.hasAttribute === "function" && parent.hasAttribute("data-x-reader-el"))
      ) {
        return true;
      }
      parent = parent.parentElement;
    }
    return false;
  }

  /**
   * Extract translatable title + body blocks from an X Article ([data-testid="twitterArticleReadView"]).
   */
  function extractArticleBlocks(articleReadView) {
    if (!articleReadView) {
      return { titleEl: null, titleText: "", blocks: [], fullText: "" };
    }

    const blocks = [];
    const titleEl = articleReadView.querySelector('[data-testid="twitter-article-title"]');
    const titleText = titleEl ? getCleanBlockText(titleEl) : "";
    if (titleEl && isTranslatableBlockText(titleText)) {
      blocks.push({
        index: blocks.length,
        element: titleEl,
        kind: "title",
        text: titleText
      });
    }

    const bodyRoot =
      articleReadView.querySelector('[data-testid="twitterArticleRichTextView"]') || articleReadView;
    const dataBlocks = Array.from(bodyRoot.querySelectorAll('[data-block="true"]'));
    const candidates =
      dataBlocks.length > 0
        ? dataBlocks
        : Array.from(bodyRoot.querySelectorAll("h1, h2, h3, h4, p, blockquote, li"));

    const bodyTexts = [];
    for (const el of candidates) {
      if (titleEl && (el === titleEl || (typeof titleEl.contains === "function" && titleEl.contains(el)))) {
        continue;
      }
      if (shouldSkipArticleBlock(el, bodyRoot)) continue;
      const text = getCleanBlockText(el);
      if (!text || !isTranslatableBlockText(text)) continue;
      bodyTexts.push(text);
      blocks.push({
        index: blocks.length,
        element: el,
        kind: classifyArticleBlockKind(el),
        text
      });
    }

    const fullText = [titleText, ...bodyTexts].filter(Boolean).join("\n\n");
    return { titleEl, titleText, blocks, fullText };
  }

  const api = {
    needsTranslation,
    parseGoogleTranslateResponse,
    isTranslatableBlockText,
    chunkTextByLength,
    batchBlocks,
    formatBatchPrompt,
    parseBatchTranslation,
    getCleanBlockText,
    extractArticleBlocks
  };

  root.XReaderTranslate = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
