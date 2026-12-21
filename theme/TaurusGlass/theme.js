// Taurus Liquid Glass — GPU-light cover backdrop (pre-blurs once per track on a 96x96 canvas)
(function taurusGlassTheme() {
  let lastSource = "";
  let pendingUrl = "";
  let loadSeq = 0;
  const offscreen = document.createElement("canvas");
  offscreen.width = 96;
  offscreen.height = 96;
  const ctx = offscreen.getContext("2d", { alpha: false });

  function isSafeCoverUrl(u) {
    try {
      const p = new URL(String(u || ""));
      return p.protocol === "https:" || (p.protocol === "http:" && (p.hostname === "127.0.0.1" || p.hostname === "localhost"));
    } catch {
      return false;
    }
  }

  // Scope --taurus-cover-url to document.body instead of :root to avoid full-document style recalc
  function applyCssCover(val) {
    if (document.body) {
      document.body.style.setProperty("--taurus-cover-url", `url(${JSON.stringify(val)})`);
    }
  }

  function isThemesDisabled() {
    return document.documentElement?.classList?.contains("taurus-themes-off");
  }

  function renderBlurredBackdrop(url) {
    if (!isSafeCoverUrl(url)) return;
    if (isThemesDisabled()) {
      pendingUrl = url;
      if (document.body) document.body.style.removeProperty("--taurus-cover-url");
      return;
    }
    if (url === lastSource) return;
    if (document.hidden) {
      pendingUrl = url;
      return;
    }
    pendingUrl = "";
    lastSource = url;
    const seq = ++loadSeq;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (seq !== loadSeq) return;
      try {
        ctx.save();
        ctx.fillStyle = "#0c0e14";
        ctx.fillRect(0, 0, 96, 96);
        ctx.filter = "blur(12px) saturate(165%) brightness(0.40)";
        ctx.drawImage(img, -12, -12, 120, 120);
        ctx.restore();
        applyCssCover(offscreen.toDataURL("image/jpeg", 0.72));
      } catch {
        applyCssCover(url);
      }
    };
    img.onerror = () => {
      if (seq === loadSeq) applyCssCover(url);
    };
    img.src = url;
  }

  function resolveCover() {
    const item = window.Spicetify?.Player?.data?.item;
    const meta = item?.metadata || {};
    let url = meta.image_small_url || meta.image_url || meta.image_large_url || item?.album?.images?.[0]?.url || "";
    if (url.startsWith("spotify:image:")) {
      url = "https://i.scdn.co/image/" + url.slice("spotify:image:".length);
    }
    if (url) renderBlurredBackdrop(url);
  }

  function init() {
    if (!window.Spicetify?.Player) {
      setTimeout(init, 300);
      return;
    }
    resolveCover();
    Spicetify.Player.addEventListener("songchange", resolveCover);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !isThemesDisabled() && pendingUrl) renderBlurredBackdrop(pendingUrl);
    });
    window.addEventListener("taurus-themes-toggle", (ev) => {
      if (ev?.detail?.enabled === false) {
        if (document.body) document.body.style.removeProperty("--taurus-cover-url");
      } else {
        lastSource = "";
        resolveCover();
      }
    });
  }
  init();
})();
