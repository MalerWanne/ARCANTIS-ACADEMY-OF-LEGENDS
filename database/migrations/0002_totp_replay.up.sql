-- Zuletzt akzeptierter TOTP-Zeitschritt (30 s) je Account: verhindert die Wiederverwendung eines Codes.
ALTER TABLE accounts ADD COLUMN totp_last_step BIGINT UNSIGNED NULL AFTER totp_secret_enc;
