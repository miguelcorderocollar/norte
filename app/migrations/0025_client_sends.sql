-- Notes and comments sent from a phone carry a request id, so a send that is repeated (a lost reply, a replay after a reload) is filed once.
CREATE TABLE client_sends (
  person TEXT NOT NULL,
  client_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  result TEXT,
  PRIMARY KEY (person, client_id)
);
