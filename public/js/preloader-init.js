(() => {
  try {
    const prefersReduced = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (sessionStorage.getItem("v6_intro_seen") === "1" || prefersReduced) {
      document.documentElement.classList.add("v6-intro-skip");
    } else {
      document.documentElement.classList.add("v6-intro-active");
    }
  } catch {
    document.documentElement.classList.add("v6-intro-skip");
  }
})();
