# 022 · Resultado da atualização de capacidades MCP

O comando de atualização apenas sinaliza uma nova descoberta. A conclusão do IPC não confirma que o servidor respondeu.

O estado em memória do servidor distingue atualização em andamento, conclusão com ou sem alterações e falha. Durante a consulta a interface mantém o catálogo, desabilita o botão de atualização e permite desconectar. O Rust rejeita pedidos duplicados. A conclusão é registrada após a validação da resposta. A comparação considera as capacidades anunciadas e as quatro listas normalizadas, sem usar o horário da descoberta como evidência de mudança. O horário mostrado corresponde ao fim da consulta.

O retorno aparece junto às ações em todas as abas do servidor. Um estado acessível acompanha o botão, que respeita a preferência de redução de movimento. Falhas de descoberta seguem a política existente de reconexão. Uma nova conexão ou desconexão limpa o resultado anterior.
