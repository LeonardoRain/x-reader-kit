import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseHTML } from "linkedom";
import "../src/spaceseven.js";

const samples = JSON.parse(
  await readFile(new URL("./fixtures/sites.json", import.meta.url), "utf8"),
);
const adapters = {};
for (const [platform, sample] of Object.entries(samples)) {
  await import("../src/sites/" + platform + ".js");
  adapters[platform] = globalThis.XReaderSite;
  test("extract " + platform + " detail and reject listing pages", async () => {
    const site = adapters[platform],
      url = new URL(sample.url);
    assert.equal(site.detect(url), true);
    assert.equal(site.detect(new URL("/", url.origin)), false);
    const { document } = parseHTML("<html><body>" + sample.html + "</body></html>");
    const result = await site.extract(document, url);
    assert.equal(result.platform, platform);
    for (const [key, expected] of Object.entries(sample.fields))
      assert.deepEqual(result[key], expected);
  });
}
test("configured origin strips paths and rejects credentials or insecure links", () => {
  assert.equal(
    XReaderSpace.origin("https://admin.example.com/thinking"),
    "https://admin.example.com",
  );
  for (const url of ["http://example.com", "https://x:secret@example.com"])
    assert.throws(() => XReaderSpace.origin(url));
});

test("X detail keeps the rendered thread, quote attribution and media, feed clips only the clicked post", async () => {
  await import("../src/sites/x.js");
  const { document } = parseHTML(
    await readFile(new URL("./fixtures/thread.html", import.meta.url), "utf8"),
  );
  const article = document.querySelector('[data-id="2"]');
  const metrics = (el) => ({
    statusId: el.dataset.id,
    handle: el.dataset.handle,
    authorName: "作者",
    timestampMs: 0,
    url: "https://x.com/" + el.dataset.handle + "/status/" + el.dataset.id,
  });
  const images = (el) => [...el.querySelectorAll("img")].map((img) => img.src);
  const detail = XReaderClipThread(
    article,
    new URL("https://x.com/author/status/2"),
    metrics,
    images,
  );
  assert.equal(detail.text, "上文。\n\n原帖。\n\n下文。");
  assert.deepEqual(detail.quoted, [
    { url: "https://x.com/quoted/status/25", authorName: "quoted", text: "另一位作者。" },
  ]);
  assert.equal(detail.images[0].url, "https://pbs.twimg.com/media/image");
  assert.equal(detail.mediaUrl, "https://video.twimg.com/vid/3.mp4");
  assert.equal(
    XReaderClipThread(article, new URL("https://x.com/home"), metrics, images).text,
    "原帖。",
  );
});

test("YouTube captions prefer the author's track, ignore a previous video's bootstrap", async () => {
  // Each platform is loaded by Chrome in its own isolated content-script context.
  const site = adapters.youtube,
    url = new URL(samples.youtube.url);
  const player = {
    videoDetails: { videoId: "aBcD1234567", title: '含有 } 和引号的 "采访"' },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          {
            kind: "asr",
            baseUrl: "https://www.youtube.com/api/timedtext?lang=auto",
            languageCode: "en",
          },
          { baseUrl: "https://www.youtube.com/api/timedtext?lang=zh", languageCode: "zh" },
        ],
      },
    },
  };
  const document = parseHTML(
    "<html><script>var ytInitialPlayerResponse = " +
      JSON.stringify(player) +
      "; var next=1;</script></html>",
  ).document;
  const live = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (input) => {
      calls++;
      assert.equal(new URL(input).searchParams.get("lang"), "zh");
      return Response.json({
        events: [{ tStartMs: 1250, segs: [{ utf8: "逐字" }, { utf8: "原文。" }] }],
      });
    };
    assert.deepEqual((await site.extract(document, url)).subtitles, {
      kind: "author",
      language: "zh",
      cues: [{ startSec: 1.25, text: "逐字原文。" }],
    });
    assert.equal(
      (await site.extract(document, new URL("https://www.youtube.com/watch?v=wrong123456")))
        .subtitles,
      undefined,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = live;
  }
});

test("Bilibili resolves third part's title and audio by cid, never a preceding part's bootstrap", async () => {
  const page = new URL(samples.bilibili.url);
  function extract(cid) {
    const state = {
      videoData: {
        bvid: "BV17x411w7KC",
        owner: { name: "讲者" },
        pages: [
          { page: 1, cid: 11, part: "首集" },
          { page: 3, cid: 33, part: "第三集" },
        ],
      },
    };
    const playback = {
      data: { cid, dash: { audio: [{ baseUrl: "https://v.bilivideo.com/audio" }] } },
    };
    const doc = parseHTML(
      "<html><script>window.__INITIAL_STATE__=" +
        JSON.stringify(state) +
        ";</script><script>window.__playinfo__=" +
        JSON.stringify(playback) +
        ";</script></html>",
    ).document;
    return adapters.bilibili.extract(doc, page);
  }
  assert.equal(extract(33).mediaUrl, "https://v.bilivideo.com/audio");
  assert.equal(extract(33).title, "第三集");
  assert.equal(extract(11).mediaUrl, undefined);
});

test("only selected optional sites get persistent scripts; repeated saves are idempotent", async () => {
  const scripts = new Map([["unrelated", { id: "unrelated" }]]);
  const scripting = {
    async getRegisteredContentScripts() {
      return [...scripts.values()];
    },
    async registerContentScripts(records) {
      for (const entry of records) {
        assert.ok(!scripts.has(entry.id));
        scripts.set(entry.id, entry);
      }
    },
    async unregisterContentScripts({ ids }) {
      for (const id of ids) scripts.delete(id);
    },
  };
  await XReaderSpace.syncSiteScripts(scripting, ["x", "youtube", "xhs"]);
  await XReaderSpace.syncSiteScripts(scripting, ["x", "youtube", "xhs"]);
  assert.deepEqual([...scripts.keys()], ["unrelated", "space-youtube", "space-xhs"]);
  assert.deepEqual(scripts.get("space-xhs").matches, ["https://www.xiaohongshu.com/*"]);
  await XReaderSpace.syncSiteScripts(scripting, ["x", "youtube"]);
  assert.deepEqual([...scripts.keys()], ["unrelated", "space-youtube"]);
});

test("XHS reads only selected note from bootstrap and Douyin binds media to current work", async () => {
  const note = {
    title: "当前笔记",
    user: { nickname: "甲" },
    desc: "图注",
    imageList: [{ urlDefault: "https://a.xhscdn.com/full.jpg" }],
  };
  const notePage = parseHTML(
    "<script>window.__INITIAL_STATE__=" +
      JSON.stringify({
        note: { noteDetailMap: { b456: { note: { title: "其他笔记" } }, a123: { note } } },
      }) +
      ";</script>",
  ).document;
  const xhs = adapters.xhs.extract(notePage, new URL(samples.xhs.url));
  assert.equal(xhs.title, note.title);
  assert.equal(xhs.images[0].url, note.imageList[0].urlDefault);
  const work = {
    aweme_id: "712345",
    desc: "短片",
    video: { play_addr: { url_list: ["https://v.douyinvod.com/right.mp4"] } },
  };
  const page = parseHTML(
    "<script id='RENDER_DATA'>" +
      encodeURIComponent(JSON.stringify({ items: [{ ...work, aweme_id: "1" }, work] })) +
      "</script>",
  ).document;
  assert.equal(
    adapters.douyin.extract(page, new URL(samples.douyin.url)).mediaUrl,
    "https://v.douyinvod.com/right.mp4",
  );
});
