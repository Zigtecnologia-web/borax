import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script em JavaScript, sem tipos
import { missing } from "../../scripts/i18n-scan.mjs";
import catalog from "./en.json";
import { locale, resolveLanguage, setLanguage, tr, trm } from ".";

const slots = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();
afterEach(() => setLanguage("pt"));

describe("catálogo em inglês", () => {
  it("cobre todos os textos da interface e do Rust", () => {
    expect(missing()).toEqual([]);
  }, 20_000);
  it("mantém valores e espaços de cada texto", () => {
    for (const [pt, en] of Object.entries(catalog)) {
      expect(slots(en), pt).toBe(slots(pt));
      expect(/^\s/.test(en), pt).toBe(/^\s/.test(pt));
      expect(/\s$/.test(en), pt).toBe(/\s$/.test(pt));
      expect(en.trim(), pt).not.toBe("");
    }
  });
  it("preserva os marcadores que o Rust lê de volta", () => {
    setLanguage("en");
    for (const text of [
      "[Vídeo anexado: a.mov]",
      "[Imagem anexada: a.png]",
      '--- Arquivo anexado: "a.txt" ---',
      "--- Fim do arquivo ---",
      "Analise o material anexado.",
    ])
      expect([tr(text), trm(text)]).toEqual([text, text]);
    const plan = Object.entries(catalog).find(([pt]) =>
      pt.includes("SUBTAREFA |"),
    );
    expect(plan?.[1]).toContain("SUBTAREFA |");
  });
});

describe("idioma", () => {
  it("segue o sistema quando não há escolha", () => {
    expect(resolveLanguage(undefined, "pt-PT")).toBe("pt");
    expect(resolveLanguage(undefined, "de-DE")).toBe("en");
    expect(resolveLanguage("pt", "en-US")).toBe("pt");
  });
  it("traduz a interface sem tocar nos valores", () => {
    expect(tr("Pedido de {0}", "Nome")).toBe("Pedido de Nome");
    setLanguage("en");
    expect(locale()).toBe("en-US");
    expect(tr("Pedido de {0}", "Nome")).toBe("Request from Nome");
    expect(tr("Meu projeto da escola")).toBe("Meu projeto da escola");
  });
  it("traduz mensagens prontas do Rust", () => {
    setLanguage("en");
    expect(trm("Error: Projeto indisponível.")).toBe(
      "Error: Project unavailable.",
    );
    expect(trm("Projeto indisponível.\n\nDetalhes: Erro 5")).toBe(
      "Project unavailable.\n\nDetails: Erro 5",
    );
    expect(trm("Arquivo.pdf: PDF protegido. Anexe uma cópia sem senha.")).toBe(
      "Arquivo.pdf: Protected PDF. Attach a copy without a password.",
    );
    expect(trm("O Git recusou a operação.\nfatal: Nome")).toBe(
      "Git refused the operation.\nfatal: Nome",
    );
    expect(trm("Criar evento?")).toBe("Create event?");
    expect(trm("Usar “Run query”?")).toBe("Use “Run query”?");
    expect(trm("saída qualquer de um CLI")).toBe("saída qualquer de um CLI");
    expect(trm(undefined)).toBeUndefined();
  });
});
