const tabs = [...document.querySelectorAll(".tab")];
const cards = [...document.querySelectorAll(".game-card")];
const search = document.getElementById("search");
const count = document.getElementById("shownCount");
const empty = document.getElementById("emptyState");
let filter = "all";
function updateGames(){
  const term = search.value.trim().toLowerCase();
  let shown = 0;
  cards.forEach(card => {
    const categoryMatch = filter === "all" || card.dataset.category === filter;
    const searchMatch = card.dataset.name.toLowerCase().includes(term);
    const visible = categoryMatch && searchMatch;
    card.hidden = !visible;
    if(visible) shown++;
  });
  count.textContent = String(shown).padStart(2,"0");
  empty.hidden = shown !== 0;
}
tabs.forEach(tab => tab.addEventListener("click", () => {
  tabs.forEach(t => t.classList.remove("selected"));
  tab.classList.add("selected");
  filter = tab.dataset.filter;
  updateGames();
}));
search.addEventListener("input", updateGames);
const menu = document.querySelector(".menu-btn");
menu.addEventListener("click", () => {
  const open = document.querySelector(".topbar").classList.toggle("menu-open");
  menu.setAttribute("aria-expanded", String(open));
});
document.querySelectorAll("nav a").forEach(a => a.addEventListener("click", () => {
  document.querySelector(".topbar").classList.remove("menu-open");
  menu.setAttribute("aria-expanded","false");
}));
