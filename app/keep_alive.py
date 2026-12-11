"""Mantiene despierto el servicio en el plan gratis de Render.

Render apaga el servicio tras 15 minutos sin peticiones y despertarlo tarda
cerca de un minuto. Esta tarea llama a la propia API por su URL pública cada
10 minutos; como la llamada entra por Render igual que la de un usuario,
cuenta como actividad y el servicio no se duerme.

- Solo se activa en Render: usa RENDER_EXTERNAL_URL, que Render define solo.
- Llama a /api, que no consulta la base: Neon puede seguir durmiéndose y no
  gasta horas de cómputo.
- KEEP_ALIVE_MINUTES cambia el intervalo; 0 la apaga.
- Límite del plan gratis: 750 horas al mes por cuenta. Un servicio siempre
  encendido usa unas 744, así que no debe haber otro servicio gratis activo.
"""

import asyncio
import os
import urllib.request
from typing import Optional

DEFAULT_INTERVAL_MINUTES = 10


def get_keep_alive_url() -> Optional[str]:
    """URL a la que se hace la llamada, o None si no se debe activar."""
    external_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
    if not external_url:
        return None
    return f"{external_url}/api"


def get_interval_minutes() -> int:
    """Intervalo en minutos; si el valor no es un número se usa el de por defecto."""
    try:
        return int(os.getenv("KEEP_ALIVE_MINUTES", DEFAULT_INTERVAL_MINUTES))
    except ValueError:
        return DEFAULT_INTERVAL_MINUTES


def ping(url: str) -> int:
    """Hace un GET a la URL y devuelve el código HTTP."""
    request = urllib.request.Request(url, headers={"User-Agent": "vetcare-keep-alive"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.status


async def keep_alive_loop(url: str, interval_minutes: int) -> None:
    """Llama a la URL cada `interval_minutes` mientras la API esté encendida."""
    while True:
        await asyncio.sleep(interval_minutes * 60)
        try:
            # urllib bloquea: se ejecuta en otro hilo para no frenar la API.
            status_code = await asyncio.to_thread(ping, url)
            print(f"🔁 Keep-alive: {url} respondió {status_code}")
        except Exception as error:  # un fallo no debe tumbar la API
            print(f"⚠️ Keep-alive falló: {error}")


def start_keep_alive() -> Optional[asyncio.Task]:
    """Inicia la tarea si estamos en Render; devuelve la tarea o None."""
    url = get_keep_alive_url()
    interval_minutes = get_interval_minutes()
    if not url or interval_minutes <= 0:
        print("ℹ️ Keep-alive desactivado (fuera de Render o KEEP_ALIVE_MINUTES=0)")
        return None

    print(f"✅ Keep-alive activo: {url} cada {interval_minutes} min")
    return asyncio.create_task(keep_alive_loop(url, interval_minutes))
