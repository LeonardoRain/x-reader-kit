// Shared by the popup, service worker and the isolated content-script world.
(function (root) {
  const sites = {
    x: ["x.com", "twitter.com"],
    xhs: ["www.xiaohongshu.com"],
    douyin: ["www.douyin.com"],
    youtube: ["www.youtube.com"],
    bilibili: ["www.bilibili.com"],
  };
  function origin(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password)
      throw new Error("请填写 HTTPS 后台地址");
    return url.origin;
  }
  function targetId(value, base) {
    const input = value.trim();
    if (!input) return "";
    let id = input;
    if (input.includes("/")) {
      const parsed = new URL(input);
      if (parsed.origin !== base || parsed.pathname !== "/thinking/intake") throw new Error("请粘贴当前后台的收录单链接");
      id = parsed.searchParams.get("id") || "";
    }
    if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) throw new Error("收录单编号无效");
    return id;
  }
  function patterns(platform) {
    return sites[platform].map((host) => `https://${host}/*`);
  }
  function meta(doc, key) {
    return (
      doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.content?.trim() ||
      undefined
    );
  }
  function text(doc, selector) {
    return doc.querySelector(selector)?.textContent?.trim() || undefined;
  }
  function https(value) {
    try {
      return value && new URL(value).protocol === "https:" ? value : undefined;
    } catch {
      return undefined;
    }
  }
  function media(doc) {
    const video = doc.querySelector("video");
    return (
      https(video?.currentSrc) ||
      https(video?.src) ||
      https(video?.getAttribute("src")) ||
      https(meta(doc, "og:video"))
    );
  }
  function subtitles(doc) {
    const tracks = Array.from(doc.querySelector("video")?.textTracks || []);
    const track = tracks.find((t) => t.cues?.length && ["captions", "subtitles"].includes(t.kind));
    if (!track) return undefined;
    const cues = Array.from(track.cues, (cue) => ({
      startSec: cue.startTime,
      text: cue.text,
    })).filter((cue) => cue.text);
    return cues.length
      ? {
          language: track.language || "und",
          kind: /auto|自动/i.test(track.label) ? "auto" : "author",
          cues,
        }
      : undefined;
  }
  // Read a JSON object assigned by the platform's inline player bootstrap. Never execute page scripts.
  function playerData(doc, name) {
    const assignment = new RegExp("\\b" + name + "\\s*=\\s*");
    for (const script of doc.querySelectorAll("script:not([src])")) {
      const code = script.textContent;
      if (code.length > 4_000_000) continue;
      const match = assignment.exec(code);
      if (!match) continue;
      const start = match.index + match[0].length;
      if (code[start] !== "{") continue;
      let depth = 0,
        inString = false,
        escaped = false;
      for (let i = start; i < code.length; i++) {
        const ch = code[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
        } else if (ch === '"') inString = true;
        else if (ch === "{") depth++;
        else if (ch === "}" && --depth === 0) {
          try {
            return JSON.parse(code.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
    return undefined;
  }
  async function syncSiteScripts(scripting, selected) {
    const ids = selected.filter((site) => site !== "x");
    const existing = (await scripting.getRegisteredContentScripts()).filter((s) =>
      s.id.startsWith("space-"),
    );
    const add = ids
      .filter((site) => !existing.some((script) => script.id === "space-" + site))
      .map((site) => ({
        id: "space-" + site,
        matches: patterns(site),
        js: ["src/spaceseven.js", "src/sites/" + site + ".js", "src/sites/button.js"],
        css: ["src/sites/button.css"],
        runAt: "document_idle",
      }));
    const remove = existing
      .filter((script) => !ids.includes(script.id.slice(6)))
      .map((script) => script.id);
    if (add.length) await scripting.registerContentScripts(add);
    if (remove.length) await scripting.unregisterContentScripts({ ids: remove });
  }
  function button(extract) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "x-reader-clip-btn";
    btn.textContent = "收藏到 SpaceSeven";
    let saved = "";
    btn.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (saved) {
        window.open(saved, "_blank", "noopener,noreferrer");
        return;
      }
      btn.disabled = true;
      btn.textContent = "收藏中…";
      try {
        const clip = await extract();
        const result = await chrome.runtime.sendMessage({ type: "X_READER_CLIP_SPACESEVEN", clip });
        if (!result?.ok) throw new Error(result?.error || "后台无响应");
        saved = result.url;
        btn.textContent = "✓ 已收藏 ↗";
        const supplement = document.createElement("button");
        supplement.type = "button";
        supplement.className = btn.classList.contains("x-reader-space-floating")
          ? "x-reader-space-floating x-reader-space-supplement"
          : "x-reader-clip-btn";
        supplement.textContent = "补交音视频";
        supplement.addEventListener("click", async (event) => {
          event.preventDefault();
          event.stopPropagation();
          try {
            const response = await chrome.runtime.sendMessage({
              type: "X_READER_SPACE_SUPPLEMENT",
              clip: { sourceUrl: clip.sourceUrl, platform: clip.platform },
            });
            if (!response?.ok) throw new Error(response?.error || "无法打开补交页面");
          } catch (error) {
            supplement.textContent = error.message || "补交失败，点击重试";
          }
        });
        btn.after(supplement);
      } catch (err) {
        btn.textContent = err.message || "收藏失败，点击重试";
      } finally {
        btn.disabled = false;
      }
    });
    return btn;
  }
  root.XReaderSpace = {
    sites,
    origin,
    patterns,
    targetId,
    meta,
    text,
    https,
    media,
    subtitles,
    playerData,
    syncSiteScripts,
    button,
  };
})(globalThis);
