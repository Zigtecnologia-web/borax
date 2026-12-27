# 021 · Um cadastro MCP e habilitação por projeto

A [ADR 086](086-retomar-projeto.md) permite reconectar sem nova confirmação um servidor já aprovado no projeto, enquanto o destino for o mesmo.

Atualiza a ADR 017. Um cadastro exclusivo era excluído ao remover o projeto e desassociar apagava regras. O cadastro passa a ser global. A permissão de uso continua local ao projeto e ao agente.

O esquema 8 remove o escopo exclusivo sem disparar a invalidação de vínculos. O aplicativo cria a cópia privada studio.v7.sqlite3 antes da migração. Os vínculos existentes começam habilitados. Uma referência ao Chaves de um cadastro exclusivo fica restrita ao projeto de origem. A migração não lê senhas.

A lista de servidores mostra um interruptor por cadastro quando há um projeto selecionado. Habilitar pela primeira vez cria um vínculo com todas as operações bloqueadas. Desabilitar conserva as regras e as configurações locais, interrompe a conexão desse projeto e retira o servidor do chat, do Inspector e da integração com os agentes. Habilitar de novo restaura a política. Iniciar o processo continua exigindo uma conexão confirmada. Existe uma conexão ativa por cadastro.

Remover o projeto elimina seus vínculos e regras. Remover um servidor global exige confirmação explícita na interface e afeta todos os projetos. Renomear ou mudar a descrição preserva as permissões. Substituir o comando, argumentos, URL, ambiente ou modo de diretório invalida os vínculos para evitar transferir autorizações e credenciais a outro destino.
