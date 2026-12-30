import { preview } from "vite";
import { webkit, chromium } from "playwright";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 4195 } });
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        locale: "pt-BR",
        viewport: { width: 1250, height: 800 },
      });
      page.setDefaultTimeout(7000);
      await page.addInitScript(() => {
        let image;
        function sample() {
          const canvas = document.createElement("canvas");
          canvas.width = 1400;
          canvas.height = 900;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "navy";
          ctx.fillRect(0, 0, 1400, 900);
          ctx.fillStyle = "orange";
          ctx.fillRect(300, 240, 800, 420);
          return { mime: "image/png", data: canvas.toDataURL().split(",")[1] };
        }
        window.__TAURI_INTERNALS__ = {
          transformCallback: () => 1,
          invoke: async (cmd, args) => {
            switch (cmd) {
              case "get_preferences":
                return {
                  theme: "dark",
                  density: "balanced",
                  left: { width: 224, visible: true },
                  right: { width: 258, visible: true },
                };
              case "list_projects":
                return [
                  { id: 1, name: "Exemplo", path: "/fixture", favorite: false },
                ];
              case "list_files":
                return { items: [] };
              case "agent_status":
                return [
                  { agent: "claude", installed: true, authenticated: true },
                ];
              case "agent_models":
                return [];
              case "list_sessions":
                return image
                  ? [
                      {
                        id: 21,
                        title: "Imagem",
                        agent: "claude",
                        status: "done",
                      },
                    ]
                  : [];
              case "choose_attachments":
                return {
                  warnings: ["Inválido.xls — Documento inválido."],
                  files: [
                    {
                      path: "Hierarquia das séries – Mais Estudo.xlsx",
                      external: true,
                      text: "Aba: Séries\nLinha\tA\tB\n1\tTurma\tAno",
                      image: null,
                    },
                    {
                      path: "teste.png",
                      external: true,
                      image: sample(),
                      text: null,
                    },
                  ],
                };
              case "send_message":
                window.sentText = args.prompt;
                image = args.images[0];
                return 21;
              case "get_turns":
                return [
                  {
                    id: 33,
                    prompt: "",
                    attachments: [
                      {
                        name: "Hierarquia das séries – Mais Estudo.xlsx",
                        image: false,
                      },
                      { name: "teste.png", image: true },
                    ],
                    status: "done",
                    blocks: [],
                    image_count: 1,
                  },
                ];
              case "save_chat_image":
                window.savedImage = args.image;
                if (window.failSave) throw "Falha simulada";
                return !window.cancelSave;
              case "get_chat_image":
                if (
                  args.project !== 1 ||
                  args.session !== 21 ||
                  args.source.kind !== "turn" ||
                  args.source.id !== 33 ||
                  args.index !== 0
                )
                  throw "Imagem errada";
                return image;
            }
          },
        };
      });
      await page.goto(server.resolvedUrls.local[0]);
      await page.getByRole("button", { name: /Ver informações do projeto/ }).click();
      await page
        .getByRole("button", { name: "Conversas", exact: true })
        .click();
      await page.setViewportSize({ width: 850, height: 680 });
      await page.getByLabel("Anexar arquivos").click();
      await page.getByText(/Não anexado: Inválido.xls/).waitFor();
      await page.getByLabel("Fechar aviso de anexos").click();
      const sheet = page.getByText(/Hierarquia das séries.*Planilha/);
      await sheet.click();
      await page.getByText(/Aba: Séries/).waitFor();
      assert.equal(await page.evaluate(() => window.sentText), undefined);
      await sheet.click();
      const viewer = page.getByRole("dialog");
      const check = async (label) => {
        await page.getByRole("button", { name: label, exact: true }).click();
        await viewer.waitFor();
        const img = viewer.locator("img");
        await img.evaluate((el) => el.decode());
        const initial = (await img.boundingBox()).width;
        assert(initial > 200 && initial < 1400);
        await viewer.getByLabel("Ampliar imagem").click();
        assert((await img.boundingBox()).width > initial);
        assert.equal(await viewer.getByText("Ajustar").count(), 0);
        await page.keyboard.press("0");
        assert.equal((await img.boundingBox()).width, initial);
        await viewer.getByTitle("Tamanho original", { exact: true }).click();
        assert.equal((await img.boundingBox()).width, 1400);
        const download = viewer.getByLabel("Baixar imagem");
        await page.evaluate(() => {
          window.cancelSave = true;
        });
        await download.click();
        assert.equal(await download.innerText(), "Baixar");
        await page.evaluate(() => {
          window.cancelSave = false;
          window.failSave = true;
        });
        await download.click();
        await viewer.getByRole("alert").waitFor();
        await page.evaluate(() => {
          window.failSave = false;
        });
        await download.click();
        await viewer.getByText("Salva", { exact: true }).waitFor();
        assert(
          await img.evaluate(
            (el) =>
              el.src ===
              "data:" +
                window.savedImage.mime +
                ";base64," +
                window.savedImage.data,
          ),
        );
        assert.equal((await img.boundingBox()).width, 1400);
        await img.dblclick();
        assert.equal((await img.boundingBox()).width, initial);
      };
      await check("Visualizar teste.png");
      await page.keyboard.press("Escape");
      await viewer.waitFor({ state: "detached" });
      await page.getByLabel("Enviar mensagem").click();
      await check("Visualizar imagem 1");
      const prompt = await page.evaluate(() => window.sentText);
      assert.match(prompt, /Aba: Séries/);
      const card = page.getByRole("list", { name: "Arquivos anexados" });
      assert.equal(
        await card.innerText(),
        "Hierarquia das séries – Mais Estudo.xlsx",
      );
      assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth));
      assert.doesNotMatch(
        await page.locator(".question").innerText(),
        /Aba: Séries|Arquivo anexado/,
      );
      assert.doesNotMatch(prompt, /Inválido.xls/);
      await viewer.getByLabel("Fechar imagem").click();
      await viewer.waitFor({ state: "detached" });
      await page
        .getByRole("navigation")
        .getByText("Início", { exact: true })
        .click();
      await page
        .getByRole("navigation")
        .getByText("Conversas", { exact: true })
        .click();
      await page.getByRole("button", { name: "Visualizar imagem 1" }).waitFor();
      await card.waitFor();
      if (process.env.SHOTS) {
        await page.locator(".question").screenshot({
          path: `/tmp/borax-attachments-${engine.name()}.png`,
        });
      }
      console.log(engine.name(), "prévia, zoom, histórico e retorno OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
