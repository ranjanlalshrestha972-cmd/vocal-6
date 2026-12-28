/* Shared Home / Check Registration bottom navigation state. */
(() => {
  const nav = document.querySelector(".mobile-bottom-nav");
  if (!nav) return;

  const items = [...nav.querySelectorAll("[data-nav]")];
  const indicator = nav.querySelector("#bottomNavIndicator");
  const activeKey = location.pathname.endsWith("/check-registration.html") ? "status" : "home";
  const index = items.findIndex(item => item.dataset.nav === activeKey);

  items.forEach(item => item.classList.toggle("active", item.dataset.nav === activeKey));
  if (indicator && index >= 0) {
    indicator.style.transform = `translate3d(${index * 100}%, 0, 0)`;
  }
})();
