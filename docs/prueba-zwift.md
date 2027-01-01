# Prueba de la Cardgirus con Zwift

Función experimental, en la rama `zwift-direct-connect`. Se activa en **Mis datos > Conectar con Zwift** o con los
lanzadores `Cardgirus-Zwift*.cmd`, que la activan solo para esa ejecución. La aplicación se presenta en la red local como un rodillo
inteligente (protocolo «Direct Connect» de Wahoo): envía a Zwift vatios, cadencia y pulso, y recibe la pendiente o los
vatios objetivo para mover el freno.

**Qué queremos averiguar:** si Zwift encuentra la bici, si recibe los datos y si controla el freno. En
Windows 11, con la bici simulada y Zwift en el mismo PC, **A1, A2 y A3 funcionan** (2 de enero de 2027). Las cuestas y el modo
ERG (A4 a A6) solo se han probado con un cliente de prueba, porque rodar en Zwift exige suscripción. **Falta la bici real.**

## 1. Preparación

Necesitas un PC con Windows 10/11, conectado a la red (wifi o cable) aunque Zwift esté en el mismo PC, y Zwift instalado
con tu cuenta. Deja el Bluetooth del PC encendido: hay indicios de que Zwift lo exige incluso para conexiones por red.

Descarga la rama:

```bash
git clone -b zwift-direct-connect https://github.com/gmerinojimenez/cardgirus.git
```

Sin git: en GitHub elige la rama `zwift-direct-connect` y **Code > Download ZIP**. Antes de descomprimirlo, clic derecho
en el ZIP > Propiedades > **Desbloquear**, si aparece.

