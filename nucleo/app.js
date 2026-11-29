/* Motor de la app de presupuestos — compartido por todos los negocios (carpetas en clientes/).
 *
 * Uso: el DUEÑO arma el presupuesto en su celular o PC y presiona "Compartir".
 * Se genera una imagen ordenada (PNG) para enviar a su cliente por WhatsApp, correo, etc.
 *
 * Cada negocio tiene su carpeta con:
 *   index.html, manifest.webmanifest, sw.js → app instalable (igual en todos, salvo el nombre del manifest).
 *   data/negocio.json       → nombre, logo, colores, contacto, textos y opciones.
 *   data/catalogo.json      → catálogo base (productos y precios de costo).
 *
 * MODO NUBE (app/index.html con data-nube="nube.json"):
 *   Login con correo y contraseña (Firebase). Datos del negocio y catálogo en Firestore,
 *   sincronizados entre equipos y disponibles sin conexión. Ver CONFIGURAR-NUBE.md.
 *
 * URL: ?config=1 abre la configuración.
 */
(() => {
  'use strict';

  // ---------- Configuración de la página ----------
  const SCRIPT = document.currentScript;
  const CARPETA = new URL((SCRIPT && SCRIPT.dataset.datos) || 'data/', location.href);
  const rutaDatos = (archivo) => new URL(archivo, CARPETA).toString();

  // Todas las páginas de usuario.github.io comparten localStorage:
  // se separa por carpeta del negocio para que no se mezclen.
  // En modo nube el prefijo cambia según el negocio abierto.
  const NUBE_CONFIG = SCRIPT && SCRIPT.dataset.nube ? new URL(SCRIPT.dataset.nube, location.href) : null;
  const modoNube = !!NUBE_CONFIG;
  let PREFIJO = 'cotizador:' + CARPETA.pathname;
  const K_COTIZ = (id) => `${PREFIJO}:cotizacion:${id}`;
  const K_LOCALES = () => `${PREFIJO}:versiones-locales`;   // { id: { nombre, catalogo } }
  const K_BORRADORES = () => `${PREFIJO}:borradores`;       // { id: catalogo }
  const K_NEGOCIO = () => `${PREFIJO}:negocio-borrador`;    // negocio editado sin publicar
  const K_NUMERO = () => `${PREFIJO}:siguiente-numero`;     // correlativo de presupuestos
  const K_ULTIMO_NEGOCIO = 'cotizador:nube:ultimo-negocio';
  const MAX_CANTIDAD = 9999;
  // Unidades de venta que el dueño puede elegir para cada producto.
  const UNIDADES = ['unidad', 'metro', 'caja'];
  /** Convierte unidades antiguas ("por metro", "por panel") al formato de la lista. */
  function normalizarUnidad(u) {
    const t = String(u || '').trim().toLowerCase().replace(/^por\s+/, '');
    if (!t) return 'unidad';
    if (t === 'm' || t === 'mt' || t === 'mts' || t === 'metros') return 'metro';
    if (t === 'm2' || t === 'm²') return 'metro²';
    if (t === 'm3' || t === 'm³') return 'metro³';
    if (t === 'kg' || t === 'kilos') return 'kilo';
    if (t === 'panel' || t === 'unidades' || t === 'un' || t === 'u') return 'unidad';
    return t;
  }

  const params = new URLSearchParams(location.search);
  const abrirConfigAlInicio = params.get('config') === '1' || params.get('dueno') === '1';

  // ---------- Formatos ----------
  const fmtMiles = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });
  const clp = (n) => '$' + fmtMiles.format(Math.round(n || 0));
  const fmtPct = (n) => String(n).replace('.', ',');
  const fmtNumero = (n) => String(n).padStart(4, '0');
  const fmtFecha = (d) => d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const pctIva = () => fmtPct(Math.round(negocio.iva * 10000) / 100);

  // ---------- Estado ----------
  let negocio = null;
  let negocioBorrador = false;
  let versiones = [];
  let versionActual = null;
  let tieneBorrador = false;
  let catalogo = null;
  const estado = {
    cantidades: {}, manoObra: 0, margen: 0,
    numero: 1, cliente: '', referencia: '', observaciones: ''
  };
  // Modo nube
  let nube = null;              // API de nucleo/nube.js
  let nubeCfg = null;
  let usuario = null;
  let esAdmin = false;
  let negocioId = null;
  let docNegocio = null;
  let cancelarEscucha = null;
  let negociosDisponibles = [];

  const $ = (id) => document.getElementById(id);
  const entradaActual = () => versiones.find((v) => v.id === versionActual);
  const idBase = () => (versiones.find((v) => !v.local) || versiones[0]).id;
  const margenOculto = () => !negocio.mostrarMargenAlCliente;

  // ---------- Estructura de la página ----------
  const PLANTILLA = `
  <header class="topbar">
    <div class="wrap topbar-inner">
      <div class="brand">
        <span class="brand-logo" id="logo" aria-hidden="true"></span>
        <div>
          <h1 id="empresa"></h1>
          <p class="sub"><span id="subtitulo"></span></p>
        </div>
      </div>
      <div class="topbar-acciones">
        <label class="selector-version" id="selector-negocio" hidden>
          <span>Negocio</span>
          <select id="sel-negocio"></select>
        </label>
        <button type="button" class="btn btn-sm" id="btn-admin" hidden>👥 Negocios</button>
        <button type="button" class="btn btn-sm" id="btn-config" aria-controls="editor" aria-expanded="false" hidden>⚙ Configurar</button>
        <button type="button" class="btn btn-sm btn-ghost" id="btn-salir" hidden>Salir</button>
      </div>
    </div>
  </header>

  <div class="wrap">
    <p class="demo-note" id="aviso-demo" role="note" hidden></p>
    <div class="demo-cta" id="demo-cta" hidden>
      <span>¿Quieres esta app para tu negocio, con tu logo, tus productos y tus precios?</span>
      <a class="btn btn-primary btn-sm" id="demo-cta-btn" target="_blank" rel="noopener" hidden>Quiero esta app</a>
    </div>
    <p class="aviso-carga" id="aviso-carga" hidden></p>
  </div>

  <section class="wrap login" id="login" hidden aria-labelledby="t-login">
    <div class="login-card">
      <h2 id="t-login">Ingresar</h2>
      <p class="editor-info">Usa el correo y la contraseña que te entregaron.</p>
      <form id="form-login" novalidate>
        <div class="campo"><label for="l-email">Correo</label><input id="l-email" class="txt" type="email" autocomplete="username" inputmode="email"></div>
        <div class="campo"><label for="l-clave">Contraseña</label><input id="l-clave" class="txt" type="password" autocomplete="current-password"></div>
        <button class="btn btn-primary btn-grande" type="submit" id="l-entrar">Entrar</button>
      </form>
      <button type="button" class="btn btn-ghost btn-sm" id="l-olvido">¿Olvidaste tu contraseña?</button>
      <p class="error" id="l-error" role="alert" hidden></p>
      <p class="estado" id="l-estado" aria-live="polite"></p>
    </div>
  </section>

  <section class="wrap admin" id="admin" hidden aria-labelledby="t-admin">
    <div class="section-head">
      <h2 id="t-admin">Negocios <span class="etiqueta-dueno">administrador</span></h2>
      <button type="button" class="btn btn-ghost btn-sm" id="admin-cerrar">Cerrar</button>
    </div>
    <div class="editor-card">
      <h3>Negocios creados</h3>
      <div class="admin-lista" id="admin-lista"></div>
      <p class="estado" id="admin-estado" aria-live="polite"></p>
    </div>
    <div class="editor-card">
      <h3>Crear negocio nuevo</h3>
      <p class="editor-info">Se crea la cuenta del dueño y su negocio con un catálogo de ejemplo. Después lo abres y lo configuras.</p>
      <form id="form-crear" class="ed-negocio" novalidate>
        <div class="campo"><label for="c-nombre">Nombre del negocio</label><input id="c-nombre" class="txt" maxlength="80" autocomplete="off"></div>
        <div class="campo"><label for="c-email">Correo del dueño</label><input id="c-email" class="txt" type="email" autocomplete="off"></div>
        <div class="campo"><label for="c-clave">Contraseña inicial (mínimo 6)</label><input id="c-clave" class="txt" autocomplete="off" maxlength="40"></div>
        <div class="campo campo-boton"><button type="submit" class="btn btn-primary" id="c-crear">Crear negocio</button></div>
      </form>
      <div class="error" id="c-error" role="alert" hidden></div>
      <div class="ed-publicar" id="c-resultado" hidden>
        <h3>Negocio creado. Envíale esto al dueño:</h3>
        <pre id="c-acceso"></pre>
        <div class="ed-acciones">
          <button type="button" class="btn btn-primary" id="c-copiar">Copiar datos de acceso</button>
          <button type="button" class="btn" id="c-abrir">Abrir y configurar este negocio</button>
        </div>
      </div>
    </div>
  </section>

  <main class="wrap layout" id="layout" hidden>
    <section class="catalogo">
      <div class="section-head">
        <h2>Datos del presupuesto</h2>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-nuevo">+ Nuevo presupuesto</button>
      </div>
      <div class="ajustes datos-presupuesto">
        <div class="campo">
          <label for="p-cliente">Cliente <small>(opcional)</small></label>
          <input id="p-cliente" class="txt" maxlength="80" autocomplete="off" placeholder="Nombre del cliente">
        </div>
        <div class="campo">
          <label for="p-referencia">Referencia u obra <small>(opcional)</small></label>
          <input id="p-referencia" class="txt" maxlength="100" autocomplete="off" placeholder="Ej: Casa en Talca, techo norte">
        </div>
        <div class="campo campo-numero">
          <label for="p-numero">N° de presupuesto</label>
          <input id="p-numero" class="txt" inputmode="numeric" maxlength="6" autocomplete="off">
        </div>
        <div class="campo ancho">
          <label for="p-obs">Observaciones para el cliente <small>(opcional)</small></label>
          <textarea id="p-obs" class="txt" rows="2" maxlength="500" placeholder="Ej: Incluye trámite de conexión. Plazo de instalación: 5 días hábiles."></textarea>
        </div>
      </div>

      <div class="section-head mt">
        <h2>Productos</h2>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-limpiar">Vaciar cantidades</button>
      </div>
      <div class="cards" id="cards"></div>

      <h2 class="mt">Mano de obra y margen</h2>
      <div class="ajustes">
        <div class="campo">
          <label for="mano-obra" id="lbl-mo">Mano de obra / instalación</label>
          <div class="input-prefijo">
            <span aria-hidden="true">$</span>
            <input id="mano-obra" type="text" inputmode="numeric" autocomplete="off" aria-describedby="ayuda-mo">
          </div>
          <small id="ayuda-mo">Monto fijo en CLP. Valor por defecto: <span id="mo-defecto"></span></small>
        </div>
        <div class="campo">
          <label for="margen">Margen de ganancia sobre materiales</label>
          <div class="input-sufijo">
            <input id="margen" type="text" inputmode="decimal" autocomplete="off" aria-describedby="ayuda-margen err-margen">
            <span aria-hidden="true">%</span>
          </div>
          <small id="ayuda-margen"></small>
          <small class="error" id="err-margen" role="alert" hidden></small>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-defecto">Restaurar valores por defecto</button>
      </div>
    </section>

    <aside class="resumen" id="resumen" aria-labelledby="t-resumen">
      <div class="resumen-card">
        <h2 id="t-resumen">Resumen <span class="etiqueta-dueno">solo tú lo ves</span></h2>
        <div class="detalle" id="detalle"></div>
        <dl class="totales">
          <div><dt>Costo materiales</dt><dd id="r-costo">$0</dd></div>
          <div class="destacado"><dt>Tu margen (<span id="r-margen-pct">0</span>%)</dt><dd id="r-margen">$0</dd></div>
          <div><dt id="r-mo-label">Mano de obra</dt><dd id="r-mo">$0</dd></div>
          <div class="sep"><dt>Neto sin IVA</dt><dd id="r-neto">$0</dd></div>
          <div><dt>IVA <span id="r-iva-pct">19</span>%</dt><dd id="r-iva">$0</dd></div>
          <div class="total"><dt>Total con IVA</dt><dd id="r-total">$0</dd></div>
        </dl>
        <p class="ayuda-margen" id="r-ayuda"></p>
        <div class="acciones">
          <button type="button" class="btn btn-primary btn-grande" id="btn-compartir">Compartir presupuesto</button>
          <button type="button" class="btn" id="btn-copiar">Copiar como texto</button>
        </div>
        <p class="estado" id="estado" aria-live="polite"></p>
      </div>
    </aside>
  </main>

  <section class="wrap editor" id="editor" hidden aria-labelledby="t-editor">
    <div class="section-head">
      <h2 id="t-editor">Configuración</h2>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-config-cerrar">Cerrar configuración</button>
    </div>

    <div class="editor-card">
      <h3>Datos del negocio <small>(aparecen en el presupuesto)</small></h3>
      <p class="editor-info" id="negocio-info"></p>
      <div class="ed-negocio">
        <div class="campo"><label for="n-nombre">Nombre del negocio</label><input id="n-nombre" class="txt" maxlength="80"></div>
        <div class="campo"><label for="n-subtitulo">Subtítulo o rubro</label><input id="n-subtitulo" class="txt" maxlength="120"></div>
        <div class="campo"><label for="n-logo">Logo (emoji o archivo, ej. <code>logo.png</code>)</label><input id="n-logo" class="txt" maxlength="200"></div>
        <div class="campo colores">
          <label>Colores</label>
          <div class="fila-colores">
            <label class="color"><input type="color" id="n-color1"> Principal</label>
            <label class="color"><input type="color" id="n-color2"> Acento</label>
          </div>
        </div>
        <div class="campo"><label for="n-whatsapp">WhatsApp (con código país, ej. 56912345678)</label><input id="n-whatsapp" class="txt" inputmode="tel" maxlength="20"></div>
        <div class="campo"><label for="n-email">Correo</label><input id="n-email" class="txt" type="email" maxlength="120"></div>
        <div class="campo"><label for="n-telefono">Teléfono</label><input id="n-telefono" class="txt" inputmode="tel" maxlength="40"></div>
        <div class="campo"><label for="n-direccion">Dirección o zona</label><input id="n-direccion" class="txt" maxlength="120"></div>
        <div class="campo"><label for="n-etiqueta-mo">Nombre del cobro fijo</label><input id="n-etiqueta-mo" class="txt" maxlength="60"></div>
        <div class="campo"><label for="n-validez">Validez del presupuesto (días, 0 = no mostrar)</label><input id="n-validez" class="txt" inputmode="numeric" maxlength="3"></div>
        <div class="campo ancho"><label for="n-nota">Nota al pie del presupuesto</label><textarea id="n-nota" class="txt" rows="2" maxlength="400"></textarea></div>
        <div class="campo ancho"><label for="n-aviso">Aviso destacado (vacío = sin aviso)</label><textarea id="n-aviso" class="txt" rows="2" maxlength="300"></textarea></div>
        <label class="ed-check ancho"><input type="checkbox" id="n-mostrar-margen"> Mostrar el margen al cliente como línea separada (si no, va incluido en el precio de cada producto)</label>
      </div>
      <div class="error" id="n-error" role="alert" hidden></div>
      <div class="ed-acciones">
        <button type="button" class="btn btn-primary" id="n-guardar">Guardar datos del negocio</button>
        <button type="button" class="btn solo-archivos" id="n-descargar">Descargar negocio.json</button>
        <button type="button" class="btn btn-ghost solo-archivos" id="n-descartar">Volver a lo publicado</button>
      </div>
      <p class="estado" id="n-estado" aria-live="polite"></p>
    </div>

    <div class="editor-card">
      <h3>Productos y precios</h3>
      <p class="editor-info" id="editor-info"></p>
      <div class="ed-defectos">
        <div class="campo">
          <label for="ed-mo">Mano de obra por defecto</label>
          <div class="input-prefijo"><span aria-hidden="true">$</span><input id="ed-mo" type="text" inputmode="numeric" autocomplete="off"></div>
        </div>
        <div class="campo">
          <label for="ed-margen">Margen por defecto</label>
          <div class="input-sufijo"><input id="ed-margen" type="text" inputmode="decimal" autocomplete="off"><span aria-hidden="true">%</span></div>
        </div>
      </div>
      <div class="ed-cabecera" aria-hidden="true">
        <span>Nombre</span><span>Unidad</span><span>Precio de costo</span><span></span>
      </div>
      <div id="editor-items" class="ed-items"></div>
      <div class="ed-acciones">
        <button type="button" class="btn btn-sm" id="ed-agregar">+ Agregar ítem</button>
        <label class="btn btn-sm btn-ghost btn-archivo">Importar catálogo (JSON)<input type="file" id="ed-importar" accept=".json,application/json" hidden></label>
      </div>
      <div class="error" id="ed-error" role="alert" hidden></div>
      <div class="ed-acciones">
        <button type="button" class="btn btn-primary" id="ed-guardar">Guardar productos</button>
        <button type="button" class="btn solo-archivos" id="ed-descargar">Descargar JSON</button>
        <button type="button" class="btn btn-ghost solo-archivos" id="ed-descartar">Volver a lo publicado</button>
      </div>
      <p class="estado" id="ed-estado" aria-live="polite"></p>
    </div>

    <div class="editor-card ed-publicar" id="ed-publicar" hidden>
      <h3>Para dejar el cambio guardado en la web</h3>
      <ol id="ed-pasos"></ol>
    </div>
  </section>

  <div class="barra-total" id="barra-total" hidden>
    <a href="#resumen" class="barra-monto"><span>Total con IVA</span><strong id="barra-monto">$0</strong></a>
    <button type="button" class="btn btn-claro" id="btn-compartir-barra">Compartir</button>
  </div>

  <footer class="wrap pie"><p id="pie"></p></footer>

  <dialog class="dlg" id="dlg" aria-labelledby="dlg-titulo">
    <div class="dlg-cab">
      <h2 id="dlg-titulo">Presupuesto listo</h2>
      <button type="button" class="btn btn-ghost btn-sm" id="dlg-cerrar" aria-label="Cerrar">✕</button>
    </div>
    <div class="dlg-img"><img id="dlg-img" alt="Vista previa del presupuesto"></div>
    <div class="dlg-acciones">
      <button type="button" class="btn btn-primary" id="dlg-compartir">Compartir imagen</button>
      <a class="btn" id="dlg-descargar">Descargar imagen</a>
      <button type="button" class="btn" id="dlg-imprimir">Imprimir / PDF</button>
    </div>
    <p class="estado" id="dlg-estado" aria-live="polite"></p>
  </dialog>
  <dialog class="dlg dlg-confirmar" id="confirmar" aria-labelledby="conf-titulo">
    <form method="dialog" id="conf-form">
      <h2 id="conf-titulo"></h2>
      <p id="conf-mensaje"></p>
      <div class="campo" id="conf-campo" hidden>
        <label for="conf-texto" id="conf-etiqueta"></label>
        <input id="conf-texto" class="txt" autocomplete="off">
      </div>
      <div class="dlg-acciones">
        <button type="button" class="btn" id="conf-cancelar">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="conf-aceptar"></button>
      </div>
    </form>
  </dialog>
  <img id="print-img" class="print-only" alt="">`;

  // ---------- localStorage seguro ----------
  // Modo demo (negocio.json con "modoDemo": true): se puede probar todo, pero nada se guarda
  // y los presupuestos salen marcados. No se puede desactivar desde la página.
  let demoActivo = false;
  let demoContacto = '';
  const memoriaDemo = new Map();

  function leerLS(clave, porDefecto) {
    if (demoActivo) return memoriaDemo.has(clave) ? JSON.parse(memoriaDemo.get(clave)) : porDefecto;
    try {
      const raw = localStorage.getItem(clave);
      return raw ? JSON.parse(raw) : porDefecto;
    } catch (_) { return porDefecto; }
  }
  function escribirLS(clave, valor) {
    if (demoActivo) { memoriaDemo.set(clave, JSON.stringify(valor)); return true; }
    try { localStorage.setItem(clave, JSON.stringify(valor)); return true; } catch (_) { return false; }
  }
  function borrarLS(clave) {
    if (demoActivo) { memoriaDemo.delete(clave); return; }
    try { localStorage.removeItem(clave); } catch (_) { /* nada */ }
  }

  // ---------- Validaciones ----------
  function parseCantidad(valor) {
    const limpio = String(valor ?? '').replace(/\D/g, '');
    if (limpio === '') return 0;
    return Math.min(parseInt(limpio, 10), MAX_CANTIDAD);
  }

  function parseMonto(valor) {
    const limpio = String(valor ?? '').replace(/\D/g, '');
    return limpio === '' ? 0 : Math.min(parseInt(limpio, 10), 999999999999);
  }

  function parseNumero(valor) {
    const n = parseInt(String(valor ?? '').replace(/\D/g, ''), 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 999999) : 1;
  }

  /** Margen entre 0 y 100 (acepta coma o punto). Devuelve { valor, error }. */
  function parseMargen(valor) {
    const texto = String(valor ?? '').trim().replace(',', '.');
    if (texto === '') return { valor: 0, error: null };
    if (!/^\d+(\.\d+)?$/.test(texto)) return { valor: null, error: 'Ingresa un número entre 0 y 100.' };
    const n = Math.round(parseFloat(texto) * 100) / 100;
    if (n < 0 || n > 100) return { valor: Math.max(0, Math.min(100, n)), error: 'El margen debe estar entre 0% y 100%.' };
    return { valor: n, error: null };
  }

  function slug(texto) {
    return String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
  }
  function idUnico(base, usados) {
    let id = base;
    let n = 2;
    while (usados.has(id)) id = `${base}-${n++}`;
    usados.add(id);
    return id;
  }

  const esColor = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));

  function normalizarNegocio(d) {
    d = d && typeof d === 'object' ? d : {};
    const txt = (v, def = '') => (v == null ? def : String(v).trim());
    const iva = Number(d.iva);
    const validez = Number(d.validezDias);
    return {
      nombre: txt(d.nombre) || 'Mi negocio',
      subtitulo: txt(d.subtitulo),
      logo: txt(d.logo) || '🏷️',
      colorPrincipal: esColor(d.colorPrincipal) ? d.colorPrincipal : '#1f6f4a',
      colorAcento: esColor(d.colorAcento) ? d.colorAcento : '#e08a00',
      whatsapp: txt(d.whatsapp).replace(/\D/g, ''),
      email: txt(d.email),
      telefono: txt(d.telefono),
      direccion: txt(d.direccion),
      etiquetaManoDeObra: txt(d.etiquetaManoDeObra) || 'Mano de obra / instalación',
      avisoDemo: txt(d.avisoDemo),
      notaCotizacion: txt(d.notaCotizacion),
      validezDias: Number.isFinite(validez) && validez >= 0 ? Math.min(Math.round(validez), 365) : 15,
      iva: Number.isFinite(iva) && iva >= 0 && iva < 1 ? iva : 0.19,
      mostrarMargenAlCliente: d.mostrarMargenAlCliente === true
    };
  }

  function normalizarCatalogo(datos) {
    if (!datos || !Array.isArray(datos.items)) throw new Error('Catálogo inválido: falta la lista "items".');
    const usados = new Set();
    const items = [];
    for (const it of datos.items) {
      if (!it || !it.id || !it.nombre || !Number.isFinite(Number(it.precio))) continue;
      const id = String(it.id);
      if (usados.has(id)) continue;
      usados.add(id);
      items.push({
        id,
        nombre: String(it.nombre),
        precio: Math.max(0, Math.round(Number(it.precio))),
        unidad: normalizarUnidad(it.unidad)
      });
    }
    const cantidadesIniciales = {};
    const ci = datos.cantidadesIniciales || {};
    for (const it of items) {
      const c = parseCantidad(ci[it.id]);
      if (c > 0) cantidadesIniciales[it.id] = c;
    }
    const margen = parseMargen(datos.margenPorDefecto);
    return {
      manoDeObraPorDefecto: parseMonto(datos.manoDeObraPorDefecto),
      margenPorDefecto: margen.error ? 0 : margen.valor,
      cantidadesIniciales,
      items
    };
  }

  // ---------- Carga de datos ----------
  async function leerJSON(archivo) {
    const r = await fetch(rutaDatos(archivo), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`No se pudo leer data/${archivo} (HTTP ${r.status}).`);
    try { return await r.json(); } catch (_) { throw new Error(`data/${archivo} tiene un error de formato JSON.`); }
  }

  function avisoCarga(texto) {
    const el = $('aviso-carga');
    el.textContent = texto;
    el.hidden = !texto;
  }

  async function cargarNegocio() {
    let publicado = {};
    try { publicado = await leerJSON('negocio.json'); } catch (e) { console.warn(e); }
    if (!modoNube && publicado && publicado.modoDemo === true) {
      demoActivo = true;
      demoContacto = String(publicado.contactoDemo || '').replace(/\D/g, '');
    }
    const borrador = leerLS(K_NEGOCIO(), null);
    negocioBorrador = !!borrador;
    negocio = normalizarNegocio(borrador || publicado);
  }

  /** Modo por archivos: un solo catálogo, data/catalogo.json. */
  async function cargarVersiones() {
    return [{ id: 'base', nombre: 'Catálogo', archivo: 'catalogo.json' }];
  }

  /** Aplica una subversión ({hereda, quitar, cambiar, agregar, ...}) sobre un catálogo padre. */
  function aplicarSubversion(padre, mod) {
    const quitar = new Set((mod.quitar || []).map(String));
    const cambiar = mod.cambiar || {};
    const items = padre.items
      .filter((it) => !quitar.has(it.id))
      .map((it) => (cambiar[it.id] ? { ...it, ...cambiar[it.id], id: it.id } : { ...it }));
    for (const nuevo of mod.agregar || []) {
      if (!nuevo || !nuevo.id) continue;
      const i = items.findIndex((x) => x.id === String(nuevo.id));
      if (i >= 0) items[i] = { ...items[i], ...nuevo, id: items[i].id };
      else items.push({ ...nuevo, id: String(nuevo.id) });
    }
    const out = { ...padre, items };
    for (const k of ['manoDeObraPorDefecto', 'margenPorDefecto', 'cantidadesIniciales']) {
      if (mod[k] != null) out[k] = mod[k];
    }
    return out;
  }

  async function resolverCatalogo(id, cadena = []) {
    if (cadena.includes(id)) throw new Error('Herencia circular: ' + [...cadena, id].join(' → '));
    const entrada = versiones.find((v) => v.id === id);
    if (!entrada) throw new Error(`La versión "${id}" no existe en versiones.json.`);
    let datos = entrada.datos ?? await leerJSON(entrada.archivo);
    if (datos.hereda) {
      const padre = await resolverCatalogo(String(datos.hereda), [...cadena, id]);
      datos = aplicarSubversion(padre, datos);
    }
    return normalizarCatalogo(datos);
  }

  async function obtenerCatalogo(id) {
    const borradores = modoNube ? {} : leerLS(K_BORRADORES(), {});
    if (borradores[id]) {
      try { return { catalogo: normalizarCatalogo(borradores[id]), borrador: true }; } catch (_) { /* dañado */ }
    }
    return { catalogo: await resolverCatalogo(id), borrador: false };
  }

  // ---------- Presupuesto en curso (por negocio y versión) ----------
  function guardar() {
    escribirLS(K_COTIZ(versionActual), { ...estado, guardadoEn: new Date().toISOString() });
  }

  function siguienteNumero() {
    if (modoNube) return parseNumero(docNegocio && docNegocio.siguienteNumero);
    return parseNumero(leerLS(K_NUMERO(), 1));
  }

  /** Marca el número como usado: el próximo presupuesto nuevo parte del siguiente. */
  function reservarNumero(n) {
    if (siguienteNumero() > n) return;
    if (modoNube) {
      docNegocio.siguienteNumero = n + 1;
      nube.guardarSiguienteNumero(negocioId, n + 1).catch((e) => console.warn(e));
    } else {
      escribirLS(K_NUMERO(), n + 1);
    }
  }

  function restaurar() {
    const d = leerLS(K_COTIZ(versionActual), null);
    if (!d || typeof d !== 'object') return false;
    for (const it of catalogo.items) {
      if (d.cantidades && d.cantidades[it.id] != null) estado.cantidades[it.id] = parseCantidad(d.cantidades[it.id]);
    }
    if (d.manoObra != null) estado.manoObra = parseMonto(d.manoObra);
    if (d.margen != null) {
      const m = parseMargen(d.margen);
      if (!m.error) estado.margen = m.valor;
    }
    if (d.numero != null) estado.numero = parseNumero(d.numero);
    for (const k of ['cliente', 'referencia', 'observaciones']) estado[k] = typeof d[k] === 'string' ? d[k] : '';
    return d.guardadoEn || true;
  }

  function estadoInicial() {
    estado.cantidades = {};
    for (const it of catalogo.items) estado.cantidades[it.id] = catalogo.cantidadesIniciales[it.id] || 0;
    estado.manoObra = catalogo.manoDeObraPorDefecto;
    estado.margen = catalogo.margenPorDefecto;
    estado.numero = siguienteNumero();
    estado.cliente = '';
    estado.referencia = '';
    estado.observaciones = '';
  }

  // ---------- Cálculo ----------
  /** Precio unitario que ve el cliente: con el margen incluido si el margen va oculto. */
  function precioCliente(it) {
    return margenOculto() ? Math.round(it.precio * (1 + estado.margen / 100)) : it.precio;
  }

  /**
   * Devuelve el cálculo para el dueño y para el documento del cliente.
   * Ambos llegan al mismo neto y total.
   */
  function calcular() {
    const lineas = catalogo.items
      .map((it) => {
        const cantidad = estado.cantidades[it.id] || 0;
        const precio = precioCliente(it);
        return { ...it, precio, cantidad, total: cantidad * precio, costo: cantidad * it.precio };
      })
      .filter((l) => l.cantidad > 0);
    const costo = lineas.reduce((s, l) => s + l.costo, 0);
    const subtotalCliente = margenOculto()
      ? lineas.reduce((s, l) => s + l.total, 0)
      : costo;
    const margenLinea = margenOculto() ? 0 : Math.round(costo * estado.margen / 100);
    const margen = margenOculto() ? subtotalCliente - costo : margenLinea; // ganancia real del dueño
    const manoObra = estado.manoObra;
    const neto = subtotalCliente + margenLinea + manoObra;
    const iva = Math.round(neto * negocio.iva);
    const total = neto + iva;
    return { lineas, costo, margen, subtotalCliente, margenLinea, manoObra, neto, iva, total };
  }

  // ---------- Render: negocio ----------
  function esImagen(logo) {
    return /\.(png|jpe?g|svg|webp|gif)(\?.*)?$/i.test(logo) || /^https?:\/\//i.test(logo);
  }

  function lineaContacto() {
    const partes = [];
    if (negocio.telefono) partes.push('Tel. ' + negocio.telefono);
    if (negocio.whatsapp) partes.push('WhatsApp +' + negocio.whatsapp);
    if (negocio.email) partes.push(negocio.email);
    if (negocio.direccion) partes.push(negocio.direccion);
    return partes.join(' · ');
  }

  function setFavicon(href) {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.append(link); }
    link.href = href;
  }

  function aplicarNegocio() {
    const r = document.documentElement.style;
    r.setProperty('--primary', negocio.colorPrincipal);
    r.setProperty('--primary-hover', `color-mix(in srgb, ${negocio.colorPrincipal} 82%, #000)`);
    r.setProperty('--on-primary', textoSobre(negocio.colorPrincipal));
    r.setProperty('--accent', negocio.colorAcento);
    r.setProperty('--accent-strong', `color-mix(in srgb, ${negocio.colorAcento} 75%, var(--text))`);
    r.setProperty('--accent-soft', `color-mix(in srgb, ${negocio.colorAcento} 14%, var(--surface))`);

    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
    meta.content = negocio.colorPrincipal;

    const logo = $('logo');
    logo.replaceChildren();
    if (esImagen(negocio.logo)) {
      const img = document.createElement('img');
      img.src = new URL(negocio.logo, location.href).toString();
      img.alt = '';
      logo.append(img);
      setFavicon(img.src);
    } else {
      logo.textContent = negocio.logo;
      setFavicon(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${negocio.logo.replace(/[<&>"]/g, '')}</text></svg>`)}`);
    }

    $('empresa').textContent = negocio.nombre;
    $('subtitulo').textContent = negocio.subtitulo;
    $('lbl-mo').textContent = negocio.etiquetaManoDeObra;
    $('r-mo-label').textContent = negocio.etiquetaManoDeObra;
    $('r-iva-pct').textContent = pctIva();
    $('ayuda-margen').textContent = margenOculto()
      ? 'Entre 0% y 100%. En el presupuesto va incluido en el precio de cada producto.'
      : 'Entre 0% y 100%. En el presupuesto aparece como una línea aparte.';

    const aviso = $('aviso-demo');
    aviso.textContent = negocio.avisoDemo;
    aviso.hidden = !negocio.avisoDemo;
    document.body.classList.toggle('modo-demo', demoActivo);
    if (demoActivo) $('btn-config').hidden = true; // demo: catálogo fijo, sin configuración
    $('demo-cta').hidden = !demoActivo;
    if (demoActivo && demoContacto) {
      $('demo-cta-btn').hidden = false;
      $('demo-cta-btn').href = `https://wa.me/${demoContacto}?text=${encodeURIComponent('Hola, vi la demo de la app de presupuestos y me interesa para mi negocio.')}`;
    }

    $('pie').textContent = modoNube
      ? `App de presupuestos de ${negocio.nombre}. Productos y precios se sincronizan con tu cuenta${usuario ? ' (' + usuario.email + ')' : ''}.`
      : `App de presupuestos de ${negocio.nombre}. Lo que escribes aquí se guarda solo en este dispositivo.`;
  }

  /** Blanco o casi negro, según qué contraste mejor con el color de fondo. */
  function textoSobre(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const L = 0.2126 * lin(n >> 16 & 255) + 0.7152 * lin(n >> 8 & 255) + 0.0722 * lin(n & 255);
    return L > 0.4 ? '#141a17' : '#ffffff';
  }

  // ---------- Render: app ----------
  function crearTarjeta(it) {
    const card = document.createElement('article');
    card.className = 'card';
    card.dataset.id = it.id;
    card.innerHTML = `
      <div class="card-top">
        <div>
          <h3></h3>
          <p class="precio"><span class="p"></span> <small class="u"></small></p>
          <p class="precio-venta"></p>
        </div>
      </div>
      <div class="card-bottom">
        <div class="qty" role="group">
          <button type="button" class="menos" aria-label="Restar uno">−</button>
          <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="0">
          <button type="button" class="mas" aria-label="Sumar uno">+</button>
        </div>
        <span class="linea"></span>
      </div>`;
    const input = card.querySelector('input');
    input.id = 'qty-' + it.id;
    input.setAttribute('aria-label', 'Cantidad de ' + it.nombre);
    card.querySelector('.qty').setAttribute('aria-label', 'Cantidad de ' + it.nombre);
    card.querySelector('h3').textContent = it.nombre;
    card.querySelector('.p').textContent = clp(it.precio);
    card.querySelector('.u').textContent = '/ ' + it.unidad;
    return card;
  }

  function renderCatalogo() {
    const cont = $('cards');
    cont.replaceChildren();
    if (!catalogo.items.length) {
      cont.innerHTML = '<p class="vacio">Esta versión no tiene productos. Agrégalos en ⚙ Configurar.</p>';
      return;
    }
    for (const it of catalogo.items) cont.appendChild(crearTarjeta(it));
  }

  function actualizarTarjetas() {
    for (const card of document.querySelectorAll('.card')) {
      const it = catalogo.items.find((x) => x.id === card.dataset.id);
      if (!it) continue;
      const cantidad = estado.cantidades[it.id] || 0;
      const input = card.querySelector('input');
      if (document.activeElement !== input) input.value = String(cantidad);
      card.querySelector('.precio-venta').textContent = margenOculto() ? 'Costo. Al cliente: ' + clp(precioCliente(it)) : '';
      card.querySelector('.menos').disabled = cantidad <= 0;
      card.querySelector('.mas').disabled = cantidad >= MAX_CANTIDAD;
      card.querySelector('.linea').textContent = cantidad > 0 ? '= ' + clp(cantidad * precioCliente(it)) : '';
      card.classList.toggle('activa', cantidad > 0);
    }
  }

  function renderResumen() {
    const r = calcular();
    const detalle = $('detalle');
    if (r.lineas.length === 0) {
      detalle.innerHTML = '<p class="vacio">Aún no has elegido productos.</p>';
    } else {
      const tabla = document.createElement('table');
      for (const l of r.lineas) {
        const tr = tabla.insertRow();
        const c1 = tr.insertCell();
        c1.innerHTML = '<span class="cant"></span> <span class="nom"></span>';
        c1.querySelector('.cant').textContent = l.cantidad + ' ×';
        c1.querySelector('.nom').textContent = l.nombre;
        const c2 = tr.insertCell();
        c2.className = 'num';
        c2.textContent = clp(l.total);
      }
      detalle.replaceChildren(tabla);
    }
    $('r-costo').textContent = clp(r.costo);
    $('r-margen-pct').textContent = fmtPct(estado.margen);
    $('r-margen').textContent = clp(r.margen);
    $('r-mo').textContent = clp(r.manoObra);
    $('r-neto').textContent = clp(r.neto);
    $('r-iva').textContent = clp(r.iva);
    $('r-total').textContent = clp(r.total);
    $('barra-monto').textContent = clp(r.total);
    $('r-ayuda').textContent = margenOculto()
      ? 'Tu cliente no ve el costo ni el margen: ve los precios con el margen incluido.'
      : 'Tu cliente verá el margen como una línea aparte.';
  }

  function refrescar({ persistir = true } = {}) {
    actualizarTarjetas();
    renderResumen();
    if (persistir) guardar();
  }

  function mostrarManoObra() {
    const input = $('mano-obra');
    input.value = document.activeElement === input ? String(estado.manoObra) : fmtMiles.format(estado.manoObra);
  }

  function mostrarMargen() {
    $('margen').value = fmtPct(estado.margen);
    $('err-margen').hidden = true;
    $('margen').parentElement.classList.remove('invalido');
  }

  function mostrarDatosPresupuesto() {
    $('p-cliente').value = estado.cliente;
    $('p-referencia').value = estado.referencia;
    $('p-obs').value = estado.observaciones;
    $('p-numero').value = fmtNumero(estado.numero);
  }

  // ---------- Documento para el cliente ----------
  function fechaValidez(hoy) {
    if (!negocio.validezDias) return null;
    const d = new Date(hoy);
    d.setDate(d.getDate() + negocio.validezDias);
    return d;
  }

  /** Texto plano del presupuesto (lo que ve el cliente). */
  function textoResumen(r = calcular()) {
    const hoy = new Date();
    const out = [`${negocio.nombre} — Presupuesto N° ${fmtNumero(estado.numero)}`, `Fecha: ${fmtFecha(hoy)}`];
    if (demoActivo) out.unshift('*** DEMO — SIN VALIDEZ ***');
    const hasta = fechaValidez(hoy);
    if (hasta) out.push(`Válido hasta: ${fmtFecha(hasta)}`);
    if (estado.cliente) out.push(`Cliente: ${estado.cliente}`);
    if (estado.referencia) out.push(`Referencia: ${estado.referencia}`);
    if (negocio.avisoDemo) out.push(`(${negocio.avisoDemo})`);
    out.push('');
    if (r.lineas.length) {
      out.push('Detalle:');
      for (const l of r.lineas) out.push(`- ${l.nombre}: ${l.cantidad} x ${clp(l.precio)} = ${clp(l.total)}`);
    } else {
      out.push('Detalle: (sin productos)');
    }
    out.push('', `Subtotal materiales: ${clp(r.subtotalCliente)}`);
    if (!margenOculto()) out.push(`Margen (${fmtPct(estado.margen)}%): ${clp(r.margenLinea)}`);
    out.push(
      `${negocio.etiquetaManoDeObra}: ${clp(r.manoObra)}`,
      `Neto: ${clp(r.neto)}`,
      `IVA ${pctIva()}%: ${clp(r.iva)}`,
      `TOTAL: ${clp(r.total)}`
    );
    if (estado.observaciones) out.push('', 'Observaciones: ' + estado.observaciones);
    if (negocio.notaCotizacion) out.push('', negocio.notaCotizacion);
    const contacto = lineaContacto();
    if (contacto) out.push('', contacto);
    if (demoActivo) out.push('', '*** DEMO — SIN VALIDEZ ***');
    return out.join('\n');
  }

  function cargarImagen(src) {
    return new Promise((ok, mal) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = mal;
      img.src = src;
    });
  }

  /** Corta un texto en líneas que caben en el ancho dado. */
  function envolver(ctx, texto, ancho) {
    const lineas = [];
    for (const parrafo of String(texto).split('\n')) {
      let actual = '';
      for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
        let p = palabra;
        // palabras más largas que el ancho: se cortan
        while (ctx.measureText(p).width > ancho && p.length > 1) {
          let i = p.length - 1;
          while (i > 1 && ctx.measureText(p.slice(0, i)).width > ancho) i--;
          if (actual) { lineas.push(actual); actual = ''; }
          lineas.push(p.slice(0, i));
          p = p.slice(i);
        }
        const prueba = actual ? actual + ' ' + p : p;
        if (ctx.measureText(prueba).width <= ancho) actual = prueba;
        else { if (actual) lineas.push(actual); actual = p; }
      }
      lineas.push(actual);
    }
    return lineas;
  }

  function recortar(ctx, texto, ancho) {
    if (ctx.measureText(texto).width <= ancho) return texto;
    let t = texto;
    while (t.length > 1 && ctx.measureText(t + '…').width > ancho) t = t.slice(0, -1);
    return t + '…';
  }

  /** Dibuja el presupuesto en un canvas (1080 px de ancho, alto según el contenido). */
  async function generarCanvas() {
    const r = calcular();
    const hoy = new Date();
    const hasta = fechaValidez(hoy);
    const W = 1080;
    const P = 64;
    const FUENTE = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    const f = (tam, peso = 400) => `${peso} ${tam}px ${FUENTE}`;
    const C = {
      primario: negocio.colorPrincipal,
      sobrePrimario: textoSobre(negocio.colorPrincipal),
      acento: negocio.colorAcento,
      texto: '#1d2420',
      suave: '#5f6b63',
      linea: '#dde2da',
      fila: '#f5f7f3'
    };

    let logoImg = null;
    if (esImagen(negocio.logo)) {
      try { logoImg = await cargarImagen(new URL(negocio.logo, location.href).toString()); } catch (_) { logoImg = null; }
    }

    const rect = (ctx, x, y, w, h, radio, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, radio); else ctx.rect(x, y, w, h);
      ctx.fill();
    };

    const dibujar = (ctx) => {
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, ctx.canvas.height);

      // --- Cabecera con el color del negocio ---
      const cabH = 210;
      ctx.fillStyle = C.primario;
      ctx.fillRect(0, 0, W, cabH);
      ctx.fillStyle = C.acento;
      ctx.fillRect(0, cabH, W, 8);

      const logoT = 112;
      const logoY = (cabH - logoT) / 2;
      rect(ctx, P, logoY, logoT, logoT, 24, '#ffffff');
      if (logoImg) {
        const esc = Math.min((logoT - 16) / logoImg.width, (logoT - 16) / logoImg.height);
        const w = logoImg.width * esc;
        const h = logoImg.height * esc;
        ctx.drawImage(logoImg, P + (logoT - w) / 2, logoY + (logoT - h) / 2, w, h);
      } else {
        ctx.font = f(64);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = C.texto;
        ctx.fillText(negocio.logo, P + logoT / 2, logoY + logoT / 2 + 4);
        ctx.textBaseline = 'alphabetic';
      }

      const xNombre = P + logoT + 28;
      const anchoNombre = W - P - xNombre - 300;
      ctx.textAlign = 'left';
      ctx.fillStyle = C.sobrePrimario;
      ctx.font = f(44, 700);
      ctx.fillText(recortar(ctx, negocio.nombre, anchoNombre), xNombre, negocio.subtitulo ? 100 : 120);
      if (negocio.subtitulo) {
        ctx.globalAlpha = 0.85;
        ctx.font = f(26);
        ctx.fillText(recortar(ctx, negocio.subtitulo, anchoNombre), xNombre, 142);
        ctx.globalAlpha = 1;
      }

      ctx.textAlign = 'right';
      ctx.font = f(24, 700);
      ctx.globalAlpha = 0.85;
      ctx.fillText(demoActivo ? 'DEMO · SIN VALIDEZ' : 'PRESUPUESTO', W - P, 82);
      ctx.globalAlpha = 1;
      ctx.font = f(40, 800);
      ctx.fillText('N° ' + fmtNumero(estado.numero), W - P, 130);
      ctx.font = f(24);
      ctx.globalAlpha = 0.85;
      ctx.fillText(fmtFecha(hoy), W - P, 166);
      ctx.globalAlpha = 1;

      let y = cabH + 8 + 56;

      // --- Cliente y validez ---
      const datos = [];
      if (estado.cliente) datos.push(['Cliente', estado.cliente]);
      if (estado.referencia) datos.push(['Referencia', estado.referencia]);
      if (hasta) datos.push(['Válido hasta', fmtFecha(hasta)]);
      ctx.textAlign = 'left';
      for (const [etq, val] of datos) {
        ctx.font = f(24, 600);
        ctx.fillStyle = C.suave;
        ctx.fillText(etq, P, y);
        ctx.font = f(30, 600);
        ctx.fillStyle = C.texto;
        const lineas = envolver(ctx, val, W - 2 * P - 220);
        lineas.forEach((l, i) => ctx.fillText(l, P + 220, y + i * 40));
        y += Math.max(1, lineas.length) * 40 + 10;
      }
      if (datos.length) y += 24;

      if (negocio.avisoDemo) {
        ctx.font = f(22);
        const lineas = envolver(ctx, negocio.avisoDemo, W - 2 * P - 40);
        const h = lineas.length * 30 + 28;
        rect(ctx, P, y - 6, W - 2 * P, h, 14, '#fff3df');
        ctx.fillStyle = '#8a5a00';
        lineas.forEach((l, i) => ctx.fillText(l, P + 20, y + 26 + i * 30));
        y += h + 30;
      }

      // --- Tabla ---
      const xCant = W - P - 420;
      const xUnit = W - P - 210;
      const xTotal = W - P;
      const anchoDesc = xCant - P - 110;
      rect(ctx, P, y, W - 2 * P, 56, 12, C.primario);
      ctx.font = f(22, 700);
      ctx.fillStyle = C.sobrePrimario;
      ctx.textAlign = 'left';
      ctx.fillText('DESCRIPCIÓN', P + 20, y + 36);
      ctx.textAlign = 'right';
      ctx.fillText('CANT.', xCant, y + 36);
      ctx.fillText('P. UNIT.', xUnit, y + 36);
      ctx.fillText('TOTAL', xTotal - 20, y + 36);
      y += 56;

      if (!r.lineas.length) {
        ctx.font = f(28);
        ctx.fillStyle = C.suave;
        ctx.textAlign = 'left';
        ctx.fillText('Sin productos', P + 20, y + 52);
        y += 80;
      }
      r.lineas.forEach((l, i) => {
        ctx.font = f(28, 500);
        const lineas = envolver(ctx, l.nombre, anchoDesc);
        const conUnidad = l.unidad && l.unidad !== 'unidad';
        const h = Math.max(lineas.length * 36 + 40, conUnidad ? 96 : 0);
        if (i % 2 === 1) { ctx.fillStyle = C.fila; ctx.fillRect(P, y, W - 2 * P, h); }
        ctx.fillStyle = C.texto;
        ctx.textAlign = 'left';
        lineas.forEach((t, j) => ctx.fillText(t, P + 20, y + 46 + j * 36));
        ctx.textAlign = 'right';
        ctx.font = f(28);
        ctx.fillText(fmtMiles.format(l.cantidad), xCant, y + 46);
        ctx.fillText(clp(l.precio), xUnit, y + 46);
        ctx.font = f(28, 600);
        ctx.fillText(clp(l.total), xTotal - 20, y + 46);
        if (conUnidad) {
          ctx.font = f(20);
          ctx.fillStyle = C.suave;
          ctx.fillText(l.unidad, xCant, y + 74);
        }
        y += h;
      });
      ctx.fillStyle = C.linea;
      ctx.fillRect(P, y, W - 2 * P, 2);
      y += 40;

      // --- Totales ---
      const xEtq = W - P - 600;
      const filas = [['Subtotal materiales', r.subtotalCliente]];
      if (!margenOculto()) filas.push([`Margen (${fmtPct(estado.margen)}%)`, r.margenLinea]);
      filas.push([negocio.etiquetaManoDeObra, r.manoObra], ['Neto', r.neto], [`IVA ${pctIva()}%`, r.iva]);
      for (const [etq, val] of filas) {
        ctx.font = f(28);
        ctx.fillStyle = C.suave;
        ctx.textAlign = 'left';
        ctx.fillText(recortar(ctx, etq, 380), xEtq, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = C.texto;
        ctx.font = f(28, 600);
        ctx.fillText(clp(val), W - P, y);
        y += 46;
      }
      y += 4;
      rect(ctx, xEtq - 24, y - 6, W - P - xEtq + 24 + 0, 92, 16, C.primario);
      ctx.fillStyle = C.sobrePrimario;
      ctx.textAlign = 'left';
      ctx.font = f(30, 700);
      ctx.fillText('TOTAL', xEtq, y + 52);
      ctx.textAlign = 'right';
      ctx.font = f(42, 800);
      ctx.fillText(clp(r.total), W - P - 24, y + 56);
      y += 92 + 56;

      // --- Observaciones y nota ---
      ctx.textAlign = 'left';
      if (estado.observaciones) {
        ctx.font = f(24, 700);
        ctx.fillStyle = C.texto;
        ctx.fillText('Observaciones', P, y);
        y += 38;
        ctx.font = f(26);
        ctx.fillStyle = C.texto;
        for (const l of envolver(ctx, estado.observaciones, W - 2 * P)) { ctx.fillText(l, P, y); y += 36; }
        y += 20;
      }
      if (negocio.notaCotizacion) {
        ctx.font = f(22);
        ctx.fillStyle = C.suave;
        for (const l of envolver(ctx, negocio.notaCotizacion, W - 2 * P)) { ctx.fillText(l, P, y); y += 32; }
        y += 16;
      }

      // --- Pie con contacto ---
      const contacto = lineaContacto();
      y += 10;
      ctx.fillStyle = C.linea;
      ctx.fillRect(P, y, W - 2 * P, 2);
      y += 48;
      ctx.textAlign = 'center';
      ctx.font = f(26, 700);
      ctx.fillStyle = C.texto;
      ctx.fillText(negocio.nombre, W / 2, y);
      y += 38;
      if (contacto) {
        ctx.font = f(23);
        ctx.fillStyle = C.suave;
        for (const l of envolver(ctx, contacto, W - 2 * P)) { ctx.fillText(l, W / 2, y); y += 32; }
      }
      if (demoActivo) marcaDeAgua(ctx);
      return y + P - 10;
    };

    /** Texto diagonal repetido sobre todo el presupuesto (modo demo). */
    const marcaDeAgua = (ctx) => {
      const alto = ctx.canvas.height;
      ctx.save();
      ctx.translate(W / 2, alto / 2);
      ctx.rotate(-Math.PI / 6);
      ctx.font = f(72, 900);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(200, 30, 30, 0.16)';
      const diag = Math.hypot(W, alto);
      for (let yy = -diag / 2; yy <= diag / 2; yy += 230) {
        ctx.fillText('DEMO · SIN VALIDEZ · DEMO · SIN VALIDEZ', 0, yy);
      }
      ctx.restore();
    };

    // 1ª pasada para medir el alto, 2ª para dibujar.
    const medida = document.createElement('canvas');
    medida.width = W;
    medida.height = 10;
    const alto = Math.ceil(dibujar(medida.getContext('2d')));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = alto;
    dibujar(canvas.getContext('2d'));
    return canvas;
  }

  let archivoActual = null;
  let urlActual = null;

  function nombreArchivo() {
    const cliente = estado.cliente ? '-' + slug(estado.cliente) : '';
    return `${demoActivo ? 'demo-' : ''}presupuesto-${fmtNumero(estado.numero)}${cliente}.png`;
  }

  async function abrirVistaPrevia() {
    if (!calcular().lineas.length && !confirm('El presupuesto no tiene productos. ¿Generarlo igual?')) return;
    const btns = [$('btn-compartir'), $('btn-compartir-barra')];
    btns.forEach((b) => { b.disabled = true; });
    try {
      const canvas = await generarCanvas();
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('No se pudo crear la imagen.');
      if (urlActual) URL.revokeObjectURL(urlActual);
      urlActual = URL.createObjectURL(blob);
      archivoActual = new File([blob], nombreArchivo(), { type: 'image/png' });

      $('dlg-img').src = urlActual;
      $('print-img').src = urlActual;
      const dl = $('dlg-descargar');
      dl.href = urlActual;
      dl.download = archivoActual.name;
      $('dlg-compartir').hidden = !puedeCompartir(archivoActual);
      $('dlg-estado').textContent = '';

      reservarNumero(estado.numero);

      const dlg = $('dlg');
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    } catch (e) {
      console.error(e);
      avisar('No se pudo generar la imagen: ' + e.message);
    } finally {
      btns.forEach((b) => { b.disabled = false; });
    }
  }

  function puedeCompartir(archivo) {
    try { return !!(navigator.canShare && navigator.canShare({ files: [archivo] })); } catch (_) { return false; }
  }

  async function compartirImagen() {
    if (!archivoActual) return;
    try {
      await navigator.share({ files: [archivoActual], title: `Presupuesto N° ${fmtNumero(estado.numero)} — ${negocio.nombre}` });
      avisar('Listo.', 'dlg-estado');
    } catch (e) {
      if (e && e.name === 'AbortError') return; // el usuario cerró el menú
      console.error(e);
      avisar('No se pudo compartir. Usa "Descargar imagen".', 'dlg-estado');
    }
  }

  function cerrarDialogo() {
    const dlg = $('dlg');
    if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
  }

  async function copiar(texto) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        return true;
      }
    } catch (_) { /* método alternativo */ }
    const ta = document.createElement('textarea');
    ta.value = texto;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  }

  const timers = {};
  function avisar(msg, id = 'estado') {
    const el = $(id);
    el.textContent = msg;
    clearTimeout(timers[id]);
    timers[id] = setTimeout(() => { el.textContent = ''; }, 4500);
  }

  // ---------- Abrir una versión ----------
  async function abrirVersion(id, { avisarRestaurada = true } = {}) {
    if (!versiones.some((v) => v.id === id)) id = idBase();
    let r;
    try {
      r = await obtenerCatalogo(id);
    } catch (e) {
      console.error(e);
      if (id !== idBase()) {
        await abrirVersion(idBase(), { avisarRestaurada });
        avisoCarga(`No se pudo abrir la versión "${id}": ${e.message} Se muestra el catálogo base.`);
        return;
      }
      throw e;
    }
    versionActual = id;
    catalogo = r.catalogo;
    tieneBorrador = r.borrador;

    const u = new URL(location.href);
    u.searchParams.delete('dueno');
    u.searchParams.delete('v');
    history.replaceState(null, '', u);

    estadoInicial();
    const restaurada = restaurar();

    document.title = 'Presupuestos ' + negocio.nombre;
    $('mo-defecto').textContent = clp(catalogo.manoDeObraPorDefecto);

    const avisos = [];
    if (negocioBorrador) avisos.push('Los datos del negocio tienen cambios guardados solo en este dispositivo.');
    if (tieneBorrador) avisos.push('Este catálogo tiene cambios guardados solo en este dispositivo.');
    avisoCarga(avisos.join(' '));

    renderCatalogo();
    mostrarManoObra();
    mostrarMargen();
    mostrarDatosPresupuesto();
    refrescar({ persistir: false });
    renderEditor();

    if (avisarRestaurada && typeof restaurada === 'string') {
      avisar('Se recuperó el presupuesto en curso (N° ' + fmtNumero(estado.numero) + ').');
    }
  }

  // ---------- Configuración: datos del negocio ----------
  function renderEditorNegocio() {
    $('negocio-info').textContent = demoActivo
      ? 'Demo: cambia lo que quieras para probar. Al recargar la página vuelve todo a como estaba.'
      : modoNube
      ? 'Se guardan en tu cuenta y se sincronizan con tus otros equipos.'
      : negocioBorrador
      ? 'Tienes cambios guardados solo en este dispositivo. Descarga negocio.json para dejarlos en la web.'
      : 'Estos son los datos publicados en data/negocio.json.';
    $('n-nombre').value = negocio.nombre;
    $('n-subtitulo').value = negocio.subtitulo;
    $('n-logo').value = negocio.logo;
    $('n-color1').value = negocio.colorPrincipal;
    $('n-color2').value = negocio.colorAcento;
    $('n-whatsapp').value = negocio.whatsapp;
    $('n-email').value = negocio.email;
    $('n-telefono').value = negocio.telefono;
    $('n-direccion').value = negocio.direccion;
    $('n-etiqueta-mo').value = negocio.etiquetaManoDeObra;
    $('n-validez').value = String(negocio.validezDias);
    $('n-nota').value = negocio.notaCotizacion;
    $('n-aviso').value = negocio.avisoDemo;
    $('n-mostrar-margen').checked = negocio.mostrarMargenAlCliente;
    $('n-descartar').hidden = !negocioBorrador;
    $('n-error').hidden = true;
  }

  function leerEditorNegocio() {
    const errores = [];
    const v = (id) => $(id).value.trim();
    if (!v('n-nombre')) errores.push('Falta el nombre del negocio.');
    const wsp = v('n-whatsapp').replace(/[\s+()-]/g, '');
    if (wsp && !/^\d{8,15}$/.test(wsp)) errores.push('WhatsApp: escribe solo números con código de país (ej. 56912345678).');
    const email = v('n-email');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errores.push('El correo no parece válido.');
    const validez = v('n-validez');
    if (!/^\d{0,3}$/.test(validez)) errores.push('Validez: escribe un número de días (0 a 365).');
    return {
      errores,
      datos: {
        nombre: v('n-nombre'),
        subtitulo: v('n-subtitulo'),
        logo: v('n-logo'),
        colorPrincipal: $('n-color1').value,
        colorAcento: $('n-color2').value,
        whatsapp: wsp,
        email,
        telefono: v('n-telefono'),
        direccion: v('n-direccion'),
        etiquetaManoDeObra: v('n-etiqueta-mo'),
        avisoDemo: v('n-aviso'),
        notaCotizacion: v('n-nota'),
        validezDias: Math.min(parseInt(validez || '0', 10), 365),
        iva: negocio.iva,
        mostrarMargenAlCliente: $('n-mostrar-margen').checked
      }
    };
  }

  // ---------- Configuración: catálogo ----------
  function filaEditor(it) {
    const fila = document.createElement('div');
    fila.className = 'ed-fila';
    if (it.id) fila.dataset.id = it.id;
    fila.innerHTML = `
      <input class="ed-nombre" placeholder="Nombre del producto" aria-label="Nombre del producto">
      <div class="select-wrap"><select class="ed-unidad" aria-label="Unidad"></select></div>
      <div class="input-prefijo"><span aria-hidden="true">$</span><input class="ed-precio" inputmode="numeric" placeholder="0" aria-label="Precio de costo en CLP"></div>
      <button type="button" class="btn btn-sm btn-ghost btn-quitar">Quitar</button>`;
    fila.querySelector('.ed-nombre').value = it.nombre || '';
    const unidad = normalizarUnidad(it.unidad);
    const opciones = UNIDADES.includes(unidad) ? UNIDADES : [...UNIDADES, unidad]; // conserva unidades antiguas
    const sel = fila.querySelector('.ed-unidad');
    sel.replaceChildren(...opciones.map((u) => new Option(u, u, false, u === unidad)));
    fila.querySelector('.ed-precio').value = it.precio != null ? fmtMiles.format(it.precio) : '';
    return fila;
  }

  function renderEditor() {
    renderEditorNegocio();

    const e = entradaActual();
    $('editor-info').textContent = demoActivo
      ? 'Demo: agrega o cambia productos para probar. Al recargar la página vuelve todo a como estaba.'
      : modoNube
      ? 'Agrega, quita o cambia productos. Se guarda en tu cuenta y se sincroniza con tus otros equipos.'
      : tieneBorrador
        ? 'Tienes cambios guardados solo en este dispositivo. Usa "Descargar JSON" para dejarlos en la web.'
        : 'Agrega, quita o cambia productos. Los datos publicados están en data/catalogo.json.';

    $('ed-mo').value = fmtMiles.format(catalogo.manoDeObraPorDefecto);
    $('ed-margen').value = fmtPct(catalogo.margenPorDefecto);
    $('editor-items').replaceChildren(...catalogo.items.map(filaEditor));
    $('ed-error').hidden = true;
    $('ed-descartar').hidden = modoNube || e.local || !tieneBorrador;
  }

  function leerEditor() {
    const errores = [];
    const usados = new Set();
    const items = [];
    const filas = [...document.querySelectorAll('#editor-items .ed-fila')];
    for (const f of filas) if (f.dataset.id) usados.add(f.dataset.id);
    filas.forEach((f, i) => {
      f.classList.remove('invalida');
      const nombre = f.querySelector('.ed-nombre').value.trim();
      const precioTxt = f.querySelector('.ed-precio').value.trim();
      const errFila = [];
      if (!nombre) errFila.push(`Fila ${i + 1}: falta el nombre.`);
      if (precioTxt === '') errFila.push(`Fila ${i + 1}: falta el precio.`);
      else if (!/^[\d.\s]+$/.test(precioTxt)) errFila.push(`Fila ${i + 1}: el precio debe ser un entero en pesos (sin decimales ni signos).`);
      if (errFila.length) { f.classList.add('invalida'); errores.push(...errFila); return; }
      items.push({
        id: f.dataset.id || idUnico(slug(nombre), usados),
        nombre,
        precio: parseMonto(precioTxt),
        unidad: normalizarUnidad(f.querySelector('.ed-unidad').value)
      });
    });
    const margen = parseMargen($('ed-margen').value);
    if (margen.error) errores.push('Margen por defecto: ' + margen.error);
    if (!/^[\d.\s]*$/.test($('ed-mo').value.trim())) errores.push('Mano de obra por defecto: debe ser un entero en pesos.');

    return {
      errores,
      catalogo: {
        manoDeObraPorDefecto: parseMonto($('ed-mo').value),
        margenPorDefecto: margen.error ? catalogo.margenPorDefecto : margen.valor,
        items
      }
    };
  }

  function mostrarErrores(idCaja, errores) {
    const el = $(idCaja);
    if (!errores.length) { el.hidden = true; return false; }
    el.replaceChildren('Revisa lo siguiente:');
    const ul = document.createElement('ul');
    for (const e of errores) { const li = document.createElement('li'); li.textContent = e; ul.append(li); }
    el.append(ul);
    el.hidden = false;
    return true;
  }

  function guardarEditor() {
    const { errores, catalogo: nuevo } = leerEditor();
    if (mostrarErrores('ed-error', errores)) return;
    const e = entradaActual();
    if (modoNube) {
      escribirNube(nube.guardarVersion(negocioId, e.id, { nombre: e.nombre, orden: e.orden || 0, catalogo: nuevo }), 'ed-estado', 'Productos guardados.');
      return;
    }
    let ok;
    if (e.local) {
      const locales = leerLS(K_LOCALES(), {});
      locales[e.id] = { nombre: e.nombre, catalogo: nuevo };
      ok = escribirLS(K_LOCALES(), locales);
      if (ok) e.datos = nuevo;
    } else {
      const borradores = leerLS(K_BORRADORES(), {});
      borradores[e.id] = nuevo;
      ok = escribirLS(K_BORRADORES(), borradores);
    }
    if (!ok) return avisar('No se pudo guardar (almacenamiento bloqueado).', 'ed-estado');
    abrirVersion(e.id, { avisarRestaurada: false }).then(() =>
      avisar('Productos guardados en este dispositivo.', 'ed-estado'));
  }

  function descartarBorrador() {
    if (!confirm('¿Descartar los cambios de productos y volver a lo publicado en la web?')) return;
    const borradores = leerLS(K_BORRADORES(), {});
    delete borradores[versionActual];
    escribirLS(K_BORRADORES(), borradores);
    abrirVersion(versionActual, { avisarRestaurada: false }).then(() => avisar('Cambios descartados.', 'ed-estado'));
  }

  function descargarJSONArchivo(nombre, datos) {
    const blob = new Blob([JSON.stringify(datos, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function mostrarPasos(...pasos) {
    const ol = $('ed-pasos');
    ol.replaceChildren();
    for (const partes of pasos) {
      const li = document.createElement('li');
      for (const p of partes) {
        if (typeof p === 'string') li.append(p);
        else {
          const el = document.createElement(p.pre ? 'pre' : 'code');
          el.textContent = p.code;
          li.append(el);
        }
      }
      ol.append(li);
    }
    $('ed-publicar').hidden = false;
    $('ed-publicar').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  const carpetaVisible = () => decodeURIComponent(new URL('..', CARPETA).pathname.replace(/\/$/, '').split('/').slice(-1)[0]);

  function descargarCatalogo() {
    const { errores, catalogo: cat } = leerEditor();
    if (mostrarErrores('ed-error', errores)) return;
    descargarJSONArchivo('catalogo.json', cat);
    mostrarPasos(
      ['Reemplaza ', { code: `clientes/${carpetaVisible()}/data/catalogo.json` }, ' por el archivo descargado.'],
      ['Súbelo a GitHub. Así el cambio queda en todos los dispositivos del negocio y no se pierde si se borra el navegador.']
    );
    avisar('JSON descargado.', 'ed-estado');
  }

  // ---------- Eventos ----------
  function abrirConfig(abrir) {
    if (demoActivo) abrir = false;
    $('editor').hidden = !abrir;
    $('btn-config').setAttribute('aria-expanded', String(abrir));
    if (abrir) $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function nuevoPresupuesto() {
    const hayAlgo = Object.values(estado.cantidades).some((c) => c > 0) || estado.cliente || estado.referencia || estado.observaciones;
    if (hayAlgo && !confirm('¿Empezar un presupuesto nuevo? Se borrarán las cantidades y los datos del cliente actuales.')) return;
    estadoInicial();
    mostrarDatosPresupuesto();
    mostrarManoObra();
    mostrarMargen();
    refrescar();
    avisar('Presupuesto nuevo N° ' + fmtNumero(estado.numero) + '.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function enlazarEventos() {
    const cards = $('cards');

    cards.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const id = btn.closest('.card').dataset.id;
      const actual = estado.cantidades[id] || 0;
      const nueva = btn.classList.contains('mas') ? actual + 1 : actual - 1;
      estado.cantidades[id] = Math.max(0, Math.min(MAX_CANTIDAD, nueva));
      refrescar();
    });

    cards.addEventListener('input', (e) => {
      const input = e.target;
      if (input.tagName !== 'INPUT') return;
      const limpio = input.value.replace(/\D/g, '');
      if (limpio !== input.value) input.value = limpio;
      const cantidad = parseCantidad(limpio);
      if (limpio !== '' && String(cantidad) !== limpio) input.value = String(cantidad);
      estado.cantidades[input.closest('.card').dataset.id] = cantidad;
      refrescar();
    });

    cards.addEventListener('focusin', (e) => { if (e.target.tagName === 'INPUT') e.target.select(); });
    cards.addEventListener('focusout', (e) => {
      if (e.target.tagName === 'INPUT') e.target.value = String(estado.cantidades[e.target.closest('.card').dataset.id] || 0);
    });

    cards.addEventListener('keydown', (e) => {
      if (e.target.tagName !== 'INPUT' || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const id = e.target.closest('.card').dataset.id;
      const actual = estado.cantidades[id] || 0;
      estado.cantidades[id] = Math.max(0, Math.min(MAX_CANTIDAD, actual + (e.key === 'ArrowUp' ? 1 : -1)));
      e.target.value = String(estado.cantidades[id]);
      refrescar();
    });

    // Datos del presupuesto
    for (const [id, campo] of [['p-cliente', 'cliente'], ['p-referencia', 'referencia'], ['p-obs', 'observaciones']]) {
      $(id).addEventListener('input', (e) => { estado[campo] = e.target.value; guardar(); });
    }
    const num = $('p-numero');
    num.addEventListener('input', () => {
      const limpio = num.value.replace(/\D/g, '');
      if (limpio !== num.value) num.value = limpio;
      estado.numero = parseNumero(limpio);
      guardar();
    });
    num.addEventListener('blur', () => { num.value = fmtNumero(estado.numero); });
    $('btn-nuevo').addEventListener('click', nuevoPresupuesto);

    // Mano de obra y margen
    const mo = $('mano-obra');
    mo.addEventListener('focus', () => { mo.value = String(estado.manoObra); mo.select(); });
    mo.addEventListener('input', () => {
      const limpio = mo.value.replace(/\D/g, '');
      if (limpio !== mo.value) mo.value = limpio;
      estado.manoObra = parseMonto(limpio);
      refrescar();
    });
    mo.addEventListener('blur', mostrarManoObra);

    const mg = $('margen');
    mg.addEventListener('input', () => {
      const res = parseMargen(mg.value);
      const err = $('err-margen');
      if (res.error) {
        err.textContent = res.error;
        err.hidden = false;
        mg.parentElement.classList.add('invalido');
        if (res.valor !== null) { estado.margen = res.valor; refrescar(); }
        return;
      }
      err.hidden = true;
      mg.parentElement.classList.remove('invalido');
      estado.margen = res.valor;
      refrescar();
    });
    mg.addEventListener('blur', mostrarMargen);

    $('btn-defecto').addEventListener('click', () => {
      estado.manoObra = catalogo.manoDeObraPorDefecto;
      estado.margen = catalogo.margenPorDefecto;
      mostrarManoObra();
      mostrarMargen();
      refrescar();
      avisar('Valores por defecto restaurados.');
    });

    $('btn-limpiar').addEventListener('click', () => {
      for (const it of catalogo.items) estado.cantidades[it.id] = 0;
      refrescar();
      avisar('Cantidades en cero.');
    });

    // Compartir
    $('btn-compartir').addEventListener('click', abrirVistaPrevia);
    $('btn-compartir-barra').addEventListener('click', abrirVistaPrevia);
    $('btn-copiar').addEventListener('click', async () => {
      const ok = await copiar(textoResumen());
      avisar(ok ? 'Texto copiado. Pégalo en WhatsApp o en un correo.' : 'No se pudo copiar.');
    });
    $('dlg-compartir').addEventListener('click', compartirImagen);
    $('dlg-cerrar').addEventListener('click', cerrarDialogo);
    $('dlg').addEventListener('click', (e) => { if (e.target === $('dlg')) cerrarDialogo(); });
    $('dlg-imprimir').addEventListener('click', () => window.print());


    // Configuración
    $('btn-config').addEventListener('click', () => abrirConfig($('editor').hidden));
    $('btn-config-cerrar').addEventListener('click', () => { abrirConfig(false); window.scrollTo({ top: 0, behavior: 'smooth' }); });

    $('n-guardar').addEventListener('click', () => {
      const { errores, datos } = leerEditorNegocio();
      if (mostrarErrores('n-error', errores)) return;
      if (modoNube) {
        escribirNube(nube.guardarDatos(negocioId, datos), 'n-estado', 'Datos del negocio guardados.');
        return;
      }
      if (!escribirLS(K_NEGOCIO(), datos)) return avisar('No se pudo guardar (almacenamiento bloqueado).', 'n-estado');
      negocio = normalizarNegocio(datos);
      negocioBorrador = true;
      aplicarNegocio();
      abrirVersion(versionActual, { avisarRestaurada: false }).then(() =>
        avisar('Datos guardados en este dispositivo.', 'n-estado'));
    });
    $('n-descargar').addEventListener('click', () => {
      const { errores, datos } = leerEditorNegocio();
      if (mostrarErrores('n-error', errores)) return;
      descargarJSONArchivo('negocio.json', datos);
      mostrarPasos(
        ['Reemplaza ', { code: `clientes/${carpetaVisible()}/data/negocio.json` }, ' por el archivo descargado.'],
        ['Si usas un logo de imagen, súbelo a ', { code: `clientes/${carpetaVisible()}/` }, '.'],
        ['Súbelo a GitHub. Así queda igual en todos los dispositivos del negocio.']
      );
      avisar('negocio.json descargado.', 'n-estado');
    });
    $('n-descartar').addEventListener('click', async () => {
      if (!confirm('¿Descartar los cambios de los datos del negocio y volver a lo publicado?')) return;
      borrarLS(K_NEGOCIO());
      await cargarNegocio();
      aplicarNegocio();
      await abrirVersion(versionActual, { avisarRestaurada: false });
      avisar('Cambios descartados.', 'n-estado');
    });

    $('editor-items').addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-quitar');
      if (btn) btn.closest('.ed-fila').remove();
    });
    $('editor-items').addEventListener('input', () => { $('ed-estado').textContent = 'Hay cambios sin guardar.'; });
    $('ed-agregar').addEventListener('click', () => {
      const fila = filaEditor({ unidad: 'unidad' });
      $('editor-items').append(fila);
      fila.querySelector('.ed-nombre').focus();
    });
    $('ed-guardar').addEventListener('click', guardarEditor);
    $('ed-descargar').addEventListener('click', descargarCatalogo);
    $('ed-descartar').addEventListener('click', descartarBorrador);
    $('ed-importar').addEventListener('change', importarCatalogo);
  }

  /** Carga un catalogo.json en el editor (no se guarda hasta presionar "Guardar catálogo"). */
  async function importarCatalogo(ev) {
    const archivo = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!archivo) return;
    try {
      const datos = JSON.parse(await archivo.text());
      if (datos && datos.hereda) throw new Error('Ese archivo es una subversión. Importa un catálogo completo (catalogo.json).');
      const cat = normalizarCatalogo(datos);
      if (!cat.items.length) throw new Error('El archivo no tiene productos.');
      $('editor-items').replaceChildren(...cat.items.map(filaEditor));
      if (datos.manoDeObraPorDefecto != null) $('ed-mo').value = fmtMiles.format(cat.manoDeObraPorDefecto);
      if (datos.margenPorDefecto != null) $('ed-margen').value = fmtPct(cat.margenPorDefecto);
      $('ed-error').hidden = true;
      $('ed-estado').textContent = `Se cargaron ${cat.items.length} productos. Revisa y presiona "Guardar productos".`;
    } catch (e) {
      mostrarErrores('ed-error', [e instanceof SyntaxError ? 'El archivo no es un JSON válido.' : e.message]);
    }
  }

  /**
   * Escritura en la nube: la app se actualiza al instante (Firestore aplica el cambio
   * localmente) y se sube a internet cuando hay conexión.
   */
  let ultimaEscrituraPropia = 0;
  function escribirNube(promesa, idEstado, msgOk) {
    ultimaEscrituraPropia = Date.now();
    const enLinea = navigator.onLine !== false;
    avisar(enLinea ? msgOk : msgOk + ' Se subirá cuando vuelva internet.', idEstado);
    promesa.catch((e) => {
      console.error(e);
      avisar('No se pudo guardar: ' + nube.mensajeError(e), idEstado);
    });
  }

  // ---------- App instalable ----------
  function registrarServiceWorker() {
    const seguro = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
    if (!('serviceWorker' in navigator) || !seguro || !document.querySelector('link[rel="manifest"]')) return;
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin conexión:', e));
  }

  // ---------- Inicio ----------
  async function iniciar() {
    document.body.insertAdjacentHTML('afterbegin', PLANTILLA);
    document.body.classList.toggle('modo-nube', modoNube);
    if (modoNube) return iniciarNube();
    $('btn-config').hidden = false;
    try {
      await cargarNegocio();
      aplicarNegocio();
      versiones = await cargarVersiones();
      enlazarEventos();
      await abrirVersion(idBase());
      $('layout').hidden = false;
      $('barra-total').hidden = false;
      if (abrirConfigAlInicio) abrirConfig(true);
      registrarServiceWorker();
    } catch (e) {
      console.error(e);
      const local = location.protocol === 'file:';
      avisoCarga(local
        ? 'No se pueden leer los datos al abrir el archivo directamente. Publica la carpeta en GitHub Pages o usa un servidor local (python3 -m http.server).'
        : 'No se pudo cargar la app: ' + e.message);
      $('aviso-carga').classList.add('error-carga');
    }
  }

  // ---------- Modo nube: sesión, negocios y administración ----------
  async function iniciarNube() {
    try {
      const r = await fetch(NUBE_CONFIG, { cache: 'no-cache' });
      if (!r.ok) throw new Error('No se encontró ' + NUBE_CONFIG.pathname.split('/').pop());
      nubeCfg = await r.json();
      const f = nubeCfg.firebase || {};
      if (!f.apiKey || /PEGAR|TU_/i.test(f.apiKey + f.projectId)) {
        avisoCarga('Falta conectar la app con Firebase: completa app/nube.json siguiendo CONFIGURAR-NUBE.md.');
        $('aviso-carga').classList.add('error-carga');
        return;
      }
      const urlNube = new URL('nube.js', SCRIPT.src);
      urlNube.search = new URL(SCRIPT.src).search; // misma versión que app.js
      const mod = await import(urlNube.toString());
      nube = { ...mod.conectar(nubeCfg), mensajeError: mod.mensajeError };
    } catch (e) {
      console.error(e);
      avisoCarga('No se pudo iniciar la app: ' + (e.message || e) + (navigator.onLine === false ? ' (sin conexión)' : ''));
      $('aviso-carga').classList.add('error-carga');
      return;
    }
    enlazarEventos();
    enlazarEventosNube();
    registrarServiceWorker();
    nube.alCambiarSesion(alCambiarSesion);
  }

  function ocultarApp() {
    if (cancelarEscucha) { cancelarEscucha(); cancelarEscucha = null; }
    docNegocio = null;
    negocioId = null;
    for (const id of ['layout', 'barra-total', 'editor', 'admin', 'btn-config', 'btn-admin', 'btn-salir', 'selector-negocio']) $(id).hidden = true;
    $('aviso-demo').hidden = true;
    avisoCarga('');
  }

  async function alCambiarSesion(user) {
    usuario = user;
    ocultarApp();
    if (!user) {
      document.title = 'Presupuestos · Ingresar';
      $('empresa').textContent = 'Presupuestos';
      $('subtitulo').textContent = '';
      $('logo').textContent = '🧾';
      $('pie').textContent = '';
      $('login').hidden = false;
      $('l-clave').value = '';
      return;
    }
    $('login').hidden = true;
    $('btn-salir').hidden = false;
    const admins = (nubeCfg.admins || []).map((x) => String(x).toLowerCase());
    esAdmin = admins.includes(String(user.email || '').toLowerCase());
    $('btn-admin').hidden = !esAdmin;
    $('empresa').textContent = 'Cargando…';
    try {
      negociosDisponibles = await nube.listarNegocios(user.uid, esAdmin);
    } catch (e) {
      console.error(e);
      avisoCarga('No se pudieron cargar tus negocios: ' + nube.mensajeError(e));
      return;
    }
    renderSelectorNegocio();
    if (!negociosDisponibles.length) {
      $('empresa').textContent = 'Presupuestos';
      if (esAdmin) abrirAdmin();
      else avisoCarga('Tu cuenta todavía no tiene un negocio asignado. Pídele al administrador que lo cree.');
      return;
    }
    // Un dueño no puede abrir negocios pausados (el administrador sí).
    const abribles = esAdmin ? negociosDisponibles : negociosDisponibles.filter((n) => !n.pausado);
    if (!abribles.length) {
      mostrarPausado();
      return;
    }
    const ultimo = leerLS(K_ULTIMO_NEGOCIO, null);
    abrirNegocio(abribles.some((n) => n.id === ultimo) ? ultimo : abribles[0].id);
  }

  function mostrarPausado() {
    ocultarApp();
    $('btn-salir').hidden = false;
    $('empresa').textContent = 'Presupuestos';
    avisoCarga('Tu cuenta está pausada. Para seguir usando la app, contacta a quien te la entregó.');
    $('aviso-carga').classList.add('error-carga');
  }

  function renderSelectorNegocio() {
    $('selector-negocio').hidden = negociosDisponibles.length < 2;
    $('sel-negocio').replaceChildren(...negociosDisponibles.map((n) => {
      const o = new Option(n.nombre, n.id);
      o.selected = n.id === negocioId;
      return o;
    }));
  }

  function abrirNegocio(id) {
    if (cancelarEscucha) cancelarEscucha();
    const cambio = id !== negocioId;
    negocioId = id;
    docNegocio = null;
    PREFIJO = 'cotizador:nube:' + id;
    escribirLS(K_ULTIMO_NEGOCIO, id);
    if (cambio) versionActual = null;
    renderSelectorNegocio();
    $('admin').hidden = true;
    let primera = true;
    cancelarEscucha = nube.escucharNegocio(id, async (data, meta) => {
      docNegocio = data;
      negocio = normalizarNegocio(data.datos);
      negocioBorrador = false;
      versiones = Object.entries(data.versiones || {})
        .filter(([, v]) => v && v.catalogo)
        .map(([vid, v]) => ({ id: vid, nombre: String(v.nombre || vid), orden: Number(v.orden) || 0, datos: v.catalogo, nube: true }))
        .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'));
      if (!versiones.length) versiones = [{ id: 'base', nombre: 'Catálogo base', orden: 0, datos: { items: [] }, nube: true }];
      // Solo se avisa si el cambio vino de otro equipo (no de un guardado propio).
      const propio = meta.pendiente || Date.now() - ultimaEscrituraPropia < 3000;
      const editando = !propio && !$('editor').hidden && $('editor').contains(document.activeElement);
      aplicarNegocio();
      await abrirVersion(idBase(), { avisarRestaurada: primera });
      if (primera) {
        primera = false;
        $('layout').hidden = false;
        $('barra-total').hidden = false;
        $('btn-config').hidden = false;
        if (abrirConfigAlInicio) abrirConfig(true);
      } else if (editando) {
        avisar('Se actualizaron los datos con un cambio hecho desde otro equipo.', 'ed-estado');
      }
    }, (e) => {
      console.error(e);
      // Si el administrador lo pausa o lo elimina mientras el dueño lo está usando.
      if (!esAdmin && (e.code === 'permission-denied' || /no existe/.test(e.message || ''))) {
        if (e.code === 'permission-denied') { mostrarPausado(); return; }
      }
      avisoCarga('No se pudo abrir el negocio: ' + nube.mensajeError(e));
      $('aviso-carga').classList.add('error-carga');
    });
  }

  // --- Administración ---
  const NEGOCIO_NUEVO = {
    subtitulo: 'Rubro o especialidad',
    logo: '🏷️',
    colorPrincipal: '#1f5f8b',
    colorAcento: '#e08a00',
    whatsapp: '', email: '', telefono: '', direccion: '',
    etiquetaManoDeObra: 'Mano de obra / instalación',
    avisoDemo: '',
    notaCotizacion: 'Sujeto a visita técnica.',
    validezDias: 15,
    iva: 0.19,
    mostrarMargenAlCliente: false
  };
  const CATALOGO_NUEVO = {
    manoDeObraPorDefecto: 100000,
    margenPorDefecto: 20,
    items: [
      { id: 'producto-1', nombre: 'Producto de ejemplo 1', precio: 50000, unidad: 'unidad' },
      { id: 'producto-2', nombre: 'Producto de ejemplo 2', precio: 25000, unidad: 'unidad' },
      { id: 'material-metro', nombre: 'Material por metro', precio: 2000, unidad: 'metro' }
    ]
  };

  function abrirAdmin() {
    $('admin').hidden = false;
    renderAdminLista();
    $('admin').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderAdminLista() {
    const cont = $('admin-lista');
    cont.replaceChildren();
    if (!negociosDisponibles.length) {
      cont.innerHTML = '<p class="vacio">Todavía no hay negocios. Crea el primero abajo.</p>';
      return;
    }
    for (const n of negociosDisponibles) {
      const fila = document.createElement('div');
      fila.className = 'admin-fila';
      fila.classList.toggle('pausado', n.pausado);
      const info = document.createElement('div');
      const nom = document.createElement('strong');
      nom.textContent = n.nombre;
      if (n.pausado) {
        const et = document.createElement('span');
        et.className = 'etiqueta-pausado';
        et.textContent = 'Pausado';
        nom.append(' ', et);
      }
      const mail = document.createElement('small');
      mail.textContent = n.duenoEmail || '';
      info.append(nom, mail);

      const acciones = document.createElement('div');
      acciones.className = 'admin-acciones';
      const boton = (texto, clase, alHacerClic) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm ' + clase;
        b.textContent = texto;
        b.addEventListener('click', alHacerClic);
        acciones.append(b);
        return b;
      };
      const abrir = boton(n.id === negocioId ? 'Abierto' : 'Abrir', '', () => abrirNegocio(n.id));
      abrir.disabled = n.id === negocioId;
      boton(n.pausado ? 'Reactivar' : 'Pausar', 'btn-ghost', () => pausarNegocio(n));
      boton('Eliminar', 'btn-ghost btn-peligro', () => eliminarNegocio(n));
      fila.append(info, acciones);
      cont.append(fila);
    }
  }

  async function recargarListaAdmin() {
    negociosDisponibles = await nube.listarNegocios(usuario.uid, true);
    renderSelectorNegocio();
    renderAdminLista();
  }

  async function pausarNegocio(n) {
    const pausar = !n.pausado;
    const ok = await confirmar(pausar ? {
      titulo: `¿Pausar "${n.nombre}"?`,
      mensaje: `El dueño (${n.duenoEmail || 'sin correo'}) no podrá usar la app hasta que lo reactives. Sus productos y datos quedan guardados.`,
      boton: 'Pausar negocio'
    } : {
      titulo: `¿Reactivar "${n.nombre}"?`,
      mensaje: 'El dueño podrá volver a usar la app con todos sus datos.',
      boton: 'Reactivar negocio'
    });
    if (!ok) return;
    try {
      await nube.pausarNegocio(n.id, pausar);
      await recargarListaAdmin();
      avisar(pausar ? `"${n.nombre}" quedó pausado.` : `"${n.nombre}" está activo de nuevo.`, 'admin-estado');
    } catch (e) {
      console.error(e);
      avisar('No se pudo cambiar: ' + nube.mensajeError(e), 'admin-estado');
    }
  }

  async function eliminarNegocio(n) {
    const ok = await confirmar({
      titulo: `¿Eliminar "${n.nombre}"?`,
      mensaje: 'Se borran para siempre sus productos, precios y datos del negocio. No se puede deshacer. Si solo dejó de pagar, mejor usa "Pausar".',
      boton: 'Eliminar para siempre',
      peligro: true,
      escribir: n.nombre
    });
    if (!ok) return;
    try {
      if (n.id === negocioId) {
        if (cancelarEscucha) { cancelarEscucha(); cancelarEscucha = null; }
        negocioId = null;
        docNegocio = null;
        for (const id of ['layout', 'barra-total', 'editor', 'btn-config']) $(id).hidden = true;
        $('empresa').textContent = 'Presupuestos';
      }
      await nube.eliminarNegocio(n.id);
      await recargarListaAdmin();
      avisar(`"${n.nombre}" fue eliminado. Su cuenta de acceso sigue existiendo; puedes borrarla en Firebase → Authentication.`, 'admin-estado');
    } catch (e) {
      console.error(e);
      avisar('No se pudo eliminar: ' + nube.mensajeError(e), 'admin-estado');
    }
  }

  /**
   * Ventana de confirmación. Con "escribir", hay que tipear ese texto exacto para habilitar el botón.
   * Devuelve una promesa con true (confirmó) o false (canceló).
   */
  function confirmar({ titulo, mensaje, boton, peligro = false, escribir = '' }) {
    return new Promise((resolver) => {
      const dlg = $('confirmar');
      const aceptar = $('conf-aceptar');
      const campo = $('conf-texto');
      $('conf-titulo').textContent = titulo;
      $('conf-mensaje').textContent = mensaje;
      aceptar.textContent = boton;
      aceptar.classList.toggle('btn-peligro-fuerte', peligro);
      aceptar.classList.toggle('btn-primary', !peligro);
      $('conf-campo').hidden = !escribir;
      $('conf-etiqueta').textContent = escribir ? `Para confirmar, escribe el nombre del negocio: ${escribir}` : '';
      campo.value = '';
      const normalizar = (t) => t.trim().toLowerCase();
      const revisar = () => { aceptar.disabled = !!escribir && normalizar(campo.value) !== normalizar(escribir); };
      revisar();
      campo.oninput = revisar;
      let respondido = false;
      const terminar = (valor) => {
        if (respondido) return;
        respondido = true;
        if (dlg.open) dlg.close();
        resolver(valor);
      };
      $('conf-cancelar').onclick = () => terminar(false);
      $('conf-form').onsubmit = (e) => { e.preventDefault(); if (!aceptar.disabled) terminar(true); };
      dlg.onclose = () => terminar(false);
      dlg.oncancel = () => terminar(false);
      dlg.showModal();
      (escribir ? campo : $('conf-cancelar')).focus();
    });
  }

  function claveSugerida() {
    const letras = 'abcdefghjkmnpqrstuvwxyz';
    let c = '';
    const r = new Uint32Array(8);
    crypto.getRandomValues(r);
    for (let i = 0; i < 6; i++) c += letras[r[i] % letras.length];
    return c + (r[6] % 90 + 10);
  }

  function enlazarEventosNube() {
    $('form-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('l-email').value.trim();
      const clave = $('l-clave').value;
      $('l-error').hidden = true;
      if (!email || !clave) { $('l-error').textContent = 'Escribe tu correo y tu contraseña.'; $('l-error').hidden = false; return; }
      $('l-entrar').disabled = true;
      $('l-entrar').textContent = 'Entrando…';
      try {
        await nube.entrar(email, clave);
      } catch (err) {
        $('l-error').textContent = nube.mensajeError(err);
        $('l-error').hidden = false;
      } finally {
        $('l-entrar').disabled = false;
        $('l-entrar').textContent = 'Entrar';
      }
    });
    $('l-olvido').addEventListener('click', async () => {
      const email = $('l-email').value.trim();
      $('l-error').hidden = true;
      if (!email) { $('l-error').textContent = 'Escribe tu correo arriba y vuelve a presionar.'; $('l-error').hidden = false; return; }
      try {
        await nube.recuperarClave(email);
        avisar('Si el correo tiene cuenta, te llegará un enlace para crear una contraseña nueva (revisa spam).', 'l-estado');
      } catch (err) {
        $('l-error').textContent = nube.mensajeError(err);
        $('l-error').hidden = false;
      }
    });
    $('btn-salir').addEventListener('click', async () => {
      if (!confirm('¿Cerrar sesión en este equipo?')) return;
      await nube.salir();
    });
    $('sel-negocio').addEventListener('change', (e) => abrirNegocio(e.target.value));
    $('btn-admin').addEventListener('click', () => ($('admin').hidden ? abrirAdmin() : ($('admin').hidden = true)));
    $('admin-cerrar').addEventListener('click', () => { $('admin').hidden = true; });

    $('c-clave').value = claveSugerida();
    let creado = null;
    $('form-crear').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nombre = $('c-nombre').value.trim();
      const email = $('c-email').value.trim();
      const clave = $('c-clave').value.trim();
      const errores = [];
      if (!nombre) errores.push('Falta el nombre del negocio.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errores.push('El correo del dueño no es válido.');
      if (clave.length < 6) errores.push('La contraseña debe tener al menos 6 caracteres.');
      if (mostrarErrores('c-error', errores)) return;
      $('c-crear').disabled = true;
      $('c-crear').textContent = 'Creando…';
      try {
        const id = await nube.crearNegocio({ nombre, email, clave, datos: { ...NEGOCIO_NUEVO }, catalogo: CATALOGO_NUEVO });
        creado = id;
        negociosDisponibles = await nube.listarNegocios(usuario.uid, true);
        renderSelectorNegocio();
        renderAdminLista();
        const enlace = new URL('./', location.href).toString();
        $('c-acceso').textContent = [
          `App de presupuestos — ${nombre}`,
          `Enlace: ${enlace}`,
          `Correo: ${email}`,
          `Contraseña: ${clave}`,
          '',
          'Ábrelo en el celular, ingresa y luego instálalo:',
          'Android: menú ⋮ → Instalar app. iPhone: Compartir → Agregar a inicio.',
          'Para cambiar la contraseña: en la pantalla de ingreso, "¿Olvidaste tu contraseña?".'
        ].join('\n');
        $('c-resultado').hidden = false;
        $('form-crear').reset();
        $('c-clave').value = claveSugerida();
      } catch (err) {
        console.error(err);
        mostrarErrores('c-error', [nube.mensajeError(err)]);
      } finally {
        $('c-crear').disabled = false;
        $('c-crear').textContent = 'Crear negocio';
      }
    });
    $('c-copiar').addEventListener('click', async () => {
      const ok = await copiar($('c-acceso').textContent);
      $('c-copiar').textContent = ok ? '¡Copiado!' : 'No se pudo copiar';
      setTimeout(() => { $('c-copiar').textContent = 'Copiar datos de acceso'; }, 2000);
    });
    $('c-abrir').addEventListener('click', () => {
      if (!creado) return;
      abrirNegocio(creado);
      abrirConfig(true);
    });
  }

  iniciar();
})();
