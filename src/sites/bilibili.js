(function (root) {
  const { meta, text, media, subtitles, playerData, https } = root.XReaderSpace;
  const path = /^\/video\/(BV[a-zA-Z\d]+)\/?$/;
  root.XReaderSite = {
    detect: (url) => url.hostname === "www.bilibili.com" && path.test(url.pathname),
    extract(doc, url) {
      const id = url.pathname.match(path)[1];
      const part = Number(url.searchParams.get("p") || 1);
      if (!Number.isSafeInteger(part) || part < 1) throw new Error("无效的 B 站分集");
      const state = playerData(doc, "__INITIAL_STATE__")?.videoData;
      const page = state?.bvid === id ? state.pages?.find((p) => p.page === part) : null;
      const active = doc.querySelector(
        "#multi_page .on a[href], a.on[href], a.video-pod__item.active[href]",
      );
      const activeUrl = active ? new URL(active.getAttribute("href"), url) : null;
      const playerMatches = activeUrl
        ? Number(activeUrl.searchParams.get("p") || 1) === part
        : true;
      const result = {
        platform: "bilibili",
        sourceId: id + ":p" + part,
        sourceUrl: url.origin + "/video/" + id + "?p=" + part,
        title:
          page?.part ||
          (playerMatches && text(doc, ".video-pod__item.active .title, #multi_page .on .part")) ||
          meta(doc, "og:title"),
        authorName: state?.bvid === id ? state.owner?.name : undefined,
      };
      result.authorName ||= text(doc, ".up-name") || meta(doc, "author");
      if (!playerMatches) return result;
      result.subtitles = subtitles(doc);
      const liveMedia = media(doc);
      // A visible player can use a blob URL. Only use bootstrap audio when it identifies this episode.
      const playback = playerData(doc, "__playinfo__")?.data;
      if (page && playback?.cid && String(page.cid) === String(playback.cid)) {
        result.mediaUrl =
          https(playback.dash?.audio?.[0]?.baseUrl) || https(playback.dash?.audio?.[0]?.base_url);
      }
      result.mediaUrl ||= liveMedia;
      return result;
    },
  };
})(globalThis);
