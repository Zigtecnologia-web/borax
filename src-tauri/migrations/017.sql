-- Remove as tabelas do Architecture Inspector, descartado antes de ser lançado.
-- Bancos que chegaram a recebê-las num build local voltam limpos; nos demais,
-- esta migração não muda nada além da versão.
DROP INDEX IF EXISTS quality_runs_root;
DROP TABLE IF EXISTS quality_runs;
DROP TABLE IF EXISTS quality_approvals;
PRAGMA user_version=17;
