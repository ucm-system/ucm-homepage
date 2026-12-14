#!/bin/bash

# UCM HomePage Local Development Script

echo "======================================"
echo "UCM HomePage Local Development"
echo "======================================"
echo ""

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
    if [ $? -ne 0 ]; then
        echo "ERROR: Failed to install dependencies"
        exit 1
    fi
    echo "Dependencies installed successfully"
    echo ""
fi

# Create data directory if not exists
if [ ! -d "data" ]; then
    mkdir -p data
    echo "Created data directory"
    echo ""
fi

echo "Starting server..."
echo ""
echo "Frontend: http://localhost:3000"
echo "Backend API: http://localhost:3000/api"
echo ""
echo "Press Ctrl+C to stop the server"
echo ""

npm start
