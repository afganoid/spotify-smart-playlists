# spotify-smart-playlists

Playlists inteligentes para Spotify, al estilo del viejo iTunes: eliges de una a diez listas origen ("Canciones que te gustan" o
cualquier playlist; un tema repetido entre ellas entra una sola vez), defines reglas (artista, género, país del artista, año/época, título, álbum, duración, fecha agregado, tus más escuchados, con grupos
“todas/cualquiera” anidados, orden y límite por temas, minutos u horas) —o ninguna, para combinar las listas
tal cual, incluidas otras inteligentes— y la app mantiene en tu cuenta una
playlist que se actualiza sola.

## Uso

```bash
npm install
npm run build
npm start          # http://127.0.0.1:3000
npm test
```

La app arranca en **modo demo**, sin cuenta de Spotify.

La interfaz está en inglés, salvo que el idioma principal del navegador sea español; en ☰ se puede elegir EN o ES a mano. Para sumar otro idioma: un archivo en `src/lib/locales` y una entrada en `src/lib/i18n.ts`. El panel de actividad se muestra u oculta desde el encabezado.

## Conectar Spotify

1. En https://developer.spotify.com/dashboard crea una app con "Web API". El dueño de la app necesita Spotify Premium.
2. Registra como Redirect URI `http://127.0.0.1:3000/callback` (local) o `https://TU-DOMINIO/callback`.
   Spotify no acepta `localhost`.
3. Si entra una cuenta distinta a la del dueño, agrégala en "User Management" (hasta 5).
4. En la app, "Conectar con Spotify" y pega el Client ID (o arranca el servidor con `SPOTIFY_CLIENT_ID=...`).
   Se usa OAuth con PKCE: no hace falta el Client Secret.

## Reglas en la nube (Supabase)

En GitHub Pages, cada cuenta de Spotify guarda sus reglas en una fila propia de Supabase, sin token de GitHub: se leen al
cargar y se guardan al crear, editar, importar o eliminar. Para activarlo, ejecutá una vez
[`supabase/schema.sql`](supabase/schema.sql) en el SQL Editor del proyecto. Sin la tabla o sin conexión, las reglas quedan
en el navegador. El modo demo no usa la nube.

No es un inicio de sesión: la clave publicable está en el sitio, así que quien conozca un ID de usuario de Spotify puede
leer y cambiar las reglas de esa cuenta. Para usar otro proyecto, definí `VITE_SUPABASE_URL` y
`VITE_SUPABASE_PUBLISHABLE_KEY` al compilar. La sincronización de GitHub Actions sigue leyendo `smart-playlists.json`.

## Límites

- Spotify se sincroniza en el servidor cada 60 s, incluso con el navegador cerrado. «Desconectar», en el menú ☰, detiene la sincronización.
- En GitHub Pages no hay servidor: la app sincroniza al abrirse, cada 5 minutos mientras sigue abierta y con
  **Sincronizar ahora**.
- El modo demo sigue guardando los datos en el navegador y se sincroniza cada 30 s mientras la app está abierta.
- La app abre en «Inicio» (ícono de casa, junto a ☰). El buscador de la barra izquierda filtra las playlists por nombre mientras
  escribís. Cada sección de la barra izquierda se ordena por nombre o por
  cantidad de temas con ⇅. El tacho que aparece al pasar por encima de una playlist la borra (pide confirmación): la saca
  de tu biblioteca de Spotify y elimina sus reglas. «Canciones que te gustan» no se puede borrar.
- Las playlists inteligentes son espejo de sus reglas: los cambios hechos a mano en Spotify se sobrescriben.
- También podés agregar reglas a una playlist tuya que ya existe («Agregar reglas» al abrirla, o «Destino» al crear).
  Con «Mantener los temas que ya tiene» nunca se quita ninguno. Con el orden de la lista origen solo se agregan al
  final los que cumplan las reglas; con otro orden se reordena toda la playlist (Spotify reinicia la fecha de agregado,
  y por fecha de agregado cuentan las de las listas origen), salvo que tenga archivos locales o episodios. El límite se
  aplica a las coincidencias, no al total de la lista.
