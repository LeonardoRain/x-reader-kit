(function (root) {
  /**
   * Extract a canonical 32-char Notion UUID (with hyphens) from either a raw ID or a full Notion URL.
   * Examples:
   *  - "https://www.notion.so/My-Notes-41a83fd1f97d819b9581c3d00e7c5224" -> "41a83fd1-f97d-819b-9581-c3d00e7c5224"
   *  - "41a83fd1f97d819b9581c3d00e7c5224" -> "41a83fd1-f97d-819b-9581-c3d00e7c5224"
   */
  function extractNotionId(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed) return "";

    // Match dashed UUID first
    const dashed = trimmed.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
    if (dashed) return dashed[1].toLowerCase();

    // Match 32-hex ID (typically at end of Notion URL path before ?query)
    const noQuery = trimmed.split("?")[0].split("#")[0];
    const hex32 = noQuery.match(/([0-9a-fA-F]{32})(?:[^0-9a-fA-F]|$)/);
    if (!hex32) return "";
    const h = hex32[1].toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  function chunkText(text, maxLen = 1900) {
    const clean = String(text || "").trim();
    if (!clean) return [];
    const chunks = [];
    for (let i = 0; i < clean.length; i += maxLen) {
      chunks.push(clean.slice(i, i + maxLen));
    }
    return chunks;
  }

  function makeParagraphBlocks(text) {
    const paragraphs = String(text || "")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const blocks = [];
    for (const p of paragraphs) {
      for (const chunk of chunkText(p, 1900)) {
        blocks.push({
          object: "block",
          type: "paragraph",
          paragraph: {
            rich_text: [{ type: "text", text: { content: chunk } }]
          }
        });
      }
    }
    return blocks;
  }

  function buildFallbackSummary(clip) {
    const base = String(clip.summary || clip.translated || clip.text || "")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!base) return "";
    return base.length > 140 ? `${base.slice(0, 140)}…` : base;
  }

  function makePropertyValue(propType, value, linkUrl) {
    const str = String(value || "").trim();
    if (!str) return null;
    if (propType === "url") {
      return { url: linkUrl || str };
    }
    if (propType === "title") {
      return {
        title: [
          {
            type: "text",
            text: linkUrl ? { content: str.slice(0, 200), link: { url: linkUrl } } : { content: str.slice(0, 200) }
          }
        ]
      };
    }
    // Default rich_text
    return {
      rich_text: [
        {
          type: "text",
          text: linkUrl ? { content: str.slice(0, 1900), link: { url: linkUrl } } : { content: str.slice(0, 1900) }
        }
      ]
    };
  }

  /**
   * Build a Notion POST /v1/pages payload for clipping an X post.
   * Optional dbSchema: { properties: { [propName]: { type: "title" | "rich_text" | "url" | ... } } }
   */
  function buildNotionPagePayload(clip, config, dbSchema = null) {
    const parentId = extractNotionId(config.notionTargetId || "");
    if (!parentId) {
      throw new Error("无效的 Notion 目标页面/数据库 ID，请检查配置");
    }

    const handle = clip.handle ? `@${clip.handle}` : "X 用户";
    const authorLabel = clip.aliasLabel ? `${handle} (${clip.aliasLabel})` : handle;
    const summaryText = buildFallbackSummary(clip);
    const firstLine = summaryText.slice(0, 56);
    const pageTitle = firstLine ? `${authorLabel}: ${firstLine}` : `${authorLabel} 的 X 推文`;

    const isDatabase = config.notionParentType === "database";
    const parent = isDatabase ? { database_id: parentId } : { page_id: parentId };
    const schemaProps = (dbSchema && dbSchema.properties) || {};

    let properties;
    if (isDatabase) {
      properties = {};
      // Resolve title property name (prefer configured, fallback to schema title prop, else "Name")
      let titlePropName = (config.notionTitleProp || "").trim();
      if (!titlePropName || (Object.keys(schemaProps).length > 0 && !schemaProps[titlePropName])) {
        const detectedTitle = Object.entries(schemaProps).find(([, v]) => v && v.type === "title");
        titlePropName = detectedTitle ? detectedTitle[0] : (titlePropName || "Name");
      }

      const summaryPropName = (config.notionSummaryProp || "").trim();
      const urlPropName = (config.notionUrlProp || "").trim();
      const titleIsLinkColumn = !urlPropName && /(链接|url|link)/i.test(titlePropName);

      if (titleIsLinkColumn && clip.url) {
        properties[titlePropName] = makePropertyValue("title", clip.url, clip.url);
      } else {
        properties[titlePropName] = makePropertyValue("title", pageTitle);
      }

      if (summaryPropName && summaryPropName !== titlePropName && summaryText) {
        const sType = (schemaProps[summaryPropName] && schemaProps[summaryPropName].type) || "rich_text";
        const val = makePropertyValue(sType, summaryText);
        if (val) properties[summaryPropName] = val;
      }

      if (urlPropName && urlPropName !== titlePropName && clip.url) {
        const uType = (schemaProps[urlPropName] && schemaProps[urlPropName].type) || "url";
        const val = makePropertyValue(uType, clip.url, clip.url);
        if (val) properties[urlPropName] = val;
      }
    } else {
      properties = {
        title: {
          title: [{ type: "text", text: { content: pageTitle } }]
        }
      };
    }

    const metaParts = [
      `作者：${clip.authorName ? `${clip.authorName} ` : ""}${handle}`,
      clip.aliasLabel ? `标签：${clip.aliasLabel}` : "",
      clip.publishedAt ? `发布时间：${clip.publishedAt}` : "",
      clip.viewsText ? `浏览量：${clip.viewsText}` : ""
    ].filter(Boolean);

    const children = [
      {
        object: "block",
        type: "callout",
        callout: {
          icon: { type: "emoji", emoji: "📝" },
          color: "blue_background",
          rich_text: [
            { type: "text", text: { content: `${metaParts.join("  |  ")}\n原帖链接：` } },
            clip.url
              ? { type: "text", text: { content: clip.url, link: { url: clip.url } } }
              : { type: "text", text: { content: "无" } }
          ]
        }
      }
    ];

    if (clip.translated) {
      children.push({
        object: "block",
        type: "heading_2",
        heading_2: {
          rich_text: [{ type: "text", text: { content: "中文译文" } }]
        }
      });
      children.push(...makeParagraphBlocks(clip.translated));
    }

    if (clip.text) {
      children.push({
        object: "block",
        type: "heading_2",
        heading_2: {
          rich_text: [{ type: "text", text: { content: clip.translated ? "原文" : "正文内容" } }]
        }
      });
      children.push(...makeParagraphBlocks(clip.text));
    }

    const images = Array.isArray(clip.images) ? clip.images.slice(0, 8) : [];
    if (images.length > 0) {
      children.push({
        object: "block",
        type: "heading_2",
        heading_2: {
          rich_text: [{ type: "text", text: { content: "配图" } }]
        }
      });
      for (const imgUrl of images) {
        if (typeof imgUrl === "string" && /^https:\/\//.test(imgUrl)) {
          children.push({
            object: "block",
            type: "image",
            image: {
              type: "external",
              external: { url: imgUrl }
            }
          });
        }
      }
    }

    return {
      parent,
      icon: { type: "emoji", emoji: "📌" },
      properties,
      children: children.slice(0, 95)
    };
  }

  const api = {
    extractNotionId,
    buildNotionPagePayload
  };

  root.XReaderNotion = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
