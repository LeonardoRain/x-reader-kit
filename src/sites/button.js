// A single button follows supported detail pages across SPA navigation.
(function () {
  const site = globalThis.XReaderSite;
  let previous = "",
    button;
  function refresh() {
    if (location.href === previous) return;
    previous = location.href;
    document.querySelector(".x-reader-space-supplement")?.remove();
    button?.remove();
    const url = new URL(previous);
    if (!site.detect(url)) return;
    button = XReaderSpace.button(() => site.extract(document, new URL(location.href)));
    button.className = "x-reader-space-floating";
    document.body.append(button);
  }
  refresh();
  const observer = new MutationObserver(refresh);
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("popstate", refresh);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      changes.spaceSites &&
      !changes.spaceSites.newValue?.some((s) => XReaderSpace.sites[s]?.includes(location.hostname))
    ) {
      observer.disconnect();
      window.removeEventListener("popstate", refresh);
      button?.remove();
      document.querySelector(".x-reader-space-supplement")?.remove();
    }
  });
})();