- No se repiten canciones: el mismo título y artista principal cuenta una sola vez aunque venga de otro álbum o
  diga «Remastered», «Deluxe Edition», «Single Version», «Radio Edit», «Mono», etc. Las versiones en vivo, acústicas,
  demos o remixes se consideran distintas. En una lista que mantiene sus temas, los que ya estaban repetidos quedan.
- Una playlist inteligente puede ser lista origen de otra, mientras no se alimenten en círculo.
- El año es el de publicación del álbum (una remasterización puede tener un año posterior).
- La popularidad solo existe en el modo demo: Spotify no la entrega a apps personales.
- Spotify no informa géneros: se consultan en MusicBrainz (se le envían los artistas de la lista origen). La primera
  consulta de una biblioteca grande tarda cerca de un minuto y algunos artistas no tienen género. De cada artista se usan solo sus dos géneros más votados.
- Las tablas de temas se ordenan tocando el título de una columna (ascendente, descendente, orden original); en el
  teléfono, con el selector sobre la tabla. Solo cambia cómo se ven: no reordena la playlist en Spotify.
- Todas las tablas muestran «Género» y «País»: los del artista, según MusicBrainz.
- «País del artista» también sale de MusicBrainz, en las mismas consultas. Se puede escribir en castellano, en inglés o
  con el código de dos letras (`Argentina`, `United Kingdom`, `AR`). Con varios artistas alcanza con que uno coincida;
  si no figura el país, «no es» y «no contiene» dejan pasar el tema.
- «Tus más escuchados» usa los primeros 50 temas de cada período y pide el permiso `user-top-read`: una sesión
  anterior tiene que desconectar y volver a conectar.
- La portada (automática con las tapas, foto buscada en internet o imagen propia) se genera en el navegador al guardar
  y se sube a Spotify cuando la playlist ya existe, con la app abierta. Pide el permiso `ugc-image-upload`: una sesión
  anterior tiene que desconectar y volver a conectar. La miniatura queda guardada solo en ese navegador.
- La portada automática no se regenera cuando cambian los temas: vuelve a guardar la playlist para actualizarla.
- Buscar foto envía el texto buscado a Openverse e iTunes, y a Unsplash o Pexels si pegás tu clave
  (queda solo en el navegador). Revisa la licencia de cada imagen antes de compartirla; las tapas de iTunes tienen derechos.
- «Buscar en Google Imágenes» abre Google en otra pestaña. Cualquier imagen copiada («Copiar imagen») se puede pegar
  en el editor con Ctrl+V / Cmd+V para usarla de portada.
- Las imágenes subidas o pegadas llevan el nombre y el período de la lista, como las fotos buscadas. Se puede quitar
  con «Mostrar texto sobre la imagen».
- No se copian archivos locales ni episodios.

## Publicación

Ejecuta `npm run build` en el paso de compilación y `npm start` en un proceso que siga activo aunque no haya visitas.
Publica tanto `dist/` como `dist-server/` y conserva las dependencias de producción.

Usa una sola instancia del servidor y configura `DATA_DIR` en un volumen persistente y privado. Por defecto se usa
`~/.local/share/spotify-smart-playlists`. El archivo `state.json` contiene las reglas y las credenciales de Spotify:
no lo publiques ni lo guardes en Git. Puedes cambiar el intervalo con `SYNC_INTERVAL_MS` y consultar el estado del
programador en `/api/health`.

La columna y las reglas de **Reproducciones** cuentan las escuchas recientes observadas al sincronizar,
no el historial completo de Spotify. Si ya habías conectado tu cuenta, desconectala y volvé a conectarla
una vez para conceder `user-read-recently-played`. En GitHub Actions, reemplazá también el secreto
`SPOTIFY_REFRESH_TOKEN` con el token nuevo.

### GitHub Pages + GitHub Actions

El sitio de este repositorio se publicará en **https://afganoid.github.io/spotify-smart-playlists/**.
No necesita un servidor: la sesión y las reglas de la app se guardan en el navegador, y GitHub Actions puede
sincronizar una copia de las reglas cada 30 minutos aunque la app esté cerrada.

