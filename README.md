# ParaYA! — Juego Stop

ParaYA! es una aplicación web para jugar Stop (también conocido como Basta) con amigos desde distintos dispositivos. Cada grupo juega en su propia sala privada: una persona la crea y comparte un PIN o un enlace, y los demás se unen desde el navegador. La partida y sus cambios se sincronizan en tiempo real.

El proyecto busca conservar la dinámica familiar del juego y hacer más entretenidos sus momentos clave con una presentación visual propia, animaciones y el personaje de ParaYA.

## Cómo se juega

1. El anfitrión crea una sala, define su nombre y configura la partida.
2. Los demás jugadores ingresan su nombre y el PIN de seis caracteres, o abren un enlace de invitación. Una sala admite hasta 20 jugadores.
3. El anfitrión elige cuántas rondas jugar, las categorías, las letras disponibles y el modo manual o con cronómetro.
4. Se sortea una letra. Cada jugador escribe una respuesta por categoría que empiece con esa letra.
5. Al presionar **STOP**, las respuestas se bloquean. El anfitrión y los jugadores pasan a la revisión para aprobar o rechazar las respuestas.
6. La app muestra los puntos de la ronda y el acumulado. Al completar todas las rondas, presenta automáticamente el podio final.

Las respuestas aprobadas suman puntos según su coincidencia con las de los demás: 200 si es la única respuesta válida en esa categoría, 100 si es una respuesta válida compartida de forma única entre varios y 50 si fue duplicada y aprobada.

Las salas pueden aceptar jugadores mientras la partida sigue en curso. Quienes se incorporan después empiezan con cero puntos en las rondas anteriores. Al finalizar la partida, el podio cierra la sala para nuevos ingresos. El anfitrión también puede cancelar la sala antes de iniciar; los invitados reciben un aviso y vuelven al inicio.

## Qué incluye la aplicación

- Creación de salas y acceso mediante PIN, con nombres de jugador.
- Sincronización en vivo de la sala, sus participantes y las fases de juego.
- Configuración de rondas, categorías personalizadas, letras disponibles y cronómetro.
- Sorteo animado de letras, bloqueo de respuestas al presionar STOP y revisión conjunta.
- Resultados por ronda, puntajes acumulados y podio automático con animación.
- Invitaciones mediante enlace, código QR y herramientas para compartir.
- Diseño adaptable a escritorio y móvil, con mensajes emergentes que incluyen al personaje de la marca.

## Tecnologías

- **Next.js 16**, **React 19** y **TypeScript** para la aplicación web.
- **Supabase** para autenticación anónima, PostgreSQL, funciones RPC y sincronización en tiempo real.
- **Row Level Security (RLS)** para limitar el acceso a los datos de cada sala y las respuestas de sus jugadores.
- **qrcode.react** para generar códigos QR de invitación.
- **CSS** propio para el diseño adaptable, las animaciones y los estados visuales del juego.

## Ejecutar en desarrollo

Requisitos: Node.js 20.9 o posterior y npm.

1. Instala las dependencias desde la carpeta del proyecto:

   ```powershell
   npm install
   ```

2. Crea un archivo `.env.local` en la raíz con las variables de entorno de tu proyecto Supabase:

   ```text
   NEXT_PUBLIC_SUPABASE_URL=<URL de tu proyecto>
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>
   ```

   No compartas ni subas `.env.local` a Git. La aplicación solo necesita la URL y la clave publicable en el navegador; no coloques claves secretas o `service_role` en estas variables.

3. En Supabase, habilita **Anonymous Sign-Ins** en **Authentication → Sign In / Providers**.
4. Ejecuta el contenido de `supabase/schema.sql` desde **SQL Editor** para crear las tablas, políticas, funciones y configuración Realtime.
5. Si la base ya existe, aplica los scripts de `supabase/migrations` en orden de fecha.
6. Inicia Next.js y abre [http://localhost:3001](http://localhost:3001):

   ```powershell
   npm run dev
   ```

`localhost` solo es accesible desde la computadora donde corre el servidor. Para invitar a personas desde otras redes, la aplicación debe publicarse en una dirección HTTPS y configurarse con las variables de entorno del proyecto Supabase.

## Estructura del proyecto

- `app/page.tsx`: pantallas, estado y flujo de la partida.
- `app/globals.css`: estilos, diseño adaptable y animaciones.
- `lib/supabase.ts`: creación del cliente Supabase desde variables de entorno.
- `public/`: logo y personaje usados por la aplicación.
- `supabase/schema.sql`: esquema inicial, políticas de acceso y funciones de sala.
- `supabase/migrations/`: cambios incrementales para permitir ingresos durante partidas y cancelar salas.
