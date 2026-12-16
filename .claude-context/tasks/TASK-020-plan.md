# TASK-020: Klientské karty — PLÁN (aktualizovaný 2026-09-28)

## Stav: IMPLEMENTACE 90% HOTOVÁ

Klientské karty jsou **z velké části implementované**. Viz detailní analýza v `TASK-020-client-cards-plan-v2.md`.

### Co JE hotové:
- Multi-kanálové kontakty (`client_contacts` tabulka s šifrováním)
- Profesionální admin UI (seznam + detailní karta)
- Deduplikace (detekce duplicit + merge dialog)
- Řazení/filtrování (jméno, návštěvy, útrata, trust level, datum)
- Deep-link propojení WA->TG
- Trust level management + ban/unban
- Oblíbené dívky + booking historie
- Audit log při dešifrování PII

### Co ZBÝVÁ (4 fáze):

**FÁZE A (PRIORITNÍ):** Hledání přes telefon (HMAC) a TG username v klientském seznamu
- Soubor: `lib/client-queries.ts` — rozšířit `getClientList()` search
- Import `hmacSearch` z crypto.ts, detekce telefonního formátu, subquery přes `client_contacts.value_hmac`

**FÁZE B:** Automatický sync TG kontaktu při registraci nového klienta
- Soubor: `lib/telegram-ai/tool-handlers.ts` — přidat INSERT do `client_contacts` v `registerNewClient()`

**FÁZE C:** Aktualizace TG username při každé interakci
- Soubor: `lib/telegram-ai/context.ts` — update `telegram_users.telegram_name` + `client_contacts.telegram_username`

**FÁZE D:** UX vylepšení search placeholder
- Soubor: `app/booking/clients/page.tsx` — placeholder "Jmeno, kod, telefon nebo @telegram"

### Detailní plán implementace: viz `TASK-020-client-cards-plan-v2.md`

Plán obsahuje přesné code snippety, řádky kódu k úpravě, a analýzu rizik.
