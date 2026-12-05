# opencode-desktop-prompt-enhancer — Rune

[English](README.md) | [简体中文](README.zh.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Español** | [Français](README.fr.md)

Plugin para OpenCode **Rune** (el cliente de escritorio nativo en Rust): convierte un borrador tosco del composer de la sesión en un prompt más claro y ejecutable usando el **modelo actual**.

Es un port a JavaScript del plugin de escritorio de Electron
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
para el sistema de plugins de escritorio de Rune. Usa las API de borrador del composer añadidas en el contrato de plugin 1.14 (`Composer:Text` / `Composer:SetText`) y apunta al contrato **1.15**.

## Capturas

**1. Activar el plugin** — la primera vez que Rune descubre el plugin (o después de que cambien sus archivos), pide confianza. Pulsa **Enable**:

![Activar el plugin](docs/images/trust-dialog.png)

**2. Escribir un borrador** — escribe un borrador tosco en el composer de la sesión. Encima aparecen las píldoras **Enhance**, **Enhance 2** y **Undo**:

![Borrador y píldoras](docs/images/composer-pills.png)

**3. Mejorar** — pulsa **Enhance** (o ejecuta `/enhance`). El borrador se reescribe en el mismo sitio como un prompt estructurado y un toast de éxito ofrece **Undo**:

![Mejorado](docs/images/enhanced.png)

**4. Deshacer** — pulsa **Undo** (o el botón del toast, o `/enhance-undo`) para restaurar el borrador original:

![Deshacer](docs/images/undo.png)

## Funciones

- **Dos estilos de reescritura**:
  - **Enhance** (`/enhance`, la píldora **Enhance**): el borrador se convierte en un prompt de cuatro secciones — `## Goal` / `## Context` / `## Constraints` / `## Output Requirements`.
  - **Enhance 2** (`/enhance2`, la píldora **Enhance 2**): el borrador se convierte en un prompt guiado — `## Goal` / `## Context` / `## Done Looks Like` / `## Avoid` / `## Check Your Work` — y termina con una instrucción para que el agente destinatario haga hasta cinco preguntas de aclaración antes de empezar.
- **Modelo actual**: la reescritura usa el modelo seleccionado en el composer, incluida su variante. En el primer uso, mientras los catálogos de modelos aún cargan, el plugin espera y reintenta una petición rechazada en lugar de fallar.
- **Reemplazo automático**: el resultado se escribe directamente en el composer — sin vista previa ni diálogo de confirmación. ¿Te arrepientes? Usa **Undo** en el toast, la píldora **Undo** o `/enhance-undo` (la mejora más reciente por sesión).
- **Vinculación a la sesión**: una ejecución queda ligada a la sesión en la que empezó. Si cambias de sesión mientras se ejecuta, el resultado se retiene y se entrega cuando vuelves a la sesión original; nunca se escribe en el borrador de otra sesión.
- **Control de idioma**: `/enhance-lang auto|zh|en` elige el idioma del prompt reescrito — `auto` sigue el idioma dominante del borrador (por defecto), `zh` fuerza chino simplificado y `en` fuerza inglés. La elección se guarda.
- **Informes de error**: los fallos muestran la causa concreta — los errores del servidor tal cual, y los errores de conexión (tiempos de espera, reinicios, fallos de DNS) como una causa en lenguaje llano, conservando el error original como detalle.
- Borrador vacío → toast de guía (no un error); sin modelo actual o resultado vacío → toast y el borrador queda intacto. Ambos comandos se deshabilitan mientras se genera.
- **Nunca envía automáticamente** — el envío sigue siendo tuyo.

## Requisitos

- Cliente de escritorio OpenCode **Rune** con contrato de plugin **1.15** (las API de borrador del composer requieren 1.14 o superior).
- El servidor de OpenCode debe exponer `POST /api/experimental/generate/text`.

## Instalación

### Opción 1: carpeta de plugins del usuario (recomendada)

Copia esta carpeta al directorio de plugins del usuario de Rune:

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

En Windows la ruta completa suele ser:

```text
C:\Users\<you>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

Reinicia Rune. El primer arranque muestra un aviso de confianza único para plugins de terceros; elige **Enable**. Después el plugin aparece en Settings → Plugins.

> Nota: el directorio de datos de escritorio de Rune es `%APPDATA%\rune-opencode`. No es el directorio de datos del CLI de OpenCode (`~/.local/share/opencode`).

### Opción 2: carpeta de desarrollo

Inicia Rune con `--plugin-dir` apuntando a esta carpeta. Los plugins de desarrollo se cargan sin el aviso de confianza:

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

Añade `--plugin-hot` para recargar al guardar.

## Cómo funciona

El plugin es un único window half de JavaScript (`init.js`) más dos catálogos de mensajes. Al pulsar **Enhance** / **Enhance 2**:

1. `Composer:Text()` lee el borrador; si está vacío → toast de guía.
2. `Composer:Model()` resuelve el modelo actual (id, provider, variante); mientras los catálogos aún cargan el plugin espera, y el modelo del registro de la sesión se usa como respaldo validado.
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` reescribe el borrador con un prompt estructurado fijo para el estilo elegido. Rune devuelve la carga envuelta como `{ data = { text } }`; el plugin también acepta una respuesta `{ text }` sin envolver. Una respuesta "Model not found" se reintenta unas cuantas veces mientras se estabiliza el catálogo del servidor.
4. Una guarda de sesión compara la sesión enrutada antes y después de la llamada. Si cambió, el resultado se retiene y se entrega al volver mediante `Sessions.RoutedChanged`.
5. `Composer:SetText()` escribe el resultado; la escritura se confirma antes del toast de éxito, y el toast ofrece **Undo**, que restaura el original guardado con `Composer:SetText()` de nuevo.

Consulta [docs/MIGRATION.md](docs/MIGRATION.md) para el mapeo completo de API Electron → Rune y el diseño de entrega entre sesiones.

## Licencia

MIT — consulta [LICENSE](LICENSE).