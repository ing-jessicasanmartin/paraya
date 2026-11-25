# ParaYA — Stop con amigos

Aplicación inicial de Stop construida con Next.js, TypeScript y Tailwind CSS.

## Estado actual

Esta entrega es una **demo local en un solo navegador**. Permite configurar categorías y letras, jugar rondas, revisar respuestas y ver puntajes. Para simular participantes, usa el selector de jugador y agrega nombres desde la sala.

Todavía no hay salas en internet, enlaces de invitación funcionales, persistencia ni control de permisos en servidor. El PIN `DEMO` es ilustrativo. No uses esta versión para compartir datos privados ni para afirmar que las salas están protegidas. Los datos solo viven en el estado de la pestaña y se pierden al recargar.

## Requisitos

- Node.js 20.9 o posterior.
- npm.

## Iniciar en Windows

1. Abre PowerShell en esta carpeta.
2. Cuando se autorice la instalación de dependencias, ejecuta `npm install`.
3. Ejecuta `npm run dev`.
4. Abre <http://localhost:3000> en el navegador.
5. Para detener el servidor, vuelve a PowerShell y presiona `Ctrl+C`.

La demo no se puede probar en varios dispositivos como una misma partida hasta integrar y configurar un servicio de tiempo real.

## Servicios externos

No se ha creado ninguna cuenta ni se ha conectado ningún servicio externo. Antes de dar ese paso, se debe elegir un proveedor y definir qué datos se guardan y por cuánto tiempo.
