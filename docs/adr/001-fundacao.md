# 001 · Preferências sob controle do Rust

Aceita em 17/12/2026. A interface precisa recuperar a aparência sem acesso genérico a arquivos. Usaremos SQLite empacotado pelo rusqlite e um documento JSON tipado por conjunto de preferências, com esquema versionado por user_version. Isso evita expor SQL à WebView e mantém o armazenamento no diretório privado da aplicação. O custo inclui compilar o SQLite e manter os tipos nas duas linguagens. Mudanças no formato precisam de teste de migração. Não criar tabelas de sessões antes de validar a continuidade dos CLIs.
