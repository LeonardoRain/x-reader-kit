import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";

const source = (name) => readFileSync(new URL("../src/" + name, import.meta.url), "utf8");
function browserMock(waitingMaterial = false) {
  const requests = [],
    tabs = [],
    session = {};
  const storage = {
    spaceOrigin: "https://admin.example.test",
    spaceToken: "fixture-intake-token",
    spaceSites: ["x"],
    x_reader_settings_v1: {
      enableNotionClip: true,
      notionToken: "fixture-notion-token",
      notionParentType: "page",
      notionTargetId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    },
  };
  let handler;
  const getURL = (p) => "chrome-extension://fixture/" + p;
  const chrome = {
    runtime: {
      id: "fixture",
      getURL,
      onMessage: {
        addListener: (fn) => {
          handler = fn;
        },
      },
    },
    storage: {
      local: {
        async get(keys) {
          return Object.fromEntries([].concat(keys).map((k) => [k, storage[k]]));
        },
      },
      session: {
        async get(key){ return {[key]:session[key]}; },
        async remove(key){ delete session[key]; },
        async set(values) {
          Object.assign(session, values);
        },
      },
    },
    tabs: {
      async create(tab) {
        tabs.push(tab);
      },
    },
  };
  const sandbox = vm.createContext({
    URL,
    AbortSignal,
    chrome,
    crypto: webcrypto,
    fetch: async (url, request) => {
      requests.push({ url, request });
      return Response.json(
        url.includes("api.notion.com")
          ? { id: "page-id", url: "https://notion.so/page-id" }
          : { ok: true, data: { id: "intake-id", waitingMaterial } },
      );
    },
  });
  sandbox.importScripts = (...names) =>
    names.forEach((name) => vm.runInContext(source(name), sandbox));
  vm.runInContext(source("background.js"), sandbox);
  const send = (message, senderUrl = "https://x.com/home", id = "fixture") =>
    new Promise((resolve) => handler(message, { url: senderUrl, id }, resolve));
  return { requests, tabs, session, send, getURL, storage };
}
const clip = { platform: "x", sourceUrl: "https://x.com/author/status/2", text: "样本" };
test("background posts with the local intake token only to configured origin, rejects unrelated senders", async () => {
  const bg = browserMock();
  const message = { type: "X_READER_CLIP_SPACESEVEN", clip };
  assert.equal((await bg.send(message, "https://unrelated.example")).ok, false);
  assert.equal((await bg.send(message, "http://x.com")).ok, false);
  assert.equal((await bg.send(message, "https://x.com", "other-extension")).ok, false);
  assert.equal(
    (
      await bg.send({
        ...message,
        clip: { ...clip, platform: "xhs", sourceUrl: "https://www.xiaohongshu.com/explore/abc" },
      })
    ).ok,
    false,
  );
  assert.equal((await bg.send({ type: "X_READER_SPACE_TEST" })).ok, false);
  assert.equal(bg.requests.length, 0);
  const result = await bg.send(message);
  assert.equal(result.url, "https://admin.example.test/thinking/intake?id=intake-id");
  assert.equal(bg.requests[0].url, "https://admin.example.test/api/v1/thinking/intake");
  assert.equal(bg.requests[0].request.headers.Authorization, "Bearer fixture-intake-token");
  assert.equal(bg.requests[0].request.redirect, "error");
  assert.equal(bg.requests[0].request.credentials, "omit");
  assert.deepEqual(JSON.parse(bg.requests[0].request.body), clip);
  assert.equal(
    (await bg.send({ type: "X_READER_SPACE_TEST" }, bg.getURL("src/popup.html"))).ok,
    true,
  );
});
test("file handoff checks current state and keeps credentials out of the tab URL and ticket", async () => {
  const probe = {
    type: "X_READER_SPACE_SUPPLEMENT",
    clip: { platform: clip.platform, sourceUrl: clip.sourceUrl },
  };
  const pending = browserMock(false);
  assert.equal((await pending.send(probe)).ok, false);
  assert.equal(pending.tabs.length, 0);
  const waiting = browserMock(true);
  assert.equal((await waiting.send(probe)).ok, true);
  assert.deepEqual(JSON.parse(waiting.requests[0].request.body), probe.clip);
  const ticket = waiting.tabs[0].url.split("#")[1];
  assert.equal(waiting.session["upload-" + ticket].intakeId, "intake-id");
  assert.doesNotMatch(JSON.stringify([waiting.tabs, waiting.session]), /fixture-intake-token/);
});
test("existing Notion command uses independent config and endpoint with SpaceSeven disabled", async () => {
  const bg = browserMock();
  bg.storage.spaceSites = [];
  bg.storage.spaceToken = "";
  const result = await bg.send({
    type: "X_READER_CLIP_NOTION",
    clip: { text: "旧功能回归", handle: "author", url: clip.sourceUrl },
  });
  assert.equal(result.pageId, "page-id");
  assert.equal(bg.requests.length, 1);
  assert.equal(bg.requests[0].url, "https://api.notion.com/v1/pages");
  assert.equal(bg.requests[0].request.headers.Authorization, "Bearer fixture-notion-token");
});

test("explicit supplement uses the named intake once; a different backend cannot receive it",async()=>{
  const bg=browserMock(), id="dd0638cf-3187-4348-ae68-6b088ddb03e7";
  const message={type:"X_READER_CLIP_SPACESEVEN",clip};
  bg.session.spaceTarget={origin:"https://other.example",id};
  assert.equal((await bg.send(message)).ok,false); assert.equal(bg.requests.length,0);
  bg.session.spaceTarget={origin:bg.storage.spaceOrigin,id};
  assert.equal((await bg.send(message)).ok,true);
  assert.equal(bg.requests[0].url,bg.storage.spaceOrigin+"/api/v1/thinking/intake/"+id+"/material");
  assert.equal(bg.session.spaceTarget,undefined);
  assert.equal((await bg.send(message)).ok,true);
  assert.equal(bg.requests[1].url,bg.storage.spaceOrigin+"/api/v1/thinking/intake");
});
