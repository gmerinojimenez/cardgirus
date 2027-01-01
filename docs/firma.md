# Firmar el instalador con SignPath

SignPath Foundation firma gratis proyectos de código abierto. Sin firma, Smart App Control puede bloquear
`Resucicleta-Setup.exe`.

## 1. Publicar el instalador sin firmar

SignPath exige que el programa ya esté publicado en la forma en que se va a firmar:

```
git tag setup-v1.1.0
git push origin setup-v1.1.0
```

## 2. Solicitarlo

1. Activa la verificación en dos pasos en GitHub: es obligatoria.
2. Rellena el formulario de <https://signpath.org/apply>. Datos útiles:
   - Repositorio: `https://github.com/gmerinojimenez/resucicleta`. Licencia: MIT.
   - Descarga: `https://github.com/gmerinojimenez/resucicleta#install`
   - Política de firma: `https://github.com/gmerinojimenez/resucicleta/blob/main/CODE_SIGNING.md`
   - Privacidad: `https://github.com/gmerinojimenez/resucicleta/blob/main/PRIVACY.md`
   - Descripción: *Training application for discontinued Cardgirus exercise bikes connected through a serial port. It
     replaces the original software, which no longer exists. Independent project, not affiliated with the makers.*

El formulario exige pruebas de **reputación**: artículos, descargas, conversaciones en foros… Conviene esperar a tenerlas,
porque sin ellas lo normal es que lo rechacen. También pide que la página de descarga mencione a SignPath: añádelo al
README justo antes de enviarlo.

## 3. Configurarlo cuando lo acepten

En SignPath:

1. Crea el proyecto con el identificador `resucicleta` y vincula el sistema de compilación *GitHub.com*.
2. Pega [`setup/signpath.xml`](../setup/signpath.xml) como configuración del artefacto.
3. Comprueba que la política de firma se llama `release-signing` y que tú eres quien aprueba.

En GitHub, en *Settings → Secrets and variables → Actions*:

- Secreto `SIGNPATH_API_TOKEN`: el token de SignPath, de un usuario que pueda enviar solicitudes.
- Variable `SIGNPATH_ORGANIZATION_ID`: el identificador de la organización. Al definirla se activa la firma.

## 4. Publicar el instalador firmado

1. En el README, cambia el enlace a `setup-v1.1.1` y quita el aviso de que no está firmado. En `CODE_SIGNING.md`, quita
   el estado de la solicitud.
2. Sube el tag `setup-v1.1.1`.
3. Aprueba la firma en SignPath: el workflow espera hasta cinco horas.
4. Prueba la descarga en un Windows con Smart App Control activado.
