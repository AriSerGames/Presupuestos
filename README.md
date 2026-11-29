# App de presupuestos reutilizable

App web para que el **dueño de un negocio** arme presupuestos en su celular o PC
y, al terminar, presione **Compartir**. Se genera una **imagen ordenada del
presupuesto** (con su logo, colores y datos) para enviarla al cliente por WhatsApp,
correo, etc. También se puede descargar, imprimir o guardar como PDF.

Se instala en el celular como una app (sin Play Store) y funciona sin internet.

## Dos formas de usarla

| | **Con nube (recomendada)** — carpeta `app/` | **Por archivos** — carpetas `clientes/` |
|---|---|---|
| Acceso | Login con correo y contraseña | Enlace abierto (sin login) |
| Productos y precios | En Firebase; el dueño los cambia y se sincronizan entre sus equipos | En archivos JSON de GitHub; los cambias tú |
| Precios de costo | Privados (solo el dueño y tú) | Visibles para quien tenga el enlace |
| Negocio nuevo | Lo creas desde la app en 1 minuto | Copias una carpeta y editas archivos |
| Requiere | Configurar Firebase una vez (gratis): **ver [CONFIGURAR-NUBE.md](CONFIGURAR-NUBE.md)** | Nada |

Las dos usan el mismo motor (`nucleo/`), así que cualquier mejora llega a ambas.

```
app/                         → app con nube: UNA app para todos los negocios
  nube.json                  → conexión con tu proyecto Firebase (completar)
firestore.rules              → reglas de seguridad para pegar en Firebase
CONFIGURAR-NUBE.md           → paso a paso de Firebase
nucleo/                      → motor compartido (app.js, nube.js, styles.css, íconos, sw-nucleo.js)
clientes/                    → modo por archivos
  plantilla/                 → punto de partida para un negocio nuevo
  solarmaule-demo/           → demo (negocio ficticio)
index.html                   → redirige a la demo
```

## Modo con nube: cómo se usa

- **Tú (administrador):** entras a `.../app/` con tu correo. En **👥 Negocios**
  creas cada negocio con el correo del dueño y una contraseña inicial. La app te da
  el texto con los datos de acceso para enviárselo. Puedes abrir cualquier negocio
  para configurarlo o darle soporte.
- **El dueño:** entra con su correo, instala la app y la usa. Si agrega un producto
  o cambia un precio en **⚙ Configurar**, se guarda al instante y aparece en sus
  otros equipos. Sin internet también puede trabajar; se sincroniza después.
- La numeración de presupuestos (0001, 0002…) se comparte entre los equipos del dueño.
- El presupuesto en curso (cliente, cantidades) se guarda en cada equipo.

## Uso diario del dueño (ambos modos)

1. Abre su enlace (`.../app/` en modo nube, o `.../clientes/<negocio>/`) y lo instala:
   - **Android (Chrome):** menú ⋮ → *Instalar app* o *Agregar a pantalla principal*.
   - **iPhone (Safari):** botón Compartir → *Agregar a inicio*.
2. Escribe (opcional) el cliente, la referencia u obra y las observaciones.
3. Elige cantidades con + / − y ajusta la mano de obra y el margen si quiere.
   En el resumen ve su costo, **su margen** y el total; eso es solo para él.
4. Presiona **Compartir presupuesto** y luego:
   - **Compartir imagen** (celular): abre WhatsApp, correo, etc.
   - **Descargar imagen**, o **Imprimir / PDF**.
   - **Copiar como texto**: alternativa en texto plano.
5. **+ Nuevo presupuesto** limpia todo y avanza al siguiente número (0001, 0002…).

El presupuesto en curso queda guardado en el dispositivo, así que se puede cerrar la
app y seguir después.

### ¿Qué ve el cliente final?

Solo la imagen: logo y nombre del negocio, N° y fecha, cliente, validez, una tabla
con cantidad, precio unitario y total, subtotal, mano de obra, neto, IVA, **TOTAL**,
observaciones, nota y contacto.

Por defecto **no ve el costo ni el margen**: el margen va incluido en el precio de
cada producto. Si se marca *Mostrar el margen al cliente* en la configuración,
aparece como una línea aparte.

## Modo por archivos: crear un negocio nuevo (≈10 minutos)

1. Copia `clientes/plantilla` con un nombre difícil de adivinar, por ejemplo
   `clientes/electro-talca-k7m2` (minúsculas, sin espacios ni tildes).
2. En `manifest.webmanifest`, cambia `name` y `short_name` (es el nombre bajo el ícono).
3. Súbela a GitHub y ábrela. En **⚙ Configurar** completa los datos del negocio y el
   catálogo, y presiona **Guardar** para ver cómo queda.
4. Presiona **Descargar negocio.json** y **Descargar JSON** del catálogo, reemplaza los
   archivos en `data/` y súbelos a GitHub. La app muestra los pasos exactos.
