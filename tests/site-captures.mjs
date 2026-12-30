// Capturas da interface compilada, com IPC fictício. Não abre o aplicativo instalado.
import { chromium } from "playwright";
import { preview } from "vite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const tmp = mkdtempSync(join(tmpdir(), "borax-site-"));
const server = await preview({
  preview: { host: "127.0.0.1", port: 4194, strictPort: true },
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    locale: "pt-BR",
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1.5,
    colorScheme: "dark",
  });
  page.setDefaultTimeout(7000);
  const url = server.resolvedUrls.local[0];
  await page.route("**/*", (route) =>
    route.request().url().startsWith(url) ? route.continue() : route.abort(),
  );
  await page.addInitScript(() => {
    function demo(w, h) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext("2d");
      c.scale(w / 390, w / 390);
      const text = (label, x, y, size, weight = 600, color = "#fff") => {
        c.fillStyle = color;
        c.font = weight + " " + size + "px Arial";
        c.fillText(label, x, y);
      };
      c.fillStyle = "#f7f6ff";
      c.fillRect(0, 0, 390, 1300);
      const card = (top, height, colors) => {
        const grad = c.createLinearGradient(0, top, 0, top + height);
        colors.forEach((col, i) =>
          grad.addColorStop(i / (colors.length - 1), col),
        );
        c.fillStyle = grad;
        c.fillRect(0, top, 390, height);
        c.fillStyle = "#fff6cf";
        c.beginPath();
        c.arc(254, top + height * 0.42, 42, 0, 7);
        c.fill();
        ["#9979b7", "#64559a", "#382f70", "#1a1842"].forEach((col, i) => {
          c.fillStyle = col;
          c.beginPath();
          c.moveTo(0, top + height);
          for (let x = 0; x <= 400; x += 4)
            c.lineTo(
              x,
              top +
                height * (0.52 + i * 0.103) +
                Math.sin(x * 0.018 + i * 2) * 35 +
                Math.sin(x * 0.044 + i) * 8,
            );
          c.lineTo(400, top + height);
          c.fill();
        });
      };
      if (w > 540) {
        c.scale(1, 1);
        card(0, Math.min((h * 390) / w, 350), [
          "#7f85f6",
          "#ffb1a4",
          "#fce7b4",
        ]);
        text("△  Trilhas", 23, 38, 15);
        text("Explorar      Favoritos", 267, 36, 10);
        text("BAHIA   /   BRASIL", 24, 107, 9);
        text("Chapada Diamantina", 23, 140, 28, 800);
        text("Conheça os percursos   →", 24, 167, 12);
        if (h > w) {
          text("Explore a região", 24, 392, 20, 700, "#201945");
          text(
            "Morro do Pai Inácio       1,2 km      Fácil",
            24,
            435,
            13,
            600,
            "#534779",
          );
        }
        return canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
      }
      card(0, 476, ["#7f85f6", "#ffb1a4", "#fce7b4"]);
      text("△  Trilhas", 24, 94, 24, 800);
      text("☰", 335, 93, 23);
      text("BAHIA   /   BRASIL", 26, 368, 13);
      text("Chapada", 24, 414, 42, 800);
      text("Diamantina", 24, 456, 42, 800);
      text("Explore a região", 24, 532, 25, 700, "#201945");
      ["Morro do Pai Inácio", "Vale do Pati", "Cachoeira da Fumaça"].forEach(
        (name, i) => {
          const y = 562 + i * 88;
          c.fillStyle = ["#d6cbfb", "#afebde", "#ffd3bf"][i];
          c.beginPath();
          c.roundRect(24, y, 68, 68, 18);
          c.fill();
          text("△", 43, y + 44, 34, 700, "#332962");
          text(name, 109, y + 27, 17, 700, "#282343");
          text(
            ["1,2 km  ·  Fácil", "45 km  ·  Difícil", "12 km  ·  Moderada"][i],
            109,
            y + 51,
            14,
            500,
            "#645e83",
          );
          text("›", 348, y + 42, 28, 500, "#645e83");
        },
      );
      return canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
    }
    const date = new Date().toLocaleDateString("sv-SE");
    const titles = [
      "Criar a página de trilhas",
      "Ajustar o mapa no celular",
      "Adicionar filtros de distância",
      "Revisar as fotos dos roteiros",
      "Validar a navegação por teclado",
      "Testar a busca por região",
      "Atualizar a lista de destinos",
    ];
    const session = {
      id: 1,
      turn_id: 8,
      title: titles[0],
      status: "done",
      agent: "claude",
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: async (cmd, args) => {
        switch (cmd) {
          case "get_preferences":
            return {
              theme: "dark",
              density: "balanced",
              left: { visible: true, width: 210 },
              right: { visible: true, width: 284 },
            };
          case "list_projects":
            return [
              {
                id: 1,
                name: "Trilhas",
                path: "/projetos/trilhas",
                favorite: true,
              },
            ];
          case "agent_status":
            return ["claude", "codex"].map((agent) => ({
              agent,
              installed: true,
              authenticated: true,
            }));
          case "list_files":
            return {
              items: [
                "components",
                "public",
                "src",
                "styles",
                "index.html",
                "package.json",
                "README.md",
                "vite.config.ts",
              ].map((name, i) => ({ name, path: name, folder: i < 4 })),
            };
          case "list_sessions":
            return [session];
          case "get_turns":
            return [
              {
                id: 8,
                status: "done",
                prompt:
                  "Crie uma página de trilhas para a Chapada Diamantina. Quero filtrar por nível de dificuldade e distância.",
                blocks: [
                  {
                    kind: "assistant",
                    text: "## Página de trilhas pronta\n\nAdicionei os filtros e organizei os percursos em cartões com distância e dificuldade.\n\n| Trilha | Distância | Nível |\n|---|---|---|\n| Morro do Pai Inácio | 1,2 km | Fácil |\n| Vale do Pati | 45 km | Difícil |\n| Cachoeira da Fumaça | 12 km | Moderada |\n\nConfira o resultado no **Device Lab**.",
                  },
                ],
              },
            ];
          case "list_tasks":
            return titles.map((title, i) => ({
              id: i + 1,
              version: 1,
              session: i === 0 ? 1 : null,
              body: {
                title,
                planned: i < 4 ? date : "",
                due: "",
                done: i === 6,
                jira: null,
                notes: i
                  ? ""
                  : "Organizar os percursos da Chapada por distância e dificuldade.",
                steps: i
                  ? []
                  : [
                      "Criar os cartões de trilha",
                      "Adicionar os filtros",
                      "Testar no celular",
                    ].map((text, j) => ({ text, done: j < 2 })),
              },
            }));
          case "dev_catalog":
            return { applications: [], links: [], choices: [], warnings: [] };
          case "dev_servers":
            return { listeners: [], instances: [] };
          case "lab_start":
            setTimeout(() => {
              args.events.onmessage({
                kind: "frame",
                value: demo(args.metrics.width, args.metrics.height),
                frame: 1,
              });
              args.events.onmessage({ kind: "loaded" });
            }, 60);
            break;
          case "agent_models":
            return [{ id: "sonnet", label: "Sonnet", default: true }];
          case "agent_commands":
          case "detect_git":
          case "list_reviews":
          case "mcp_servers":
            return [];
        }
      },
    };
  });
  const shot = async (name) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(850);
    const value = await page.locator("body").innerText();
    assert.match(value, /Trilhas/);
    assert.doesNotMatch(value, /mais[ -]estudo|\/Users\/|@/i);
    const file = join(tmp, name + ".png");
    await page.screenshot({ path: file, animations: "disabled" });
    execFileSync("cwebp", [
      "-quiet",
      "-q",
      "92",
      file,
      "-o",
      "site/assets/" + name + ".webp",
    ]);
  };
  await page.goto(url);
  await page.locator(".recent").getByText("Trilhas").click();
  const nav = (name) =>
    page.locator("nav").getByText(name, { exact: true }).click();
  await nav("Conversas");
  await page.getByText("Página de trilhas pronta").first().waitFor();
  await shot("conversas");
  await nav("Tarefas");
  await page.getByText("Ajustar o mapa no celular").first().waitFor();
  await shot("tarefas");
  await nav("Device Lab");
  await page.getByLabel("URL local").fill("http://localhost:5173");
  await page.getByLabel("Abrir aplicação").click();
  await page.locator(".labScreen").first().waitFor();
  await page.getByLabel("Comparar aparelhos").click();
  await page.locator(".compareCell .labScreen").nth(2).waitFor();
  await shot("lab");
} finally {
  await browser.close();
  await server.close();
  rmSync(tmp, { recursive: true });
}
