-- Remove exclusivity without firing the former association deletion trigger.
DROP TRIGGER mcp_edit;
DROP TRIGGER mcp_forget;
ALTER TABLE mcp_links ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1));

-- Keep Keychain references from exclusive registrations in the original project.
INSERT OR IGNORE INTO mcp_links(project,server,settings,enabled)
SELECT p.id,s.id,'{}',0 FROM mcp_servers s JOIN projects p ON p.id=json_extract(s.config,'$.scope')
WHERE coalesce(json_extract(s.config,'$.settings.credential'),'')<>'';
UPDATE mcp_links AS l SET settings=json_set(l.settings,
    '$.credential',json_extract(s.config,'$.settings.credential'),
    '$.variable',coalesce(json_extract(s.config,'$.settings.variable'),''))
FROM mcp_servers AS s
WHERE s.id=l.server AND json_extract(s.config,'$.scope')=l.project
 AND coalesce(json_extract(s.config,'$.settings.credential'),'')<>''
 AND coalesce(json_extract(l.settings,'$.credential'),'')='';
UPDATE mcp_servers SET config=json_remove(config,'$.settings.credential','$.settings.variable')
 WHERE json_extract(config,'$.scope') IS NOT NULL;
UPDATE mcp_servers SET config=json_remove(config,'$.scope') WHERE json_type(config,'$.scope') IS NOT NULL;

CREATE TRIGGER mcp_forget AFTER DELETE ON projects BEGIN
 DELETE FROM mcp_links WHERE project=OLD.id;
END;
-- Keep authorizations for cosmetic edits only. A new target must be authorized again.
CREATE TRIGGER mcp_edit AFTER UPDATE OF config ON mcp_servers
WHEN json_array(json_extract(OLD.config,'$.executable'),json_extract(OLD.config,'$.args'),
 coalesce(json_extract(OLD.config,'$.url'),''),coalesce(json_extract(OLD.config,'$.cwd'),0),
 coalesce(json_extract(OLD.config,'$.settings.values'),'{}'),
 coalesce(json_extract(OLD.config,'$.settings.credential'),''),
 coalesce(json_extract(OLD.config,'$.settings.variable'),''))
 IS NOT json_array(json_extract(NEW.config,'$.executable'),json_extract(NEW.config,'$.args'),
 coalesce(json_extract(NEW.config,'$.url'),''),coalesce(json_extract(NEW.config,'$.cwd'),0),
 coalesce(json_extract(NEW.config,'$.settings.values'),'{}'),
 coalesce(json_extract(NEW.config,'$.settings.credential'),''),
 coalesce(json_extract(NEW.config,'$.settings.variable'),''))
BEGIN
 DELETE FROM mcp_links WHERE server=OLD.id;
END;
PRAGMA user_version=8;
