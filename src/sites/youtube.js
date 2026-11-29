(function (root) {
  const { meta, text, subtitles, playerData } = root.XReaderSpace;
  const idOf = (url) =>
    url.pathname === "/watch"
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
  root.XReaderSite = {
    detect: (url) => url.hostname === "www.youtube.com" && /^[\w-]{11}$/.test(idOf(url) || ""),
    async extract(doc, url) {
      const id = idOf(url);
      const result = {
        platform: "youtube",
        sourceUrl: url.origin + "/watch?v=" + id,
        sourceId: id,
        title: text(doc, "ytd-watch-metadata h1") || meta(doc, "og:title"),
        authorName: text(doc, "ytd-watch-metadata #owner #channel-name"),
        subtitles: subtitles(doc),
      };
      if (result.subtitles) return result;
      const player = playerData(doc, "ytInitialPlayerResponse");
      if (!player?.videoDetails || player.videoDetails.videoId !== id) return result;
      result.title ||= player.videoDetails.title;
      result.authorName ||= player.videoDetails.author;
      const entries = player.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (!Array.isArray(entries)) return result;
      for (const track of [...entries].sort(
        (a, b) => Number(a.kind === "asr") - Number(b.kind === "asr"),
      )) {
        if (!track.baseUrl) continue;
        try {
          const link = new URL(track.baseUrl);
          if (link.origin !== url.origin || link.pathname !== "/api/timedtext") continue;
          link.searchParams.set("fmt", "json3");
          const response = await fetch(link, {
            redirect: "error",
            signal: AbortSignal.timeout(12000),
          });
          if (!response.ok) continue;
          const { events } = await response.json();
          if (!Array.isArray(events)) continue;
          const cues = events
            .map((e) => ({
              startSec: e.tStartMs / 1000,
              text: (e.segs || [])
                .map((s) => s.utf8 || "")
                .join("")
                .trim(),
            }))
            .filter((c) => c.text && Number.isFinite(c.startSec) && c.startSec >= 0);
          if (cues.length) {
            result.subtitles = {
              language: track.languageCode || "und",
              kind: track.kind === "asr" ? "auto" : "author",
              cues,
            };
            break;
          }
        } catch {
          /* Missing or expired tracks fall through to the next caption track. */
        }
      }
      return result;
    },
  };
})(globalThis);
