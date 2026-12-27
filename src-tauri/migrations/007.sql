CREATE TABLE mcp_links (
 project INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 server INTEGER NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
 settings TEXT NOT NULL,
 PRIMARY KEY(project,server)
);
CREATE TABLE mcp_rules (
 project INTEGER NOT NULL, server INTEGER NOT NULL,
 agent TEXT NOT NULL, kind TEXT NOT NULL, identifier TEXT NOT NULL,
 policy TEXT NOT NULL CHECK(policy IN ('allow','ask','deny')),
 PRIMARY KEY(project,server,agent,kind,identifier),
 FOREIGN KEY(project,server) REFERENCES mcp_links(project,server) ON DELETE CASCADE
);
CREATE TRIGGER mcp_forget AFTER DELETE ON projects BEGIN
 DELETE FROM mcp_links WHERE project=OLD.id;
 DELETE FROM mcp_servers WHERE json_extract(config,'$.scope')=OLD.id;
END;
CREATE TRIGGER mcp_delete AFTER DELETE ON mcp_servers BEGIN
 DELETE FROM mcp_links WHERE server=OLD.id;
END;
CREATE TRIGGER mcp_unlink AFTER DELETE ON mcp_links BEGIN
 DELETE FROM mcp_rules WHERE project=OLD.project AND server=OLD.server;
END;
CREATE TRIGGER mcp_edit AFTER UPDATE OF config ON mcp_servers WHEN OLD.config != NEW.config BEGIN
 DELETE FROM mcp_links WHERE server=OLD.id;
END;
PRAGMA user_version=7;
