(async function () {
  const { origin, patterns } = XReaderSpace;
  const base = document.querySelector("#space-origin"),
    key = document.querySelector("#space-token"),
    status = document.querySelector("#space-status");
  let current = await chrome.storage.local.get(["spaceOrigin", "spaceToken", "spaceSites"]);
  const targetField = document.querySelector("#space-target");
  const { spaceTarget } = await chrome.storage.session.get("spaceTarget");
  targetField.value = spaceTarget && spaceTarget.origin === current.spaceOrigin ? spaceTarget.id : "";
  base.value = current.spaceOrigin || "";
  const boxes = [...document.querySelectorAll("[data-space-site]")];
  function render() {
    key.value = "";
    key.placeholder = current.spaceToken
      ? "已保存 ····" + current.spaceToken.slice(-4)
      : "粘贴收录令牌";
    for (const box of boxes)
      box.checked = (current.spaceSites || []).includes(box.dataset.spaceSite);
  }
  render();
  document.querySelector("#space-save").addEventListener("click", async () => {
    try {
      const spaceOrigin = origin(base.value);
      const targetId = XReaderSpace.targetId(targetField.value, spaceOrigin);
      const spaceToken =
        key.value.trim() || (spaceOrigin === current.spaceOrigin && current.spaceToken);
      if (!spaceToken) throw new Error("请填写此后台签发的收录令牌");
      const spaceSites = boxes.filter((b) => b.checked).map((b) => b.dataset.spaceSite);
      const optional = spaceSites.filter((s) => s !== "x");
      if (
        !(await chrome.permissions.request({
          origins: [spaceOrigin + "/*", ...optional.flatMap(patterns)],
        }))
      )
        throw new Error("未获得所选网站的权限");
      const previousSites = current.spaceSites || [];
      try {
        await XReaderSpace.syncSiteScripts(chrome.scripting, spaceSites);
        await chrome.storage.local.set({ spaceOrigin, spaceToken, spaceSites });
        if (targetId) await chrome.storage.session.set({spaceTarget:{origin:spaceOrigin,id:targetId}});
        else await chrome.storage.session.remove("spaceTarget");
      } catch (error) {
        await XReaderSpace.syncSiteScripts(chrome.scripting, previousSites);
        throw error;
      }
      current = { spaceOrigin, spaceToken, spaceSites };
      render();
      status.textContent = targetId ? "已指定原单，下一次收藏会补到此单" : "已保存，请刷新已打开的平台页面";
    } catch (err) {
      status.textContent = err.message;
    }
  });
  document.querySelector("#space-test").addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "X_READER_SPACE_TEST" });
      status.textContent = res?.ok ? "连接正常" : res?.error || "后台无响应";
    } catch (err) {
      status.textContent = err.message;
    }
  });
})();
