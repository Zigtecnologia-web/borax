# 038 · Modelos adicionais do Codex

Decisão de 19/12/2026. O catálogo visível de `model/list` define a ordem inicial, os rótulos e o padrão. Quando essa lista contém modelos válidos, o Rust consulta também `codex debug models --bundled`. A consulta usa o mesmo CLI, com limite de oito segundos e 4 MiB. Falha ou incompatibilidade mantém a lista original.

O adaptador acrescenta apenas identificadores GPT válidos com prefixo `gpt-` ausentes da lista visível, inclusive os ocultos no catálogo embarcado. Esses itens recebem `unverified`. A interface indica que o acesso depende da conta. A seleção é explícita, sem teste pago, troca automática após recusa ou edição da configuração do CLI.

Aceite. Preservar o padrão e os rótulos do catálogo visível, impedir duplicatas e seleções fora do catálogo do agente, avisar antes do envio e manter as seleções separadas ao alternar agentes. A consulta complementar nunca roda para Claude.
