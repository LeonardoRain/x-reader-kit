(function (root) {
  const CATEGORIES = {
    "ai-leaders": {
      id: "ai-leaders",
      name: "AI 大厂掌门与产品",
      color: "amber"
    },
    "ai-global": {
      id: "ai-global",
      name: "AI 外网硬核与研究",
      color: "purple"
    },
    "ai-cn": {
      id: "ai-cn",
      name: "AI 中文前沿与实战",
      color: "blue"
    },
    "solo": {
      id: "solo",
      name: "Solo 一人公司与思维",
      color: "emerald"
    },
    "official": {
      id: "official",
      name: "官方动态与科技要闻",
      color: "slate"
    },
    "custom": {
      id: "custom",
      name: "自定义备注",
      color: "teal"
    }
  };

  // Preloaded 67 accounts with concise Chinese identity tags
  const PRESET_ALIASES = {
    // AI · 大厂掌门与产品 (16)
    "sama": { label: "OpenAI 掌门人", category: "ai-leaders", note: "Sam Altman · OpenAI CEO" },
    "gdb": { label: "OpenAI 总裁", category: "ai-leaders", note: "Greg Brockman · OpenAI 联合创始人 & 总裁" },
    "thsottiaux": { label: "Codex 负责人", category: "ai-leaders", note: "Tibo · OpenAI Codex & ChatGPT 核心负责人" },
    "nickaturley": { label: "ChatGPT 产品负责人", category: "ai-leaders", note: "Nick Turley · OpenAI VP & Head of ChatGPT" },
    "markchen90": { label: "OpenAI 首席研究官", category: "ai-leaders", note: "Mark Chen · OpenAI CRO" },
    "polynoamial": { label: "OpenAI 推理模型核心", category: "ai-leaders", note: "Noam Brown · o 系列推理模型核心科学家" },
    "darioamodei": { label: "Anthropic 掌门人", category: "ai-leaders", note: "Dario Amodei · Anthropic 联合创始人 & CEO" },
    "bcherny": { label: "Claude Code 创造者", category: "ai-leaders", note: "Boris Cherny · Anthropic Claude Code 核心工程师" },
    "mikeyk": { label: "Anthropic Labs / 前 IG 联创", category: "ai-leaders", note: "Mike Krieger · Anthropic Labs，前 CPO & Instagram 联合创始人" },
    "alexalbert__": { label: "Anthropic 开发者生态", category: "ai-leaders", note: "Alex Albert · Anthropic Research / Claude 生态" },
    "demishassabis": { label: "DeepMind 掌门人", category: "ai-leaders", note: "Demis Hassabis · Google DeepMind CEO、诺奖得主" },
    "jeffdean": { label: "前 Google 首席科学家", category: "ai-leaders", note: "Jeff Dean · Discovery Loop CEO，TPU/Gemini/TensorFlow 传奇" },
    "officiallogank": { label: "Google AI Studio 负责人", category: "ai-leaders", note: "Logan Kilpatrick · Gemini API & AI Studio 产品核心" },
    "joshwoodward": { label: "Gemini App 负责人", category: "ai-leaders", note: "Josh Woodward · Google VP，负责 Gemini App / Google Labs" },
    "vikaskansalhq": { label: "Gemini 订阅产品负责人", category: "ai-leaders", note: "Vikas Kansal · Google Gemini AI Subscriptions 产品负责人" },
    "mntruell": { label: "Cursor 掌门人", category: "ai-leaders", note: "Michael Truell · Cursor / Anysphere 联合创始人 & CEO" },

    // AI · 外网硬核与研究 (9)
    "simonw": { label: "AI 工程实战标杆", category: "ai-global", note: "Simon Willison · Django 联创，高频 LLM/Agent 实测记录" },
    "rasbt": { label: "LLM 架构布道者", category: "ai-global", note: "Sebastian Raschka · 《从零构建大模型》作者" },
    "drjimfan": { label: "NVIDIA 具身智能负责人", category: "ai-global", note: "Jim Fan · NVIDIA GEAR Lab 联合负责人" },
    "fchollet": { label: "Keras & ARC-AGI 作者", category: "ai-global", note: "François Chollet · 深度质疑并定义 AGI 评估标准" },
    "natolambert": { label: "开源模型 & 后训练专家", category: "ai-global", note: "Nathan Lambert · Interconnects 作者，前 Olmo 联合负责人" },
    "chipro": { label: "AI 系统架构专家", category: "ai-global", note: "Chip Huyen · 《AI Engineering》作者" },
    "swyx": { label: "AI Engineer 生态枢纽", category: "ai-global", note: "swyx · Latent Space 联创，AI 工程化布道者" },
    "emollick": { label: "沃顿 AI 应用教授", category: "ai-global", note: "Ethan Mollick · One Useful Thing 作者，AI 落地洞察" },
    "ylecun": { label: "图灵奖 · 世界模型派", category: "ai-global", note: "Yann LeCun · AMI Labs 创始人，前 Meta 首席 AI 科学家" },

    // AI · 中文前沿与实战 (23)
    "vikingmute": { label: "独立开发 · Agent 实战", category: "ai-cn", note: "Viking · TinyShip / 简单简历作者，MCP & AI 工程拆解" },
    "shao__meng": { label: "前 CTO · AI 架构拆解", category: "ai-cn", note: "meng shao · AI 前沿一手资料解读、Agent 构建与企业落地" },
    "alchainhust": { label: "花叔 · AI Native 实战", category: "ai-cn", note: "女娲.skill / Claude Code 橙皮书作者，GitHub 12万+ Star" },
    "hylarucoder": { label: "海拉鲁 · Agent 工程", category: "ai-cn", note: "海拉鲁编程客 · 探索 Agent 边界的实战工程师" },
    "iguangzhengli": { label: "独立开发 · AI 工具", category: "ai-cn", note: "Guangzheng Li · KapiNote & NextDevKit 作者" },
    "dongxi_nlp": { label: "NLP 博士 · 论文前沿", category: "ai-cn", note: "Dongxi 东锡 NLP · 模型底层原理与前沿实验解读" },
    "oran_ge": { label: "Cola CEO · AI 创业", category: "ai-cn", note: "Orange AI · Agent / Skill 生态与模型一线实测" },
    "indigox": { label: "Hallid.ai 联创 · 深度观察", category: "ai-cn", note: "indigo · AI 架构趋势与技术长文笔记" },
    "gorden_sun": { label: "AI 资讯日报", category: "ai-cn", note: "Gorden Sun · 连续日更 3 年的个人 AI 资讯日报" },
    "randyloop": { label: "独立开发 · AI 工具链", category: "ai-cn", note: "Randy Lu · Nowdex / Vimpo 作者，Product Engineer" },
    "dotey": { label: "宝玉 · AI 工程与前沿", category: "ai-cn", note: "中文 AI 圈高频一手技术翻译与软件工程分享" },
    "op7418": { label: "歸藏 · AIGC 与多模态", category: "ai-cn", note: "歸藏的 AIGC 周刊主理人，AI 工具与设计工作流" },
    "hitw93": { label: "Tw93 · 开源与 AI 编程", category: "ai-cn", note: "Pake / MiaoYan / Mole 作者，知名开源独立开发者" },
    "vista8": { label: "向阳乔木 · AI 产品观察", category: "ai-cn", note: "AI 产品体验拆解与 Personal Agent 前沿追踪" },
    "lijigang": { label: "李继刚 · 提示词哲学", category: "ai-cn", note: "结构化提示词方法论与 AI 深度思考者" },
    "khazix0918": { label: "卡兹克 · AI 深度测评", category: "ai-cn", note: "数字生命卡兹克 · AI 前沿产品与工程实践分享" },
    "xiaohu": { label: "小互 · AI 动态速递", category: "ai-cn", note: "xiaohu.ai · 全球前沿科技与 AI 动态整理" },
    "yetone": { label: "avante.nvim 作者", category: "ai-cn", note: "yetone · AI 编程工具与多款 AI 产品独立构建者" },
    "yuxiyou": { label: "尤雨溪 · Vue/Vite 作者", category: "ai-cn", note: "VoidZero 创始人，前端生态传奇（中文小号）" },
    "markbaii": { label: "AI 订阅与实测笔记", category: "ai-cn", note: "MarkBai · 模型避坑、订阅省钱与重度 AI 实测" },
    "liyue_ai": { label: "AI 工具与提示词", category: "ai-cn", note: "李岳 · AI 图像视频提示词、自动化与 Skill 实测" },
    "lixf888": { label: "AiCheap · AI 比价实测", category: "ai-cn", note: "Lix · AI 会员全网比价、API 与账号风控一线实测" },
    "fanfankp": { label: "AI · 羊毛 · 美股", category: "ai-cn", note: "fanfan · AI 工具分享与科技财经吐槽" },

    // Solo · 一人公司与思维 (6)
    "naval": { label: "个人杠杆思想家", category: "solo", note: "Naval Ravikant · AngelList 创始人，《纳瓦尔宝典》" },
    "paulg": { label: "YC 联创 · 创业教父", category: "solo", note: "Paul Graham · 硅谷第一性原理思考与创业写作标杆" },
    "danshipper": { label: "Every CEO · AI 写作", category: "solo", note: "Dan Shipper · AI 时代个人工作流与一人公司实践者" },
    "levelsio": { label: "一人公司传奇", category: "solo", note: "Pieter Levels · PhotoAI / Nomads 等多款高营收独立产品" },
    "gregisenberg": { label: "AI 创业点子与社区", category: "solo", note: "Greg Isenberg · Late Checkout CEO，拆解独立产品机会" },
    "thejustinwelsh": { label: "超级个体商业系统", category: "solo", note: "Justin Welsh · 务实的一人公司内容与变现方法论" },

    // 官方动态与科技要闻 (13)
    "openai": { label: "OpenAI 官方", category: "official", note: "OpenAI 官方账号" },
    "anthropicai": { label: "Anthropic 官方", category: "official", note: "Anthropic 官方账号" },
    "claudeai": { label: "Claude 官方", category: "official", note: "Claude 产品官方账号" },
    "geminiapp": { label: "Google Gemini 官方", category: "official", note: "Google Gemini 应用官方账号" },
    "dreamina_ai": { label: "即梦国际版官方", category: "official", note: "Dreamina AI · 字节跳动 AI 图像视频工具" },
    "google": { label: "Google 官方", category: "official", note: "Google 官方账号" },
    "microsoft": { label: "Microsoft 官方", category: "official", note: "微软官方账号" },
    "spacex": { label: "SpaceX 官方", category: "official", note: "SpaceX 官方账号" },
    "elonmusk": { label: "马斯克 · xAI/Tesla", category: "official", note: "Elon Musk · xAI / SpaceX / Tesla / X 掌门人" },
    "satyanadella": { label: "微软 CEO 纳德拉", category: "official", note: "Satya Nadella · Microsoft 董事长兼 CEO" },
    "tim_cook": { label: "苹果 CEO 库克", category: "official", note: "Tim Cook · Apple 掌门人" },
    "bbcbreaking": { label: "BBC 突发新闻", category: "official", note: "BBC 国际突发新闻快讯" },
    "realdonaldtrump": { label: "特朗普", category: "official", note: "Donald J. Trump · 美国总统" }
  };

  // Verified follower counts snapshot (auto-updated locally whenever you visit a profile)
  const PRESET_META = {
    "vikingmute": { followers: "7万" },
    "dotey": { followers: "27.2万" },
    "op7418": { followers: "19万" },
    "oran_ge": { followers: "18.9万" },
    "hitw93": { followers: "16.6万" },
    "vista8": { followers: "13.9万" },
    "khazix0918": { followers: "12.8万" },
    "alchainhust": { followers: "7.4万" },
    "gorden_sun": { followers: "7万" },
    "lijigang": { followers: "5.8万" },
    "indigox": { followers: "5.5万" },
    "dongxi_nlp": { followers: "4.3万" },
    "shao__meng": { followers: "3.8万" },
    "randyloop": { followers: "3.1万" },
    "hylarucoder": { followers: "2.4万" },
    "iguangzhengli": { followers: "2.3万" }
  };

  const api = { CATEGORIES, PRESET_ALIASES, PRESET_META };
  root.XAliasPresets = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
