(function (root) {
  /**
   * Parse X/Twitter localized compact view counts into integer numbers.
   * Examples: "7.3万" -> 73000, "1.2亿" -> 120000000, "12.5K" -> 12500, "3,420" -> 3420
   */
  function parseCompactNumber(raw) {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return Math.max(0, Math.round(raw));
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw.trim().replace(/,/g, "").replace(/\s+/g, "");
    if (!cleaned) return null;

    const match = cleaned.match(/^(\d+(?:\.\d+)?)(亿|万|B|M|K)?$/i);
    if (!match) return null;

    const value = parseFloat(match[1]);
    if (!Number.isFinite(value)) return null;
    const unit = (match[2] || "").toUpperCase();

    const multipliers = {
      "": 1,
      "K": 1e3,
      "M": 1e6,
      "B": 1e9,
      "万": 1e4,
      "亿": 1e8
    };
    const mult = multipliers[unit] || 1;
    return Math.round(value * mult);
  }

  function formatCompactNumber(num) {
    if (!Number.isFinite(num) || num < 0) return "0";
    if (num >= 1e6) return `${(num / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    if (num >= 1e4) return `${(num / 1e4).toFixed(1).replace(/\.0$/, "")}万`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
    return String(Math.round(num));
  }

  /**
   * Compute views-per-hour velocity and heat level.
   * Uses a minimum age floor of 0.25h (15 min) so brand-new posts don't spike artificially.
   */
  function computeVelocity(views, timestampMs, nowMs = Date.now()) {
    if (!Number.isFinite(views) || views <= 0) return null;
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) return null;

    const ageHours = Math.max(0.25, (nowMs - timestampMs) / 3600000);
    // Ignore very old posts (> 14 days) for real-time velocity heat
    const perHour = views / ageHours;
    let level = "normal";
    if (ageHours <= 336) {
      if (perHour >= 10000) level = "hot";
      else if (perHour >= 1000) level = "warm";
    }

    let label;
    if (perHour >= 1e6) label = `${(perHour / 1e6).toFixed(1).replace(/\.0$/, "")}M/h`;
    else if (perHour >= 1e3) label = `${(perHour / 1e3).toFixed(1).replace(/\.0$/, "")}K/h`;
    else label = `${Math.round(perHour)}/h`;

    return {
      perHour: Math.round(perHour),
      ageHours,
      level,
      label
    };
  }

  function computeMedian(numbers) {
    const valid = numbers.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
    if (valid.length === 0) return 0;
    const mid = Math.floor(valid.length / 2);
    if (valid.length % 2 === 1) return valid[mid];
    return Math.round((valid[mid - 1] + valid[mid]) / 2);
  }

  function computeViralMultiple(views, medianViews) {
    if (!Number.isFinite(views) || !Number.isFinite(medianViews) || medianViews < 100) {
      return null;
    }
    const multiple = views / medianViews;
    return {
      multiple,
      isViral: multiple >= 3,
      label: `${multiple.toFixed(1)}×`
    };
  }

  const api = {
    parseCompactNumber,
    formatCompactNumber,
    computeVelocity,
    computeMedian,
    computeViralMultiple
  };

  root.XReaderMetrics = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
