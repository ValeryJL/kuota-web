# Kuota Web

![Kuota Banner](./docs/social-preview.jpg)

[![Live App](https://img.shields.io/badge/Live-kuota.valkery.com.ar-10B981?style=flat-square)](https://kuota.valkery.com.ar)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)
[![CI/CD](https://github.com/ValeryJL/kuota-web/actions/workflows/ci-cd-web.yml/badge.svg)](https://github.com/ValeryJL/kuota-web/actions/workflows/ci-cd-web.yml)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ValeryJL/kuota-web)

Aplicación web de finanzas personales, control de cuotas, gastos fijos indexados por IPC/ICL, liquidación de sueldo (mensual, quincenal o semanal) y espacios compartidos.

🌐 **App en producción:** [https://kuota.valkery.com.ar](https://kuota.valkery.com.ar)

## Arquitectura del Ecosistema

```mermaid
flowchart LR
  Web["kuota-web (React + Vite)"] -->|HTTPS / TLS| CF["Cloudflare Workers"]
  Web -->|Auth + PostgREST + RLS| SB["kuota-supabase (PostgreSQL + Edge Functions)"]
  Android["kuota-android (Kotlin + Compose)"] -->|Auth + PostgREST + RLS| SB
  Web -.->|IPC / ICL / Monotributo| AR["APIs Públicas AR"]
```

| Repositorio | Rol | Enlace |
|---|---|---|
| **`kuota-web`** | Frontend React + TypeScript + Vite (Cloudflare Workers) | [ValeryJL/kuota-web](https://github.com/ValeryJL/kuota-web) |
| **`kuota-supabase`** | Esquema PostgreSQL, RLS, Edge Functions y migraciones | [ValeryJL/kuota-supabase](https://github.com/ValeryJL/kuota-supabase) |
| **`kuota-android`** | App nativa Android (Kotlin + Jetpack Compose) | [ValeryJL/kuota-android](https://github.com/ValeryJL/kuota-android) |

## Funcionalidades principales

- **Dashboard por olas de pago:** Disponible real proyectado considerando fechas de cobro, tarjetas, vencimientos y remanente del mes anterior.
- **Tarjetas y reglas de cierre:** Soporte para cierre por día fijo o regla ordinal (ej. anteúltimo jueves) con cálculo automático de vencimientos.
- **Gastos en cuotas y fijos indexados:** Seguimiento mensual con ajuste opcional por IPC/ICL (`api.argentinadatos.com`), overrides de tarjeta por mes y estado de pago.
- **Módulo de sueldo y horas:** Carga de horas diarias, feriados, adicionales fijos o porcentuales, Monotributo/IIBB, trabajos aparte y liquidación mensual a mes vencido (`payPeriod = monthly`), quincenal o semanal.
- **Espacios compartidos:** Invitaciones por email con roles (`editor` / `viewer`) y visibilidad de ingresos compartidos.
- **Privacidad y seguridad (IRAM-ISO/IEC 27001, 27002, 27701 y Ley 25.326):** MFA TOTP (`aal2`), CSP estricta, exportación JSON (portabilidad) y eliminación total de cuenta (derecho al olvido).

## Capturas de pantalla

| Dashboard (Olas de pago) | Liquidación de Sueldo y Horas | Pagos, Cuotas y Gastos Fijos |
|---|---|---|
| ![Dashboard](./docs/screenshots/dashboard.png) | ![Sueldo](./docs/screenshots/salary.png) | ![Pagos](./docs/screenshots/payments.png) |

## Desarrollo local

```bash
npm install
cp .env.example .env.local   # Configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev
```

### Scripts disponibles

```bash
npm run lint       # ESLint
npm run typecheck  # TypeScript (tsc --noEmit)
npm test           # Tests unitarios con Vitest
npx playwright install chromium  # Navegador para E2E (una vez)
npm run test:e2e   # Flujos críticos en modo demo con Playwright
npm run build      # Build de producción (dist/)
```

## Despliegue

Cada `push` a `main` ejecuta lint, typecheck, tests, auditoría de dependencias de producción y despliega automáticamente en Cloudflare Workers (`https://kuota.valkery.com.ar`) mediante [ci-cd-web.yml](.github/workflows/ci-cd-web.yml).

## Contribuir y Seguridad

- Leé [CONTRIBUTING.md](./CONTRIBUTING.md) para enviar Pull Requests.
- Reportá vulnerabilidades siguiendo [SECURITY.md](./SECURITY.md).
- Distribuido bajo licencia [MIT](./LICENSE).
