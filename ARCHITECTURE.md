# INO strategies — implementación de aplicación única

## Decisiones confirmadas
- Registro abierto con correo y contraseña.
- Una cuenta nueva queda pendiente; no obtiene acceso al panel de colaborador hasta aprobación administrativa.
- Roles verificados en PostgreSQL mediante RLS; nunca se confía en controles visuales del navegador.
- Mensajería privada: cada usuario ve únicamente su conversación con INO Admin.
- Desarrollo en `feature/real-auth-messaging`; no desplegar ni modificar producción desde esta rama.

## Estado auditado
El repositorio es actualmente un sitio estático de Cloudflare Workers con un `index.html`, recursos en `assets/` y configuración `wrangler.jsonc`. El panel y los formularios actuales son demostrativos. No hay gestor de paquetes ni aplicación frontend modular.

## Arquitectura objetivo
- Cloudflare Workers Static Assets: entrega del sitio y de los módulos frontend.
- Supabase Auth: registro, confirmación de correo, inicio/cierre de sesión y recuperación.
- Supabase Database + RLS: perfiles, roles, aprobaciones, conversaciones y mensajes.
- Clave pública (publishable/anon) en configuración del frontend; nunca service_role.
- Dominio: se configura posteriormente en Cloudflare y en las URL permitidas de Supabase, sin crear una segunda aplicación.

## Esquema de datos
- `profiles`: tabla existente; se conserva.
- `user_roles`: rol `admin` o `collaborator`, sin escritura propia.
- `collaborator_access`: estado `pending/approved/rejected/suspended`, editable solo por admin.
- `conversations`: una conversación privada por usuario.
- `messages`: mensajes, emisor, fecha y lectura.

## Requisitos antes de activar
1. Revisar las políticas actuales de `profiles` y la función/trigger de alta para comprobar que no permiten escalada de privilegios.
2. Ejecutar y revisar la migración SQL en Supabase.
3. Configurar Project URL y publishable/anon key mediante configuración pública del frontend.
4. Crear la primera cuenta y asignarle rol admin mediante SQL seguro.
5. Probar registro, confirmación, recuperación, aprobación, RLS y mensajería con dos cuentas distintas.
6. Desplegar únicamente después de validar y aprobar los cambios.

## Seguridad
La clave service_role nunca debe incluirse en HTML, JavaScript del navegador ni repositorio. El permiso admin se obtiene de `user_roles` a través de la función `ino_is_admin()`. El estado de aprobación está separado de `profiles` para que una política antigua de actualización del perfil no permita que el usuario se apruebe a sí mismo.
