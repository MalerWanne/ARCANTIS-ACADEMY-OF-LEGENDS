import { execFileSync } from 'node:child_process';

// Setzt die Ratenbegrenzung der lokalen Installation zurück, damit wiederholte Testläufe
// nicht am Registrierungslimit (5 pro Stunde und IP) scheitern. Nutzt den regulären,
// nur per Shell erreichbaren Betreiberbefehl – kein Web-Bypass.
export default function globalSetup(): void {
  execFileSync('php', ['backend/bin/arcantis', 'ratelimit:clear'], { stdio: 'inherit' });
}
