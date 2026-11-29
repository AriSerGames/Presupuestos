# Conectar la app a la nube (Firebase) — paso a paso

Se hace **una sola vez** y sirve para todos los negocios. Toma unos 15 minutos.
Firebase es de Google y su plan gratis (Spark) alcanza de sobra para esto: no pide
tarjeta de crédito.

Cuando termines tendrás:

- `https://<usuario>.github.io/<repo>/app/`: **una sola app** para todos los negocios.
- Cada dueño entra con su correo y contraseña y ve **solo su negocio**.
- Tú entras como **administrador**: creas negocios y dueños, y puedes abrir cualquiera.
- Productos, precios y datos del negocio se guardan en la nube, se sincronizan entre
  equipos y la app funciona sin internet (sincroniza al volver la conexión).

> Los menús de Firebase cambian de nombre de vez en cuando. Si algo no calza
> exactamente, busca la opción equivalente.

---

## 1. Crear el proyecto

1. Entra a **https://console.firebase.google.com** con tu cuenta de Google.
2. **Crear un proyecto** → nombre, por ejemplo `presupuestos` → puedes desactivar
   Google Analytics → **Crear proyecto**.

## 2. Activar el ingreso con correo y contraseña

1. En el menú izquierdo: **Compilación → Authentication → Comenzar**.
2. Pestaña **Método de acceso** → **Correo electrónico/contraseña** → activa el
   primer interruptor → **Guardar**.
3. Pestaña **Usuarios** → **Agregar usuario** → escribe **tu correo** y una
   contraseña. Esta es tu cuenta de **administrador**.
   ⚠️ Hazlo antes de publicar la app.
4. Pestaña **Configuración → Dominios autorizados** → **Agregar dominio** →
   `<usuario>.github.io` (sin `https://` ni carpetas). `localhost` ya viene incluido.

## 3. Crear la base de datos

1. Menú izquierdo: **Compilación → Firestore Database → Crear base de datos**.
2. Ubicación: **southamerica-east1 (São Paulo)**, la más cercana a Chile.
   No se puede cambiar después.
3. Elige **modo de producción** → **Crear**.
4. Pestaña **Reglas**: borra lo que aparece y pega el contenido completo del archivo
   `firestore.rules` de este proyecto.
5. En la línea `request.auth.token.email in ['TU_CORREO_DE_ADMIN@gmail.com']`,
   reemplaza el correo por **tu correo de administrador** (el del paso 2.3).
   Si quieres más de un administrador: `['tu@gmail.com', 'otro@gmail.com']`.
6. **Publicar**.

Las reglas son las que protegen los datos: cada dueño solo puede ver y cambiar su
propio negocio, y solo un administrador puede crear negocios.

## 4. Conectar la app con tu proyecto

1. Arriba a la izquierda: **⚙ (Configuración del proyecto)**.
2. Abajo, en **Tus apps**, toca el ícono **Web `</>`** → apodo `presupuestos` →
   **no** marques Firebase Hosting → **Registrar app**.
3. Aparece un bloque `const firebaseConfig = { ... }`. Copia esos valores en
   `app/nube.json`:

```json
{
  "firebase": {
    "apiKey": "AIzaSy...",
    "authDomain": "presupuestos-xxxx.firebaseapp.com",
    "projectId": "presupuestos-xxxx",
    "appId": "1:1234567890:web:abcdef"
  },
  "admins": ["tu-correo@gmail.com"]
}
```

- Solo hacen falta esos cuatro valores. Los demás (`storageBucket`, etc.) se pueden
  agregar o no; da lo mismo.
- En `admins` va el **mismo correo** que pusiste en las reglas. Esto solo muestra u
  oculta el panel de administración; la protección real está en las reglas.
- ¿Está bien que `apiKey` quede público en GitHub? **Sí.** En Firebase esa clave no
  es secreta: identifica el proyecto. La seguridad está en el login y en las reglas.

## 5. Probar

**En tu computador** (antes de publicar):

```bash
python3 -m http.server 8000
# abrir http://localhost:8000/app/
```

**Publicado:** sube los cambios a GitHub y abre `https://<usuario>.github.io/<repo>/app/`.

1. Entra con tu correo de administrador. Se abre el panel **👥 Negocios**.
2. En **Crear negocio nuevo**, escribe el nombre del negocio, el correo del dueño
   y una contraseña inicial (viene una sugerida). Presiona **Crear negocio**.
3. **Copiar datos de acceso**: es el texto para mandarle al dueño por WhatsApp.
4. **Abrir y configurar este negocio**: completa logo, colores, contacto y catálogo
   en ⚙ Configurar. El dueño también puede hacerlo desde su celular.
5. Para probar como dueño, abre la app en otro navegador o en una ventana de
   incógnito e ingresa con los datos del dueño. Agrega un producto y mira cómo
   aparece solo en la otra ventana.

## Preguntas frecuentes

**¿El dueño puede cambiar su contraseña?**
Sí. En la pantalla de ingreso: *¿Olvidaste tu contraseña?* Le llega un correo de
Firebase con un enlace para crear una nueva. Si no lo ve, que revise spam.

**Un dueño olvidó su contraseña y no recibe el correo.**
En Firebase → Authentication → Usuarios → los tres puntos del usuario →
*Restablecer contraseña*. También puedes borrar el usuario y crear el negocio de nuevo.

**¿Cómo desactivo a un dueño que dejó de pagar?**
En la app, **👥 Negocios → Pausar**. El dueño ve "Tu cuenta está pausada" y no puede
usar la app, pero sus datos quedan guardados. Con **Reactivar** vuelve todo como estaba.
La pausa la aplican las reglas de seguridad, así que no se puede saltar.

**¿Cómo borro un negocio?**
En la app, **👥 Negocios → Eliminar**. Para evitar accidentes hay que escribir el nombre
del negocio. Se borran sus productos y datos para siempre. La cuenta de acceso del dueño
sigue existiendo (sin negocio); si quieres, bórrala en Firebase → Authentication → Usuarios.

**¿Alguien que no conozco puede crearse una cuenta?**
Técnicamente sí, porque la app necesita poder crear cuentas para los dueños. Pero
esa cuenta **no ve nada**: las reglas no le dan acceso a ningún negocio. Puedes
revisar y borrar cuentas en Authentication → Usuarios.

**¿Cuánto cuesta?**
Nada mientras te mantengas en el plan gratis. Sus límites diarios (unas 50.000
lecturas y 20.000 escrituras) dan para decenas de negocios usando la app todos los días.

**¿Qué pasa con los negocios que ya tenía en `clientes/`?**
Siguen funcionando igual, sin login. Para pasar uno a la nube: crea el negocio en
el panel, ábrelo, y en ⚙ Configurar → Catálogo usa **Importar catálogo (JSON)** con
su `catalogo.json`. Luego copia los datos del negocio a mano y guarda.
