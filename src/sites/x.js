// The timeline button collects one post. On its detail page, include contiguous rendered
// posts by the same author in that conversation. Quoted authors retain their own links.
(function (root) {
  const quoteSelector = '[data-testid="quoteTweet"], div[role="link"][tabindex="0"]';
  function statusLink(value) {
    if (!value) return undefined;
    try {
      const url = new URL(value, "https://x.com");
      const match = url.pathname.match(/^\/([\w]{1,30})\/status\/(\d+)(?:\/|$)/);
      return ["x.com", "twitter.com"].includes(url.hostname) &&
        /^https?:$/.test(url.protocol) &&
        match
        ? {
            url: "https://x.com/" + match[1] + "/status/" + match[2],
            id: match[2],
            handle: match[1],
          }
        : undefined;
    } catch {
      return undefined;
    }
  }

  function clipThread(article, page, metrics, images) {
    const main = metrics(article);
    const first = statusLink(main?.url);
    if (!first) throw new Error("未找到这条推文的原帖链接");
    const scope =
      article.closest('[aria-label^="Timeline:"], [aria-label^="时间线"], main') ||
      article.ownerDocument;
    const timeline = [...scope.querySelectorAll('article[data-testid="tweet"]')].filter(
      (el) => !el.parentElement?.closest('article[data-testid="tweet"]'),
    );
    const parts = [article];
    const focused = statusLink(page.href);
    if (focused?.id === first.id && timeline.includes(article) && main.handle) {
      const at = timeline.indexOf(article);
      for (const direction of [-1, 1]) {
        for (let i = at + direction; i >= 0 && i < timeline.length; i += direction) {
          const candidate = timeline[i];
          if (metrics(candidate)?.handle !== main.handle) break;
          if (direction < 0) parts.unshift(candidate);
          else parts.push(candidate);
        }
      }
    }
    const texts = [],
      quoted = new Map(),
      urls = new Set(),
      visited = new Set();
    let mediaUrl;
    for (const part of parts) {
      const id = metrics(part)?.statusId;
      if (!id || visited.has(id)) continue;
      visited.add(id);
      const mainText = [...part.querySelectorAll('[data-testid="tweetText"]')].find(
        (el) => !el.closest(quoteSelector),
      );
      if (mainText?.innerText.trim()) texts.push(mainText.innerText.trim());
      for (const box of part.querySelectorAll(quoteSelector)) {
        const link = statusLink(box.querySelector('a[href*="/status/"]')?.getAttribute("href"));
        const text = box.querySelector('[data-testid="tweetText"]')?.innerText.trim();
        if (link && text && link.id !== id)
          quoted.set(link.id, { url: link.url, authorName: link.handle, text });
      }
      for (const url of images(part)) if (root.XReaderSpace.https(url)) urls.add(url);
      mediaUrl ||= root.XReaderSpace.media(part);
    }
    return {
      platform: "x",
      sourceUrl: first.url,
      sourceId: first.id,
      authorName: main.authorName,
      authorHandle: main.handle,
      postedAt: new Date(main.timestampMs).toISOString(),
      text: texts.join("\n\n"),
      quoted: [...quoted.values()],
      images: [...urls].slice(0, 30).map((url, index) => ({ url, index })),
      mediaUrl,
    };
  }
  root.XReaderClipThread = clipThread;
})(globalThis);
