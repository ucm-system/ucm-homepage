@echo off
REM UCM HomePage Local Development Script

echo ======================================
echo UCM HomePage Local Development
echo ======================================
echo.

REM Check if node_modules exists
if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
    if errorlevel 1 (
        echo ERROR: Failed to install dependencies
        pause
        exit /b 1
    )
    echo Dependencies installed successfully
    echo.
)

REM Create data directory if not exists
if not exist "data" (
    mkdir data
    echo Created data directory
    echo.
)

echo Starting server...
echo.
echo Frontend: http://localhost:3000
echo Backend API: http://localhost:3000/api
echo.
echo Press Ctrl+C to stop the server
echo.

npm start
