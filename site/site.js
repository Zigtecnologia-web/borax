const $ = (selector) => document.querySelector(selector);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const slides = [
  [
    "Do código ao teste,",
    "com IA ao seu lado.",
    $(".intro").textContent,
    "welcome",
    $(".bori").alt,
  ],
  [
    "Você faz o plano.",
    "A IA põe em prática.",
    "Escolha Claude Code ou Codex, aprove as etapas e acompanhe as mudanças nos arquivos do projeto.",
    "working",
    "Bori trabalhando em seu notebook",
  ],
  [
    "Uma página,",
    "várias telas.",
    "Compare celular, tablet e notebook no Device Lab. Confira o resultado no seu aparelho com um QR Code.",
    "done",
    "Bori comemorando o resultado",
  ],
];
for (const slide of slides) {
  const img = new Image();
  img.src = "assets/bori-" + slide[3] + ".webp";
}
const dots = [...document.querySelectorAll(".dots button")];
let current = 0,
  playing = !reduced.matches,
  timer,
  visible = true;
function schedule() {
  clearInterval(timer);
  if (playing && visible && !document.hidden)
    timer = setInterval(() => show(current + 1), 8000);
}
function playback(value) {
  playing = value;
  $("#play").setAttribute(
    "aria-label",
    playing ? "Pausar transições" : "Iniciar transições",
  );
  $("#play use").setAttribute(
    "href",
    "assets/icons.svg#" + (playing ? "Pause" : "Play"),
  );
  $(".bori").style.animationPlayState = playing ? "running" : "paused";
  $(".copy").setAttribute("aria-live", playing ? "off" : "polite");
  schedule();
}
function enter(element) {
  element.classList.remove("enter");
  void element.offsetWidth;
  element.classList.add("enter");
}
function show(index) {
  current = (index + slides.length) % slides.length;
  const [title, line, description, pose, alt] = slides[current];
  $("h1").firstChild.textContent = title;
  $("h1 em").textContent = line;
  $(".intro").textContent = description;
  $(".bori").src = "assets/bori-" + pose + ".webp";
  $(".bori").alt = alt;
  dots.forEach((dot, i) =>
    dot.setAttribute("aria-current", String(i === current)),
  );
  enter($("h1"));
  enter($(".intro"));
  if (!reduced.matches)
    $(".bori").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
}
function selectSlide(index) {
  playback(false);
  show(index);
}
dots.forEach((button, i) => (button.onclick = () => selectSlide(i)));
document
  .querySelectorAll("[data-move]")
  .forEach(
    (button) =>
      (button.onclick = () =>
        selectSlide(current + Number(button.dataset.move))),
  );
$("#play").onclick = () => playback(!playing);
document.addEventListener("visibilitychange", schedule);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  schedule();
}).observe($("#inicio"));
reduced.addEventListener("change", () => playback(!reduced.matches));
playback(playing);
let seed = 42;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 165; i++) {
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const [key, value] of Object.entries({
    cx: rand() * 700 - 50,
    cy: rand() * 510,
    r: rand() * 1.35 + 0.3,
    opacity: rand() * 0.68 + 0.14,
    fill: i % 4 ? "#ddcffd" : "#80eaff",
  }))
    dot.setAttribute(key, value);
  $("#sky").append(dot);
}
const screens = {
  lab: [$(".preview img").alt, $("figcaption").textContent],
  conversas: [
    "Conversa com Claude Code sobre o projeto fictício Trilhas",
    "Peça uma mudança ao agente e acompanhe a resposta ao lado dos arquivos do projeto.",
  ],
  tarefas: [
    "Lista de tarefas e checklist do projeto fictício Trilhas",
    "Organize as próximas entregas com prazos, checklists e conversas vinculadas.",
  ],
};
const buttons = document.querySelectorAll("[data-screen]");
const preview = $(".preview img");
buttons.forEach(
  (button) =>
    (button.onclick = () => {
      const key = button.dataset.screen;
      buttons.forEach((item) =>
        item.setAttribute("aria-pressed", String(item === button)),
      );
      preview.src = "assets/" + key + ".webp";
      preview.alt = screens[key][0];
      $("figcaption").textContent = screens[key][1];
      enter(preview);
    }),
);
const dialog = $("dialog");
$(".preview").onclick = () => {
  $("dialog img").src = preview.src;
  $("dialog img").alt = preview.alt;
  dialog.showModal();
};
dialog.onclick = (event) => {
  if (event.target !== $("dialog img")) dialog.close();
};
function menu(open) {
  $(".menu").setAttribute("aria-expanded", String(open));
  $("nav").classList.toggle("open", open);
}
$(".menu").onclick = () => menu(!$("nav").classList.contains("open"));
document.addEventListener("click", (e) => {
  if (!e.target.closest(".menu")) menu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("nav").classList.contains("open")) {
    menu(false);
    $(".menu").focus();
  }
});
