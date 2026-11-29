# X Reader Kit

原生 Manifest V3 浏览器扩展，提供 X 阅读增强和 SpaceSeven 跨平台收藏。直接加载仓库根目录；开发环境运行测试时先 `npm ci`，再 `npm test`。安装、授权与补交步骤见 [README](README.md)。

- `manifest.json` 定义权限与入口。X 页面用 `src/content.js`，其他平台由 `src/sites/` 取材，在用户启用平台后动态注册脚本。
- `src/background.js` 处理收藏消息。SpaceSeven 设备令牌只存于 `chrome.storage.local`，只发给所配置的 HTTPS 后台；Notion 剪藏使用自己的设置。
- 修改取材或消息协议时，运行 `tests/` 中的页面样本和后台消息测试。SpaceSeven 接口与本扩展在两个仓库中维护、分别发布。
