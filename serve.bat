@echo off
echo Starting local server at http://localhost:8000
echo.
echo On your phone:
echo 1. Connect to the same WiFi as this computer
echo 2. Open Chrome and go to http://YOUR_COMPUTER_IP:8000
echo 3. Tap the menu (3 dots) and select "Add to Home screen"
echo.
echo Press Ctrl+C to stop the server
echo.
python -m http.server 8000
