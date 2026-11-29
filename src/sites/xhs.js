(function (root) {
  const { meta, text, media, https, playerData } = root.XReaderSpace;
  const path = /^\/(?:explore|discovery\/item)\/([a-z\d]+)\/?$/i;
  root.XReaderSite = {
    detect: (url) => url.hostname === "www.xiaohongshu.com" && path.test(url.pathname),
    extract(doc, url) {
      const id = url.pathname.match(path)[1];
      const container = doc.querySelector("#noteContainer") || doc;
      const note = playerData(doc, "__INITIAL_STATE__")?.note?.noteDetailMap?.[id]?.note;
      const original = (Array.isArray(note?.imageList) ? note.imageList : []).map(
        (image) =>
          https(image.urlDefault) ||
          https(image.infoList?.find((info) => info.imageScene === "WB_DFT")?.url) ||
          https(image.url),
      );
      const visible = Array.from(
        container.querySelectorAll(".swiper-slide img, .note-slider-img"),
        (el) => https(el.currentSrc || el.src),
      );
      const images =
        original.length && original.every(Boolean) ? original : visible.filter(Boolean);
      const address = note?.video?.media?.stream?.h264?.[0]?.masterUrl;
      return {
        platform: "xhs",
        sourceId: id,
        sourceUrl: url.href,
        title: note?.title || text(container, "#detail-title") || meta(doc, "og:title"),
        authorName: note?.user?.nickname || text(container, ".author-wrapper .username"),
        text: note?.desc || text(container, "#detail-desc") || meta(doc, "description"),
        images: [...new Set(images)].slice(0, 30).map((url, index) => ({ url, index })),
        mediaUrl: https(address) || media(container),
      };
    },
  };
})(globalThis);
