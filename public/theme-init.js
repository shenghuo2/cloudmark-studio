(function () {
  try {
    var t = localStorage.getItem("cloudmark-theme") || "system";
    var d =
      t === "dark" ||
      (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (d) {
      document.documentElement.classList.add("dark");
    }
  } catch {
    // ignore storage access errors
  }
})();
