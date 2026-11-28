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

  const api = {
    needsTranslation,
    parseGoogleTranslateResponse
  };

  root.XReaderTranslate = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
