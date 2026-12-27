// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Document, { Reading, keepLineBreaks } from "./Document";

afterEach(cleanup);
it("mostra GFM e permite consultar o texto original", () => {
  const source = [
    "# Guia",
    "",
    "- [x] Testado",
    "",
    "| Nome | Valor |",
    "| --- | --- |",
    "| A | 42 |",
    "",
    "```php",
    "echo $nome;",
    "```",
    "",
  ].join("\n");
  const { container } = render(
    <Document path="docs/Guia.MD" source={source} />,
  );
  screen.getByRole("heading", { name: "Guia" });
  screen.getByRole("table");
  screen.getByRole("checkbox", { checked: true });
  expect(container.querySelector(".hljs-variable")?.textContent).toBe("$nome");
  fireEvent.click(screen.getByText("Código-fonte"));
  expect(container.querySelector("pre")?.textContent).toBe(source);
  fireEvent.click(screen.getByText("Leitura"));
  screen.getByRole("table");
});
it("impede HTML ativo e recursos externos em documentos locais", () => {
  const { container } = render(
    <Document
      path="a.md"
      source={
        "<script>alert(1)</script>\n\n![Descrição](https://example.com/test.png)\n\n[link](javascript:alert(1))"
      }
    />,
  );
  expect(container.querySelector("img,script,a,iframe")).toBeNull();
  screen.getByText("Descrição");
});
it.each([
  ["modulo.PHP", "<?php function carregar($nome) { return 'ok'; }"],
  ["app.js", "function carregar() { return 'ok'; }"],
  ["lib.mjs", "function carregar() { return 'ok'; }"],
])("realça %s sem mudar o conteúdo", (path, source) => {
  const { container } = render(<Document path={path} source={source} />);
  expect(container.querySelector(".hljs-keyword")?.textContent).toBe(
    "function",
  );
  expect(container.querySelector(".hljs-string")?.textContent).toBe("'ok'");
  expect(container.querySelector("code")?.textContent).toBe(source);
});
it("preserva o destaque a partir do limite antigo de linhas e caracteres", () => {
  const source =
    "// " + "á".repeat(80000) + "\n".repeat(2100) + "const nome = 'fim'";
  const { container } = render(<Document path="longo.js" source={source} />);
  expect(container.querySelector("pre")?.textContent).toBe(source);
  expect(container.querySelector(".hljs-keyword")?.textContent).toBe("const");
});
it("mostra matemática e controla a abertura de links", () => {
  const { container } = render(
    <Document
      path="guia.md"
      source={"$x^2$\n\n[Ajuda](https://example.com)"}
    />,
  );
  expect(container.querySelector(".katex")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Ajuda" }).title).toBe(
    "https://example.com",
  );
  expect(container.querySelector("a")).toBeNull();
});
it("numera linhas sem alterar o texto copiado", () => {
  const source = "const a = 1;\nconst b = 2;";
  const { container } = render(<Document path="exemplo.js" source={source} />);
  fireEvent.click(screen.getByLabelText("Numerar linhas"));
  expect(container.querySelectorAll(".lineMark")).toHaveLength(2);
  expect(container.querySelector("code")?.textContent).toBe(source);
});

it("mantém as quebras de linha da descrição do Jira fora de blocos de código", () => {
  expect(keepLineBreaks("**Como** gestão\n**Eu quero** x\n\n```\na\nb\n```")).toBe(
    "**Como** gestão  \n**Eu quero** x\n\n```\na\nb\n```",
  );
  const { container } = render(
    <Reading source={"**Regras:**\n\n* Série nova\n* Sem etapa"} breaks />,
  );
  expect(container.textContent).not.toContain("*");
  expect(container.querySelectorAll("li")).toHaveLength(2);
  expect(container.querySelector("strong")?.textContent).toBe("Regras:");
});
