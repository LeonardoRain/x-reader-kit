# X Reader Kit

> 面向深度阅读者的 **X (Twitter) 浏览器阅读增强工具箱**（Chrome / Tabbit / Edge / Brave 通用，Manifest V3）。

X 是追踪全球 AI 前沿、技术架构与独立思考的一手信源，但原生界面在**高频信息阅读体验**上缺少不少顺手的小功能（比如像微信一样给关注对象打中文备注）。

**X Reader Kit** 是一个**纯本地、零构建、零隐私收集**的轻量浏览器扩展，旨在持续沉淀面向个人高效阅读 X 的定制化能力。

---

## 核心特性（v1.0）

- **用户备注与身份标签（Alias Badges）**
  - 在 X 时间线、个人主页、关注列表与搜索结果中，直接在用户名旁展示彩色身份胶囊标签（例如 `@sama` → `OpenAI 掌门人`，`@bcherny` → `Claude Code 创造者`）。
  - 鼠标悬停标签可查看详细背景备注。
- **即点即改的内联体验**
  - 点击任意已有标签，即可在页面内直接修改文案、切换分类配色或删除。
  - 访问尚未备注的博主主页时，用户名旁提供低调的 `+ 备注` 按钮，一键建档（时间线上保持干净，不添加多余干扰按钮）。
- **深色 / 浅色主题自适应**
  - 自动检测 X 当前页面背景亮度，无缝适配默认白色、深蓝（Dim）与纯黑（Lights Out）三种外观模式。
- **开箱即用的 67 位高信噪比 AI / 科技博主预置**
  - 内置 5 大分类配色（AI 大厂掌门与产品、AI 外网硬核与研究、AI 中文前沿与实战、Solo 一人公司与思维、官方动态与科技要闻），安装后首次加载自动写入本地存储，之后完全归你自由增删改。
- **可视化管理面板 & JSON 导入导出**
  - 点击浏览器工具栏图标即可搜索、按分类筛选、批量管理所有备注，支持一键导出 JSON 备份与跨设备导入。
- **极致隐私与安全**
  - 仅申请 `storage` 本地存储权限；**零外部网络请求、不读取 Cookie/Token、无统计埋点**；全部节点渲染使用安全纯文本接口（防 XSS）。

---

## 安装指南（Tabbit / Chrome 通用）

本项目采用原生 Manifest V3，**无需 `npm install` 或任何编译打包步骤**，直接加载即可运行：

### 1. 获取代码

```bash
git clone https://github.com/LeonardoRain/x-reader-kit.git
```

### 2. 在 Chrome 中加载

1. 打开 Chrome，地址栏输入 `chrome://extensions/` 并回车。
2. 打开右上角的 **开发者模式（Developer mode）** 开关。
3. 点击左上角 **加载已解压的扩展程序（Load unpacked）**。
4. 选择本地的 `x-reader-kit` 文件夹即可生效。
5. 刷新已打开的 `x.com` 页面，即可看到用户名旁的身份标签。

### 3. 在 Tabbit 中加载

Tabbit 基于 Chromium 内核，安装步骤与 Chrome 完全一致：

1. 在 Tabbit 地址栏输入 `chrome://extensions/`（或通过顶部菜单进入 **扩展程序 / Extensions**）。
2. 开启右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择 `x-reader-kit` 文件夹。
4. 建议点击地址栏右侧的拼图图标，将 **X Reader Kit** 固定到工具栏，随时打开管理面板。

---

## 目录结构与二次扩展

```text
x-reader-kit/
├── manifest.json         # Manifest V3 清单
├── icons/                # 16 / 48 / 128px 扩展图标
├── src/
│   ├── presets.js        # 预置分类配色与初始博主标签库（纯数据）
│   ├── storage.js        # 本地存储、数据规范化、校验与 JSON 导入导出
│   ├── content.js        # X 页面注入逻辑与内联编辑浮层
│   ├── content.css       # 自适应深浅色主题的胶囊与弹窗样式
│   ├── popup.html/css/js # 扩展弹出管理面板
└── tests/
    └── storage.test.mjs  # Node 内置测试套件（零外部依赖）
```

### 运行测试

需要 Node.js 20+：

```bash
node --test tests/storage.test.mjs
```

### 后续定制化演进方向（Roadmap）

- [ ] 阅读降噪：按关键词 / 互动阈值 / 推广特征折叠低质信息流
- [ ] 长文与 Thread 阅读模式优化（一键展开、Markdown 导出）
- [ ] 快捷键增强（快速打标签、快速加入/移出 List）
- [ ] 自定义多标签支持（同一博主可挂载多个维度标签）

---

## License

[MIT](./LICENSE)
