(function (root) {
  const { meta, text, media, https } = root.XReaderSpace;
  const path = /^\/(?:video|note)\/(\d+)\/?$/;
  function visibleWork(doc, id) {
    const raw = doc.querySelector("script#RENDER_DATA")?.textContent?.trim();
    if (!raw || raw.length > 2_000_000) return null;
    let data;
    try {
      data = JSON.parse(raw[0] === "%" ? decodeURIComponent(raw) : raw);
    } catch {
      return null;
    }
    if (!data || typeof data !== "object") return null;
    const queue = [data];
    for (let i = 0; i < queue.length && i < 10000; i++) {
      const record = queue[i];
      if (String(record.awemeId || record.aweme_id) === id) return record;
      for (const value of Object.values(record))
        if (value && typeof value === "object" && queue.length < 10000) queue.push(value);
    }
    return null;
  }
  root.XReaderSite = {
    detect: (url) => url.hostname === "www.douyin.com" && path.test(url.pathname),
    extract(doc, url) {
      const id = url.pathname.match(path)[1];
      const work = visibleWork(doc, id);
      const description =
        work?.desc || text(doc, '[data-e2e="video-desc"]') || meta(doc, "og:title");
      const address = work?.video?.playAddr?.[0]?.src || work?.video?.play_addr?.url_list?.[0];
      return {
        platform: "douyin",
        sourceId: id,
        sourceUrl: url.origin + url.pathname,
        title: description?.slice(0, 300),
        text: url.pathname.startsWith("/note/") ? description : undefined,
        authorName: work?.author?.nickname || text(doc, '[data-e2e="video-author-name"]'),
        mediaUrl: https(address) || media(doc),
      };
    },
  };
})(globalThis);
