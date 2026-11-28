(function (root) {
  // High-precision local rules for Chinese & English X reply spam / adult spam / crypto scams.
  // Designed to avoid false positives on genuine tech/AI discussions.
  const SPAM_RULES = [
    {
      id: "adult-spam",
      reason: "疑似色情/黄推引流",
      pattern: /(约炮|同城约|上门服务|包夜|楼凤|嫩模|福利姬|看片加|免费看片|私密视频|丝袜诱惑|少妇|萝莉资源|成人视频|外围女|空降可约|点击主页看完整)/i
    },
    {
      id: "gambling-spam",
      reason: "疑似博彩/赌博引流",
      pattern: /(澳门新葡京|在线发牌|首存送|棋牌捕鱼|真人视讯|百家乐|体育滚球|稳赢计划|带单回血|彩票计划)/i
    },
    {
      id: "contact-funnel",
      reason: "疑似私域/加群引流",
      pattern: /(加[微vV信][\s:：]*[a-zA-Z0-9_-]{4,}|进电报群|进TG群|私信领资料|主页置顶领|免费领课程|日入过千|副业日结|兼职日结|无脑搬砖)/i
    },
    {
      id: "crypto-scam",
      reason: "疑似币圈空投/诈骗引流",
      pattern: /(claim your free airdrop|dm me for recovery|whatsapp.*crypto|100x gem.*dm|guaranteed profit.*usdt|私信带单.*合约|稳赚不赔.*USDT)/i
    }
  ];

  const ADULT_EMOJI_RE = /[🔞💦🍑🍆💋😈🔥🥵]/g;

  /**
   * Evaluate whether a reply tweet text looks like comment-section spam.
   * Returns { flagged: boolean, reason: string }.
   */
  function evaluateCommentNoise(text, authorName = "") {
    const combined = `${text || ""}`.trim();
    const author = `${authorName || ""}`.trim();

    for (const rule of SPAM_RULES) {
      if (rule.pattern.test(combined) || (rule.id === "adult-spam" && rule.pattern.test(author))) {
        return { flagged: true, reason: rule.reason };
      }
    }

    // Short replies packed with adult-bait emojis
    const emojiMatches = combined.match(ADULT_EMOJI_RE);
    if (emojiMatches && emojiMatches.length >= 3 && combined.length < 80) {
      return { flagged: true, reason: "疑似低质表情引流" };
    }

    return { flagged: false, reason: "" };
  }

  const api = {
    SPAM_RULES,
    evaluateCommentNoise
  };

  root.XReaderFilter = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