Comprobación opcional, desde la carpeta del proyecto. Debe terminar en `ALL PASSED`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File app\test.ps1
```

## 2. Prueba A: bici simulada

Empieza por aquí: no hace falta la bici y separa los problemas de Zwift de los del cable.

1. Cierra Cardgirus si estaba abierto (icono junto al reloj > Salir).
2. Doble clic en **`Cardgirus-Zwift-sim.cmd`**. Si Windows pregunta por el cortafuegos, permite solo **redes privadas**.
3. Abre en el navegador <http://localhost:8733/zwift>. Es la página de diagnóstico y se actualiza sola. En `Network`
   debe aparecer la dirección IP del PC.
4. Abre Zwift y ve a la pantalla de emparejar dispositivos.
5. En **Power Source** (fuente de potencia) busca **Cardgirus** y selecciónala. Comprueba que también quede en
   **Controllable / Resistance** (resistencia) y en **Cadence** (cadencia).
6. Empieza a rodar. La bici simulada pedalea siempre a unas 88 rpm.

| Comprobación | Qué debe pasar | ¿Bien? |
|---|---|---|
| A1. Zwift encuentra la bici | Aparece «Cardgirus» en la lista | |
| A2. Conexión | En la página, `Connected apps` muestra una dirección | |
| A3. Datos | Zwift marca unas 88 rpm y los mismos vatios que `Sent to Zwift`, aproximadamente | |
| A4. Pendiente | `Last order` cambia (`slope 3.00 %`) al subir y bajar | |
| A5. Freno | `Brake setting` y los vatios suben cuesta arriba | |
| A6. Modo ERG | En un entrenamiento estructurado, `Last order` dice `hold 150 W` y los vatios se acercan | |

Si A1 falla, prueba la sección 4 antes de seguir.

## 3. Prueba B: bici real

1. Sal de la versión simulada (icono junto al reloj > Salir) y conecta la bici.
2. Doble clic en **`Cardgirus-Zwift.cmd`**. La página de diagnóstico debe decir `Bike connected: yes`.
3. Empareja en Zwift igual que antes y sal a rodar **por una ruta llana**, suave.

| Comprobación | Qué debe pasar | ¿Bien? |
|---|---|---|
| B1. Datos | Cadencia y vatios creíbles; a cero cuando paras | |
| B2. Subida | La bici se endurece de forma progresiva | |
| B3. Marchas | Los botones de la bici cambian la dureza | |
| B4. Parada | Al dejar de pedalear se suelta el freno | |
| B5. Cierre | Al cerrar Zwift desaparece la resistencia de la pendiente | |

**Si algo va mal, deja de pedalear:** el freno se suelta solo. También puedes salir desde el icono junto al reloj.

Detalles que conviene saber:

- La primera orden de Zwift inicia una sesión libre llamada «Zwift» en Cardgirus, que se guarda en el historial. Termínala
  desde Cardgirus al acabar. Si había otro entrenamiento abierto, Zwift no moverá el freno: ciérralo e inicia «Pedaleo libre».
- El ajuste **Trainer Difficulty** de Zwift reduce la pendiente que llega a la bici. Si las cuestas se notan poco, súbelo.
- Los vatios se calculan a partir del freno y la cadencia; no los mide un potenciómetro.
- El peso y los desarrollos que determinan la dureza son los del perfil de Cardgirus.
- El pulso se envía junto al resto de datos, pero Zwift puede no mostrarlo. No cuenta como fallo.

## 4. Si Zwift no encuentra la bici

Prueba en este orden y apunta cuál lo arregla:

1. **Mira la página de diagnóstico.**
   - Sale `discovery query from …` pero no `CONNECTED`: a la bici le llegan búsquedas, pero Zwift no se conecta. Sigue en el paso 3.
   - No sale ninguna búsqueda: puede ser la red o el cortafuegos. Sigue en el paso 2.
2. **Cortafuegos y red.** La red de Windows debe estar como «Privada». Desactiva la VPN si tienes. Después abre los puertos,
   solo para la red local, en PowerShell **como administrador**:

   ```powershell
   New-NetFirewallRule -DisplayName "Cardgirus Zwift TCP" -Direction Inbound -Protocol TCP -LocalPort 36866 -RemoteAddress LocalSubnet -Profile Private -Action Allow
   ```
   ```powershell
   New-NetFirewallRule -DisplayName "Cardgirus Zwift mDNS" -Direction Inbound -Protocol UDP -LocalPort 5353 -RemoteAddress LocalSubnet -Profile Private -Action Allow
   ```

   Si al principio rechazaste el aviso de Windows, puede haber quedado una regla que bloquea «Windows PowerShell» y que tiene
   prioridad sobre estas: quítala en «Firewall de Windows Defender con seguridad avanzada» > Reglas de entrada.
3. **Reinicia en orden:** cierra Zwift, deja Cardgirus en marcha y vuelve a abrir Zwift.
4. **Prueba con otro nombre,** por si Zwift solo acepta nombres conocidos. Desde la carpeta del proyecto:

   ```powershell
   .\Cardgirus-Zwift-sim.cmd --zwift-name "Wahoo KICKR 0000"
   ```

   Comprueba en la página que `Name in Zwift` muestra el nombre completo.
5. **Zwift en otro dispositivo** (móvil, tablet u otro PC) conectado a la misma wifi, no a la de invitados. Si ahí funciona
   y en el mismo PC no, es un dato muy valioso.

## 5. Qué enviarme

- Las tablas A y B rellenas, y si Zwift estaba en el mismo PC o en otro dispositivo.
- La versión de Zwift y de Windows.
- El registro, **copiado antes de volver a abrir la aplicación** (solo se conserva el de la ejecución anterior, en
  `zwift-previous.log`). Contiene direcciones de la red local y datos del entrenamiento:
  - Bici simulada: `%TEMP%\cardgirus-zwift-sim\zwift.log`
  - Bici real: `data\zwift.log`, en la carpeta del proyecto

## 6. Al terminar

Sal desde el icono junto al reloj. Mientras el modo Zwift está activo, cualquier equipo de tu red local puede conectarse a
la bici y mover el freno, así que úsalo solo en casa. `Cardgirus.cmd`, el lanzador normal, no abre nada a la red.

Si creaste las reglas del cortafuegos, se quitan como administrador con:

```powershell
Remove-NetFirewallRule -DisplayName "Cardgirus Zwift*"
```
