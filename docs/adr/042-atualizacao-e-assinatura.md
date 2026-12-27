# 042 · Atualização do BÓRAX e assinatura estável

Avaliação de 19/12/2026. A notarização fica fora deste escopo, por decisão do usuário.

## Situação

- O BÓRAX não se atualiza sozinho. Com CLIs que mudam de protocolo, uma versão antiga do app tende a ficar incompatível (ADR 039).
- A assinatura ad hoc muda a cada compilação. O macOS associa as permissões de Documentos e do microfone à assinatura e volta a perguntar a cada atualização.

## Decisão

- O plugin updater do Tauri é o caminho para a atualização. Ele exige uma chave própria de assinatura das atualizações, independente da Apple, e um endereço HTTPS fixo para o manifesto e os pacotes. Nenhum dos dois existe hoje. A adoção fica adiada até haver onde publicar as versões.
- Enquanto isso, a ADR 039 reduz o risco: CLIs incompatíveis são detectados e a correção é um clique.
- Uma identidade de assinatura estável (certificado Developer ID ou outro certificado de assinatura de código mantido entre versões) preserva as permissões do macOS. O instalador local já aceita `BORAX_SIGN_IDENTITY`. Isso não exige notarização.

## Próximos passos

1. Definir onde publicar as versões e o manifesto do updater.
2. Gerar a chave do updater e guardá-la fora do repositório.
3. Adotar a identidade de assinatura estável no `scripts/package-macos.sh`.
