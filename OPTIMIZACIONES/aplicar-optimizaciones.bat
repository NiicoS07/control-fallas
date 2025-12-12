@echo off
REM Script para aplicar optimizaciones backend - Control de Fallas
REM Ejecutar desde la carpeta raíz del proyecto

echo ========================================
echo  Aplicando Optimizaciones Backend
echo ========================================
echo.

REM Verificar que estamos en la carpeta correcta
if not exist "apps\web\src\app\api" (
    echo ERROR: No se encuentra la carpeta apps\web
    echo Asegurate de ejecutar este script desde la raiz del proyecto
    pause
    exit /b 1
)

echo [1/3] Aplicando optimizacion start-repair...
copy /Y "OPTIMIZACIONES\start-repair-optimized.ts" "apps\web\src\app\api\tickets\[id]\start-repair\route.ts"
if %errorlevel% neq 0 (
    echo ERROR: No se pudo copiar start-repair
    pause
    exit /b 1
)
echo      OK - start-repair optimizado
echo.

echo [2/3] Aplicando optimizacion close-ticket...
copy /Y "OPTIMIZACIONES\close-ticket-optimized.ts" "apps\web\src\app\api\tickets\[id]\close\route.ts"
if %errorlevel% neq 0 (
    echo ERROR: No se pudo copiar close-ticket
    pause
    exit /b 1
)
echo      OK - close-ticket optimizado
echo.

echo [3/3] ATENCION: ticket-items requiere optimizacion MANUAL
echo      Sigue las instrucciones en OPTIMIZACIONES\INSTRUCCIONES_APLICAR.md
echo      Seccion: Paso 2 - Optimizar mark_resolved
echo.

echo ========================================
echo  Optimizaciones Aplicadas Exitosamente
echo ========================================
echo.
echo Archivos modificados:
echo   - apps/web/src/app/api/tickets/[id]/start-repair/route.ts
echo   - apps/web/src/app/api/tickets/[id]/close/route.ts
echo.
echo PENDIENTE (manual):
echo   - apps/web/src/app/api/tickets/items/[id]/route.ts
echo.
echo Proximos pasos:
echo 1. Optimiza ticket-items manualmente (ver INSTRUCCIONES_APLICAR.md)
echo 2. Verifica los cambios: git diff
echo 3. Commit: git add . ^&^& git commit -m "Optimizacion critica backend"
echo 4. Deploy: git push
echo 5. Espera 2-3 minutos
echo 6. Prueba con cronometro en mano!
echo.
pause