1. En [Settings → General](https://github.com/afganoid/spotify-smart-playlists/settings#danger-zone), si usás
   GitHub Free, el repositorio debe ser público para usar Pages. Antes de cambiar la visibilidad, revisá el
   contenido y el historial: el código y los archivos del repositorio serán públicos. En
   [Settings → Pages](https://github.com/afganoid/spotify-smart-playlists/settings/pages), seleccioná **GitHub Actions**
   como fuente. Ejecutá [Deploy GitHub Pages](https://github.com/afganoid/spotify-smart-playlists/actions/workflows/deploy-pages.yml)
   sobre `main` si el despliegue del merge no se ejecutó.
2. En tu [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), guardá exactamente
   `https://afganoid.github.io/spotify-smart-playlists/callback` en **Redirect URIs**. Abrí el sitio, elegí
   **Conectar con Spotify** e ingresá el Client ID de esa misma app. Si el repositorio tiene el secreto
   `SPOTIFY_CLIENT_ID` al publicar, el sitio lo incluye y conecta con un clic (**Usar otro Client ID** permite usar
   otra app). El Client ID queda visible en el sitio publicado; no es una contraseña.
3. Guardá y sincronizá tus reglas en el sitio para que se creen los destinos. En el menú **☰** de la barra superior, en **Avanzado**,
   usá **Exportar reglas** y reemplazá `smart-playlists.json` en `main` con el archivo descargado. Volvé a exportar
   y actualizar el archivo si cambiás, borrás o volvés a crear una lista. Si el repositorio es público, el JSON también
   lo es: incluye nombres, IDs de origen y destino y reglas, pero nunca credenciales.

   El sitio incluye ese archivo al publicarse: un navegador nuevo carga solo las reglas cuya playlist es propiedad de
   la cuenta conectada. Cada cuenta de Spotify guarda sus reglas por separado en el navegador.
   Las que ya están guardadas en un navegador no se pisan, y las borradas no vuelven. Para pasar cambios de un
   navegador a otro, usá **Importar reglas** en **☰ → Avanzado**: ahí gana el archivo. Borrar una lista no se propaga.

   Para no exportar a mano, usá **Guardar reglas en GitHub** (**☰ → Avanzado**) con un
   [token fine-grained](https://github.com/settings/personal-access-tokens/new) limitado a este repositorio y con
   «Contents: Read and write». El token queda solo en ese navegador. Desde entonces crear, editar, importar y borrar
   reglas hace un commit de `smart-playlists.json` en `main`, y la app lee el archivo de GitHub al cargar y en cada
   sincronización, así que los cambios (incluidos los borrados) llegan a los otros navegadores que tengan un token.
   Las listas nuevas se guardan cuando ya tienen su playlist en Spotify.
4. En [Settings → Secrets and variables → Actions](https://github.com/afganoid/spotify-smart-playlists/settings/secrets/actions),
   creá dos **repository secrets**: `SPOTIFY_CLIENT_ID` con tu Client ID y `SPOTIFY_REFRESH_TOKEN` con lo que copia
   **Copiar token de renovación** (en **☰ → Avanzado**; **Copiar Client ID** copia el otro valor). No pegues el token en el JSON, el historial ni en un comentario.
5. Verificá que [GitHub Actions](https://github.com/afganoid/spotify-smart-playlists/settings/actions) esté habilitado y
   ejecutá [Sync Spotify playlists](https://github.com/afganoid/spotify-smart-playlists/actions/workflows/sync-playlists.yml)
   con **Run workflow** sobre `main`. Los próximos intentos se programan a los minutos 0 y 30 de cada hora (UTC);
   GitHub puede retrasarlos. Si Spotify rechaza el token, reconectá la cuenta y reemplazá el secreto con el nuevo.
   Para detener la sincronización al desconectar del navegador, deshabilitá también el workflow o eliminá el secreto.

Para probar el artefacto localmente, ejecutá `npm run build:pages`. `npm run sync:ci` ejecuta la sincronización
con las mismas variables de entorno; `SMART_PLAYLISTS_FILE` permite usar otro archivo de reglas.
Las reproducciones se acumulan por separado en el navegador y en `play-counts.json` en GitHub Actions.
El workflow guarda ese archivo en Git; no contiene credenciales, pero incluye el ID de la cuenta,
URIs de temas y horarios de escucha que serán visibles si el repositorio es público. Para ejecuciones locales, `PLAY_COUNTS_FILE`
permite cambiar la ruta del archivo.
