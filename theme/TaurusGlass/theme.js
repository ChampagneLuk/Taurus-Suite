// Taurus Liquid Glass — GPU-light cover backdrop (pre-blurs once per track on a 96x96 canvas)
(function taurusGlassTheme() {
  let lastSource = "";
  const offscreen = document.createElement("canvas");
  offscreen.width = 96;
  offscreen.height = 96;
  const ctx = offscreen.getContext("2d", { alpha: false });

  function renderBlurredBackdrop(url) {
    if (!url || url === lastSource) return;
    lastSource = url;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        ctx.save();
        ctx.filter = "blur(12px) saturate(165%) brightness(0.40)";
        ctx.drawImage(img, -12, -12, 120, 120);
        ctx.restore();
        const dataUrl = offscreen.toDataURL("image/jpeg", 0.72);
        document.documentElement.style.setProperty("--taurus-cover-url", `url("${dataUrl}")`);
      } catch {
        // Fallback if CORS blocks canvas readback
        document.documentElement.style.setProperty("--taurus-cover-url", `url("${url}")`);
      }
    };
    img.onerror = () => {
      document.documentElement.style.setProperty("--taurus-cover-url", `url("${url}")`);
    };
    img.src = url;
  }

  function resolveCover() {
    const item = window.Spicetify?.Player?.data?.item;
    const meta = item?.metadata || {};
    let url = meta.image_small_url || meta.image_url || meta.image_large_url || "";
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
  }
  init();
})();
