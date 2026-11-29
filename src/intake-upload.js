(async function () {
  const pick = document.querySelector("#recording"),
    submit = document.querySelector("button");
  const status = document.querySelector("#status"),
    link = document.querySelector("#open");
  const ticket = "upload-" + location.hash.slice(1);
  try {
    const data = (await chrome.storage.session.get(ticket))[ticket];
    if (!data) throw new Error("请从原帖的补交按钮打开此页");
    const { sourceUrl, platform, origin, intakeId } = data;
    document.querySelector("#source").textContent = sourceUrl;
    pick.disabled = submit.disabled = false;
    let uploaded, selected;
    document.querySelector("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const file = pick.files[0];
      if (!file || file.size > 500 * 1024 * 1024 || !file.size) {
        status.textContent = "请选择不超过 500 MB 的音视频文件";
        return;
      }
      pick.disabled = submit.disabled = true;
      try {
        const { spaceOrigin, spaceToken, spaceSites } = await chrome.storage.local.get([
          "spaceOrigin",
          "spaceToken",
          "spaceSites",
        ]);
        if (spaceOrigin !== origin || !spaceToken || !spaceSites?.includes(platform))
          throw new Error("收藏配置已更改，请从原帖重新补交");
        const request = async (path, contentType, body) => {
          const res = await fetch(XReaderSpace.origin(origin) + path, {
            method: "POST",
            redirect: "error",
            credentials: "omit",
            body,
            headers: { Authorization: "Bearer " + spaceToken, "Content-Type": contentType },
            signal: AbortSignal.timeout(300000),
          });
          const value = await res.json();
          if (!res.ok || !value.ok) throw new Error(value.error?.message || "提交失败");
          return value.data;
        };
        if (!uploaded || file !== selected) {
          status.textContent = "正在上传…";
          uploaded = await request(
            "/api/v1/thinking/intake-uploads?kind=audio&intakeId=" + encodeURIComponent(intakeId),
            "application/octet-stream",
            file,
          );
          selected = file;
        }
        status.textContent = "正在关联原收录单…";
        const intake = await request(
          "/api/v1/thinking/intake/" + encodeURIComponent(intakeId) + "/material",
          "application/json",
          JSON.stringify({ sourceUrl, platform, files: [uploaded] }),
        );
        if (typeof intake?.id !== "string") throw new Error("后台未返回收录单编号");
        link.href = origin + "/thinking/intake?id=" + encodeURIComponent(intake.id);
        link.hidden = false;
        status.textContent = "素材已提交";
        await chrome.storage.session.remove(ticket);
      } catch (error) {
        status.textContent = error.message || "上传失败，请重试";
        pick.disabled = submit.disabled = false;
      }
    });
  } catch (error) {
    status.textContent = error.message;
  }
})();
