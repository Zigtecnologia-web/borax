// Os testes rodam em português; o jsdom informa en-US.
if (typeof window !== "undefined")
  Object.defineProperty(window.navigator, "language", {
    value: "pt-BR",
    configurable: true,
  });