5. Envía el enlace al dueño y explícale cómo instalarla.

Si el dueño cambia precios en su propio celular, el cambio queda guardado ahí. Para
que no se pierda y llegue a sus otros dispositivos, hay que descargar el JSON y
subirlo, igual que en el paso 4.

## Privacidad en el modo por archivos

- La app no aparece en Google (`noindex`) y el cliente final solo recibe una imagen,
  nunca el enlace.
- Los presupuestos y los datos de clientes se guardan **solo en el dispositivo** del dueño.
- Pero GitHub Pages es público: quien tenga el enlace exacto puede abrir la app y
  ver los **precios de costo** de `catalogo.json`. Por eso conviene un nombre de
  carpeta difícil de adivinar.
- Para un acceso con contraseña de verdad, hay que publicar en un servicio con
  control de acceso (por ejemplo Cloudflare Pages + Cloudflare Access, que tiene
  plan gratuito). La app funciona igual ahí, sin cambios.

## `data/negocio.json`

```json
{
  "nombre": "Electro Talca",
  "subtitulo": "Instalaciones eléctricas",
  "logo": "⚡",
  "colorPrincipal": "#7a2e8f",
  "colorAcento": "#e08a00",
  "whatsapp": "56912345678",
  "email": "contacto@ejemplo.cl",
  "telefono": "71 222 3333",
  "direccion": "Talca",
  "etiquetaManoDeObra": "Mano de obra / instalación",
  "avisoDemo": "",
  "notaCotizacion": "Sujeto a visita técnica.",
  "validezDias": 15,
  "iva": 0.19,
  "mostrarMargenAlCliente": false
}
```

| Campo | Qué hace |
|---|---|
| `logo` | Un emoji, o un archivo de imagen dentro de la carpeta del negocio (ej. `logo.png`) |
| `colorPrincipal`, `colorAcento` | Colores `#rrggbb` de la app y del presupuesto |
| `whatsapp`, `email`, `telefono`, `direccion` | Contacto que aparece al pie del presupuesto |
| `notaCotizacion` | Texto al pie del presupuesto |
| `validezDias` | Muestra "Válido hasta" (fecha + días). `0` = no se muestra |
| `avisoDemo` | Aviso destacado (vacío = no se muestra) |
| `mostrarMargenAlCliente` | `false`: margen incluido en los precios. `true`: margen como línea aparte |

## `data/catalogo.json`

```json
{
  "manoDeObraPorDefecto": 350000,
  "margenPorDefecto": 20,
  "items": [
    { "id": "panel-550", "nombre": "Panel solar 550W", "precio": 120000, "unidad": "unidad", "icono": "☀️" }
  ]
}
```

- `precio`: **precio de costo**, entero en CLP, sin puntos ni `$`.
- `unidad`: si no es "unidad" (por ejemplo "por metro"), aparece bajo la cantidad en el presupuesto.
- `id`: identificador único. No lo cambies después de publicar.

## Versiones (kits o variantes)

`data/versiones.json` lista las versiones. Si hay más de una, el dueño las elige
arriba a la derecha. La primera es la que se abre por defecto.

```json
{
  "versiones": [
    { "id": "base", "nombre": "Catálogo base", "archivo": "catalogo.json" },
    { "id": "residencial-basico", "nombre": "Kit residencial básico", "archivo": "versiones/residencial-basico.json" }
  ]
}
```

Una subversión solo indica lo que cambia respecto de otra:

```json
{
  "hereda": "base",
  "quitar": ["bateria-5kwh"],
  "cambiar": { "panel-450": { "precio": 99000 } },
  "agregar": [{ "id": "controlador-mppt", "nombre": "Controlador MPPT 60A", "precio": 140000 }],
  "manoDeObraPorDefecto": 280000,
  "margenPorDefecto": 25,
  "cantidadesIniciales": { "panel-450": 6, "estructura": 6 }
}
```

## Cálculo

- Margen oculto (por defecto): precio al cliente = costo × (1 + margen %), redondeado al peso.
  Subtotal = Σ cantidad × precio al cliente.
- Margen visible: subtotal = Σ cantidad × costo, y margen = subtotal × margen %.
- Neto = subtotal (+ margen si es visible) + mano de obra
- IVA = neto × 19%
- Total = neto + IVA

Las cantidades son enteros ≥ 0 (tope 9.999) y el margen va de 0% a 100%.

## Publicar y probar

- **GitHub Pages:** Settings → Pages → Deploy from a branch → `main` / `(root)`.
  El archivo `.nojekyll` debe quedar en la raíz.
- **En local:** `python3 -m http.server 8000` y abrir `http://localhost:8000`.
  Abrir los archivos con doble clic no funciona.
- El botón **Compartir imagen** solo aparece en navegadores que permiten compartir
  archivos (Android, iPhone y la mayoría de los PC con Chrome, Edge o Safari).
  Si no está, se usa **Descargar imagen**.
