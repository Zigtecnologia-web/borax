# 109 · Login mantido entre sessões do Device Lab

Decisão de 29/12/2026. Complementa as ADRs [010](010-device-lab.md), [035](035-economia-device-lab.md), [082](082-webkit-e-simulador.md) e [084](084-notebooks-e-comparacao.md).

Cada sessão do Lab abre um navegador com perfil temporário vazio. Entrar na comparação, sair dela, trocar o motor ou voltar depois de cinco minutos fora abria outra sessão, e a aplicação aparecia deslogada.

O Rust passa a guardar os cookies, o localStorage e o sessionStorage da aplicação ao encerrar uma sessão e a repô-los na seguinte, antes da primeira requisição (`lab/state.rs`). A cópia vale para o mesmo projeto e a mesma origem e serve aos dois motores. Se houver outra sessão aberta na mesma aplicação, ela é copiada na hora. Entre sessões paralelas vale a última em que a pessoa clicou ou digitou. O armazenamento é reposto só no primeiro documento, para não desfazer um logout.

Os dados ficam só na memória do BÓRAX, nunca em disco nem no log. **Encerrar sessão** e fechar o aplicativo os apagam. A leitura espera no máximo 500 ms, para que uma página travada não prenda a interface.

Na comparação, trocar um aparelho reaplica o perfil na mesma sessão, como já ocorria com o aparelho principal, e mantém a página aberta.

## Limites

- IndexedDB, Cache Storage e tokens guardados só em variáveis da página não são copiados.
- Os aparelhos da comparação têm sessões independentes depois de abertos: entrar ou sair em um não altera os outros. Um servidor que troca o token a cada renovação, ou que prende a sessão ao User-Agent, pode deslogar os demais.
- No WebKit, cookies `Secure` podem não ser enviados a endereços HTTP locais.

## Aceite

`lab_chromium_keeps_login`, `lab_webkit_keeps_login` e `lab_engines_share_login` abrem navegadores reais e conferem o login na sessão seguinte e que o logout não volta. Os testes de `lab::state` cobrem o isolamento por projeto e origem e a escolha entre sessões paralelas. O Vitest confere que só **Encerrar sessão** apaga o login e que trocar um aparelho da comparação não abre outra sessão.
