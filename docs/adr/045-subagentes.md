# 045 · Acompanhamento de subagentes

O Rust correlaciona os sinais dentro de cada turno. Cada subagente identificado ocupa um bloco de atividade com metadados opcionais e uma sequência de eventos. A interface usa a ordem de descoberta, sem mostrar IDs, prompts de delegação ou caminhos na linha de resumo. O texto técnico das chamadas continua em Atividades. A resposta principal e a voz permanecem separadas das mensagens internas.

O contrato gerado por codex app-server 0.146.0 distingue collabAgentToolCall, agentsStates e subAgentActivity. A confirmação de criação sem estado indica inicialização. O Claude pode identificar a tarefa por task_id, run_id e tool_use_id. Eventos de shell e tarefas internas não contam. Um resultado ausente segue desconhecido ao fim do turno. Não há novo processo, comando IPC, permissão ou migração.
