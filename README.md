# ParaYA! — Juego Stop

**ParaYA!** es una versión en línea del clásico juego Stop, también conocido como Basta. Reúne a tus amigos en una sala privada, elijan categorías y compitan por escribir respuestas ingeniosas antes de que termine el tiempo o alguien diga **STOP**.

## Juega en línea

La aplicación está publicada en Vercel y se puede abrir desde computadoras, tabletas y teléfonos:

**[juego-paraya.vercel.app](https://juego-paraya.vercel.app)**

No necesitas instalar nada. Una persona crea una sala y comparte el PIN o el enlace de invitación; los demás ingresan su nombre y se unen desde sus dispositivos. Cada sala admite hasta 20 participantes.

## Cómo funciona una partida

1. El anfitrión crea la sala y configura las rondas, las categorías, las letras y el modo de juego.
2. Los participantes se unen con el PIN o el enlace compartido. También pueden incorporarse mientras la partida está en curso; empiezan con cero puntos en las rondas anteriores.
3. Antes de cada ronda aparece una cuenta regresiva y luego se sortea una letra para todos.
4. Cada participante completa las categorías con palabras que empiezan con esa letra. En el modo con tiempo hay un cronómetro.
5. Al decir **STOP**, se bloquean las respuestas y el grupo las revisa. El anfitrión puede editar una respuesta y el equipo decide si se aprueba, se marca como duplicada o se veta.
6. Se muestran los puntos de la ronda y el acumulado. Al terminar todas las rondas aparece el podio final.

La puntuación premia las respuestas válidas: 200 puntos si nadie más respondió esa categoría, 100 si la respuesta válida es distinta a la de los demás y 50 si la respuesta duplicada se aprueba.

## Funciones principales

- Salas privadas con PIN, enlace y código QR para invitar.
- Sincronización de jugadores, rondas y resultados en tiempo real.
- De 2 a 20 jugadores por sala, con opción de entrar a una partida iniciada.
- Categorías sugeridas y personalizadas, selección de letras y cronómetro configurable.
- Revisión colaborativa de respuestas y edición por parte del anfitrión.
- Resultados por ronda, puntuación acumulada y podio animado.
- Interfaz adaptable a pantallas grandes y móviles, con el personaje de ParaYA.

## Cómo está construido

- **Next.js, React y TypeScript** implementan la aplicación web y sus pantallas.
- **Vercel** aloja la aplicación y publica las actualizaciones del repositorio.
- **Supabase** proporciona PostgreSQL, autenticación anónima, funciones de servidor y sincronización Realtime.
- **Row Level Security (RLS)** limita las operaciones de cada participante a los permisos definidos para su sala.
- **qrcode.react** genera los códigos QR de invitación.
- Los estilos, el diseño adaptable y las animaciones están hechos con CSS.

## Cambios de base de datos

El esquema inicial se encuentra en `supabase/schema.sql`. Los cambios posteriores están en `supabase/migrations/` y deben aplicarse en Supabase SQL Editor, siguiendo el orden de fecha. Esto mantiene la base de datos alineada con las funciones disponibles en la aplicación.

## Estructura del repositorio

- `app/page.tsx`: flujo de salas, pantallas y lógica de la partida.
- `app/globals.css`: estilos, adaptación a móviles y animaciones.
- `lib/supabase.ts`: conexión con Supabase.
- `public/`: logo e ilustraciones de ParaYA.
- `supabase/schema.sql`: esquema inicial, políticas de acceso y funciones.
- `supabase/migrations/`: actualizaciones incrementales de la base de datos.
