# ParaYA — Stop con amigos

Aplicación responsive para jugar Stop con amigos en salas compartidas, con PIN y sincronización en tiempo real mediante Supabase.

## Configuración de Supabase

1. El archivo local `.env.local` usa el Project URL y la publishable key de Supabase. Está excluido de Git; no añadas una `service_role` ni claves secretas al navegador.
2. En Supabase, activa **Anonymous Sign-Ins** en Authentication → Sign In / Providers.
3. Abre **SQL Editor**, pega el contenido de `supabase/schema.sql` y ejecútalo para crear las tablas, permisos RLS, funciones RPC y suscripciones Realtime. Para cambios posteriores de la base de datos, aplica los scripts de `supabase/migrations` en orden.
4. En PowerShell, desde la carpeta del proyecto, ejecuta `npm run dev` y abre <http://localhost:3001>.

El anfitrión crea una sala con su nombre. Sus amigos escriben sus nombres y el PIN para unirse desde sus navegadores. La configuración y los cambios de fase se comparten mediante Realtime; cada jugador solo puede guardar sus propias respuestas y la revisión queda habilitada al detener la ronda.

Para jugar desde otros dispositivos o redes, publica también la web en una dirección HTTPS pública y configura allí las mismas variables de entorno. `localhost` solo funciona en la computadora que ejecuta Next.js. En el plan gratuito, los proyectos de Supabase pueden pausarse tras una semana de inactividad.

## Requisitos locales

- Node.js 20.9 o posterior.
- npm.
